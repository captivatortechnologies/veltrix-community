import { resolveReferences } from './relationships'
import { narrowToEnvironment } from './environment-scope'
// ========================================================================
// Deployment Orchestrator
//
// Executes deployment jobs by calling app pipeline handlers with the
// correct strategy (canary, blue-green, rolling, direct).
// Handles health checks, progress tracking, and auto-rollback.
// ========================================================================

import { PrismaClient } from '@prisma/client'
import type {
  DeployJobData,
  RollbackJobData,
  PipelineHandlers,
  DeployContext,
  RollbackContext,
  HealthCheckContext,
  ComponentRef,
  CredentialRef,
  ConnectivityRef,
  ConnectivityProviderRef,
  CanvasSnapshot,
} from './types'
import type { DeploymentStrategy } from '../../../../shared/types/pipeline'
import type { Prisma } from '@prisma/client'
import { appendStep, readJournal, rollbackPlan } from './rollback-journal'
import { createPlatformDataApi } from './platform-data-api'
import { toCanvasItems } from './canvasSnapshot'
import { resolveAppCredential } from '../../module/okta-connector/renewal'
import { configurationHistoryService } from '../../module/configuration-history/configuration-history.service'
import { ConfigActionType } from '@prisma/client'
import { resolvePermissionSnapshotForUser } from '../../lib/permissions'
import { ticketingService } from '../../module/ticketing/ticketing.service'
import type { TicketStatusTransition } from '../../module/ticketing/adapters'

export class DeploymentOrchestrator {
  constructor(
    private db: PrismaClient,
    private getHandlers: (appId: string, configTypeId: string) => PipelineHandlers | null,
    private enqueueJob: (queue: string, data: unknown) => Promise<void>,
  ) {}

  // ------------------------------------------------------------------
  // EXECUTE DEPLOYMENT (called by BullMQ worker)
  // ------------------------------------------------------------------
  async executeDeployment(data: DeployJobData): Promise<void> {
    const deployment = await this.db.deployment.findUniqueOrThrow({
      where: { id: data.deploymentId },
    })

    // Skip if not in a deployable state (may have been cancelled/paused)
    if (deployment.status !== 'QUEUED' && deployment.status !== 'IN_PROGRESS') {
      return
    }

    if (data.recoveryLogId) {
      const claimed = await this.db.deployment.updateMany({
        where: {
          id: data.deploymentId, customerId: data.customerId, status: 'QUEUED',
          logs: { some: { id: data.recoveryLogId } },
        },
        data: { status: 'IN_PROGRESS' },
      })
      if (!claimed.count) return
    }

    const handlers = this.getHandlers(data.appId, data.configTypeId)
    if (!handlers) {
      const reason = 'No pipeline handlers registered for this app/config type'
      await this.failDeployment(data.deploymentId, reason)
      await this.updateCanvas(data.canvasId, 'DEPLOYMENT_FAILED', reason)
      await this.reflectTicket(data, { outcome: 'deploy_failed', note: reason })
      return
    }

    try {
      // Mark as in progress — clear any prior failure reason so a retry starts clean.
      await this.updateDeployment(data.deploymentId, { status: 'IN_PROGRESS' })
      await this.updateCanvas(data.canvasId, 'DEPLOYING', null)

      // Get target components
      const components = await this.getTargetComponents(data)
      if (components.length === 0) {
        const reason = 'No target components found for this configuration'
        await this.failDeployment(data.deploymentId, reason)
        await this.updateCanvas(data.canvasId, 'DEPLOYMENT_FAILED', reason)
        await this.reflectTicket(data, { outcome: 'deploy_failed', note: reason })
        return
      }

      await this.addLog(data.deploymentId, 'info', `Starting ${data.strategy} deployment to ${components.length} component(s)`)

      // Execute strategy
      switch (data.strategy) {
        case 'DIRECT':
          await this.executeDirect(data, handlers, components)
          break
        case 'ROLLING':
          await this.executeRolling(data, handlers, components)
          break
        case 'CANARY':
          await this.executeCanary(data, handlers, components)
          break
        case 'BLUE_GREEN':
          await this.executeBlueGreen(data, handlers, components)
          break
        default:
          await this.executeDirect(data, handlers, components)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown deployment error'
      await this.failDeployment(data.deploymentId, message)
      await this.updateCanvas(data.canvasId, 'DEPLOYMENT_FAILED', message)
      // Central configuration history so the Version History panel shows the
      // deploy failure alongside the other lifecycle actions. Best-effort.
      await this.recordDeployHistory(data, 'failed', `Deployment failed: ${message}`)
      // Change management: reflect the failure onto any linked ticket (best-effort).
      await this.reflectTicket(data, { outcome: 'deploy_failed', note: message })

      // Auto-rollback if policy says so
      await this.checkAutoRollback(data)
    }
  }

  // ------------------------------------------------------------------
  // EXECUTE ROLLBACK (called by BullMQ worker)
  // ------------------------------------------------------------------
  async executeRollback(data: RollbackJobData): Promise<void> {
    const deployment = await this.db.deployment.findUniqueOrThrow({
      where: { id: data.deploymentId },
      include: { canvas: {include:{tags:{select:{tagId:true}}}} },
    })

    // Manual rollback has its own queued row pointing at the run being undone.
    // Automatic rollback operates on the failed row and must preserve its predecessor.
    const automatic = data.automatic === true
    if (deployment.status !== (automatic ? 'FAILED' : 'QUEUED')) return
    const claimed = await this.db.deployment.updateMany({
      where: {
        id: deployment.id, status: deployment.status, customerId: deployment.customerId,
        ...(automatic ? {
          rolledBackAt: null,
          canvas: {
            status: 'DEPLOYMENT_FAILED',
            deployments: { none: {
              environmentId: deployment.environmentId,
              OR: [
                { startedAt: { gt: deployment.startedAt } },
                { startedAt: deployment.startedAt, id: { gt: deployment.id } },
              ],
            } },
          },
        } : {}),
      },
      data: { status: 'ROLLING_BACK', ...(automatic ? { rolledBackAt: new Date() } : {}) },
    })
    if (!claimed.count) return

    try {
      const source = automatic ? deployment : await this.db.deployment.findFirst({
        where: {
          id: deployment.previousDeploymentId ?? '', canvasId: deployment.canvasId,
          customerId: deployment.customerId, environmentId: deployment.environmentId,
          appId: deployment.appId, status: 'ROLLING_BACK',
        },
      })
      if (!source) throw new Error('No matching deployment to roll back.')
      const handlers = this.getHandlers(deployment.appId, deployment.canvas.entityType)
      if (!handlers) throw new Error('No pipeline handlers for rollback')
      await this.addLog(data.deploymentId, 'info', `Starting rollback: ${data.reason}`)

      const components = await this.getTargetComponents({
        customerId: deployment.customerId,
        appId: deployment.appId,
        configTypeId: deployment.canvas.entityType,
        environmentId: deployment.environmentId,
      })

      const snapshot = await this.getCanvasSnapshot(deployment.canvasId, source.historyId)
      if (automatic && snapshot.version !== deployment.canvas.version) {
        throw new Error('Configuration version changed. Verify the targets before recovery.')
      }
      const plan = rollbackPlan(source.rollbackData, components, automatic)
      let missing = 0
      for (const { component, payload } of plan) {
        if (automatic && payload == null) {
          missing++
          continue
        }
        const ctx = await this.buildRollbackContext(deployment, component, snapshot, payload)
        const result = await handlers.rollback(ctx)
        if (!result.success) {
          await this.addLog(data.deploymentId, 'error', `Rollback failed on ${component.hostname}: ${result.message}`)
          throw new Error(`Rollback failed on ${component.hostname}: ${result.message}`)
        }

        await this.addLog(data.deploymentId, 'info', `Rolled back ${component.hostname} successfully`)
      }

      if (missing) throw new Error(`Missing undo data for ${missing} deployment step(s). Review the targets manually.`)
      await this.db.$transaction(async tx => {
        await tx.deployment.update({
          where: { id: deployment.id }, data: { status: 'ROLLED_BACK', completedAt: new Date() },
        })
        if (!automatic) {
          await tx.deployment.update({ where: { id: source.id }, data: { status: 'ROLLED_BACK' } })
        }
        // A destination rollback must preserve the status of a still-live source.
        const otherRuns=deployment.canvas.tags?.some(t=>t.tagId!==deployment.environmentId)
          ? await tx.deployment.findMany({
              where:{canvasId:deployment.canvasId,customerId:deployment.customerId,environmentId:{not:deployment.environmentId}},
              orderBy:{startedAt:'desc'},distinct:['environmentId'],select:{status:true,rolledBackAt:true}
            }):[]
        const stillLive=otherRuns.some(r=>r.status==='SUCCEEDED'&&!r.rolledBackAt)
        await tx.configurationCanvas.update({
          where: { id: deployment.canvasId }, data: { status: stillLive?'DEPLOYED':'ROLLED_BACK', lastDeployError: null },
        })
      })
      await this.addLog(data.deploymentId, 'info', 'Rollback completed successfully')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Rollback failed'
      await this.failDeployment(data.deploymentId, message)
    }
  }

  // ------------------------------------------------------------------
  // STRATEGY: Direct (all at once, no health checks between)
  // ------------------------------------------------------------------
  private async executeDirect(
    data: DeployJobData,
    handlers: PipelineHandlers,
    components: ComponentRef[],
  ): Promise<void> {
    const snapshot = await this.getCanvasSnapshot(data.canvasId, data.historyId, true)
    // Health runs before SUCCEEDED. Keep new IDs local to this run and exact target.
    const payloads = new Map<ComponentRef, unknown>()

    for (const component of components) {
      const ctx = await this.buildDeployContext(data, component, snapshot)
      const result = await handlers.deploy(ctx)
      payloads.set(component, result.rollbackData)
      // A failed handler can still have made changes. Save its recovery payload first.
      if (result.success || result.rollbackData != null) {
        await this.persistRollbackData(data.deploymentId, component, result.rollbackData)
      }

      if (!result.success) {
        throw new Error(`Deploy failed on ${component.hostname}: ${result.message}`)
      }

      await this.addLog(data.deploymentId, 'info', `Deployed to ${component.hostname}: ${result.message}`)

      await this.persistArtifacts(data.deploymentId, result.artifacts)
    }

    // Final health check
    const health = await this.runHealthChecks(data, handlers, components, payloads)
    if (!health.healthy) throw new Error(`Direct deployment health check failed (score: ${health.score})`)
    await this.succeedDeployment(data)
  }

  // ------------------------------------------------------------------
  // STRATEGY: Rolling (one by one with health checks)
  // ------------------------------------------------------------------
  private async executeRolling(
    data: DeployJobData,
    handlers: PipelineHandlers,
    components: ComponentRef[],
  ): Promise<void> {
    const snapshot = await this.getCanvasSnapshot(data.canvasId, data.historyId, true)

    for (let i = 0; i < components.length; i++) {
      // Check if paused
      const current = await this.db.deployment.findUniqueOrThrow({ where: { id: data.deploymentId } })
      if (current.status === 'PAUSED') {
        await this.addLog(data.deploymentId, 'info', 'Deployment paused')
        return // Job will be re-enqueued on resume
      }

      const component = components[i]
      await this.addLog(data.deploymentId, 'info', `Rolling deploy ${i + 1}/${components.length}: ${component.hostname}`)

      const ctx = await this.buildDeployContext(data, component, snapshot)
      const result = await handlers.deploy(ctx)
      // A failed handler can still have made changes. Save its recovery payload first.
      if (result.success || result.rollbackData != null) {
        await this.persistRollbackData(data.deploymentId, component, result.rollbackData)
      }

      if (!result.success) {
        throw new Error(`Deploy failed on ${component.hostname}: ${result.message}`)
      }

      await this.persistArtifacts(data.deploymentId, result.artifacts)

      // Health check after each component
      const healthCtx = await this.buildHealthCheckContext(data, component)
      const health = await handlers.healthCheck({ ...healthCtx, currentRollbackData: result.rollbackData })

      if (!health.healthy) {
        throw new Error(`Health check failed on ${component.hostname} (score: ${health.score})`)
      }

      await this.updateDeployment(data.deploymentId, {
        healthScore: health.score,
      })

      await this.addLog(data.deploymentId, 'info', `${component.hostname} healthy (score: ${health.score})`)
    }

    await this.succeedDeployment(data)
  }

  // ------------------------------------------------------------------
  // STRATEGY: Canary (progressive % of components)
  // ------------------------------------------------------------------
  private async executeCanary(
    data: DeployJobData,
    handlers: PipelineHandlers,
    components: ComponentRef[],
  ): Promise<void> {
    const policy = await this.getPolicy(data.environmentId, data.customerId, data.appId)
    const steps = policy?.canarySteps || [10, 25, 50, 100]
    const snapshot = await this.getCanvasSnapshot(data.canvasId, data.historyId, true)
    // Health runs before SUCCEEDED. Keep new IDs local to this run and exact target.
    const payloads = new Map<ComponentRef, unknown>()

    for (const percent of steps) {
      // Check if paused
      const current = await this.db.deployment.findUniqueOrThrow({ where: { id: data.deploymentId } })
      if (current.status === 'PAUSED') {
        await this.addLog(data.deploymentId, 'info', 'Deployment paused')
        return
      }

      const targetCount = Math.max(1, Math.ceil(components.length * (percent / 100)))
      const targetComponents = components.slice(0, targetCount)

      await this.addLog(data.deploymentId, 'info', `Canary ${percent}%: deploying to ${targetCount} component(s)`)
      await this.updateDeployment(data.deploymentId, { canaryPercent: percent })

      for (const component of targetComponents) {
        const ctx = await this.buildDeployContext(data, component, snapshot, percent)
        const result = await handlers.deploy({ ...ctx, currentRollbackData: payloads.get(component) })
        payloads.set(component, result.rollbackData)
        // A failed handler can still have made changes. Save its recovery payload first.
        if (result.success || result.rollbackData != null) {
          await this.persistRollbackData(data.deploymentId, component, result.rollbackData)
        }
        if (!result.success) {
          throw new Error(`Canary deploy failed on ${component.hostname}: ${result.message}`)
        }
        await this.persistArtifacts(data.deploymentId, result.artifacts)
        await this.persistArtifacts(data.deploymentId, result.artifacts)
      }

      // Health check at each canary step
      await this.updateDeployment(data.deploymentId, { status: 'HEALTH_CHECKING' })
      const healthResults = await this.runHealthChecks(data, handlers, targetComponents, payloads)

      if (!healthResults.healthy) {
        throw new Error(`Canary health check failed at ${percent}% (score: ${healthResults.score})`)
      }

      await this.addLog(data.deploymentId, 'info', `Canary ${percent}% healthy (score: ${healthResults.score})`)
      await this.updateDeployment(data.deploymentId, { status: 'IN_PROGRESS' })
    }

    await this.succeedDeployment(data)
  }

  // ------------------------------------------------------------------
  // STRATEGY: Blue-Green (deploy to new, health check, swap)
  // ------------------------------------------------------------------
  private async executeBlueGreen(
    data: DeployJobData,
    handlers: PipelineHandlers,
    components: ComponentRef[],
  ): Promise<void> {
    const snapshot = await this.getCanvasSnapshot(data.canvasId, data.historyId, true)
    // Health runs before SUCCEEDED. Keep new IDs local to this run and exact target.
    const payloads = new Map<ComponentRef, unknown>()

    // Phase 1: Deploy to all components (the "green" deployment)
    await this.addLog(data.deploymentId, 'info', 'Blue-green: deploying to green environment')
    for (const component of components) {
      const ctx = await this.buildDeployContext(data, component, snapshot)
      const result = await handlers.deploy(ctx)
      payloads.set(component, result.rollbackData)
      // A failed handler can still have made changes. Save its recovery payload first.
      if (result.success || result.rollbackData != null) {
        await this.persistRollbackData(data.deploymentId, component, result.rollbackData)
      }
      if (!result.success) {
        throw new Error(`Blue-green deploy failed on ${component.hostname}: ${result.message}`)
      }
      await this.persistArtifacts(data.deploymentId, result.artifacts)
    }

    // Phase 2: Health check the green deployment
    await this.addLog(data.deploymentId, 'info', 'Blue-green: running health checks on green')
    await this.updateDeployment(data.deploymentId, { status: 'HEALTH_CHECKING' })

    const healthResults = await this.runHealthChecks(data, handlers, components, payloads)
    if (!healthResults.healthy) {
      throw new Error(`Blue-green health check failed (score: ${healthResults.score}). Blue stays active.`)
    }

    // Phase 3: "Swap" - green is now live
    await this.addLog(data.deploymentId, 'info', `Blue-green: green is healthy (score: ${healthResults.score}), switching traffic`)
    await this.succeedDeployment(data)
  }

  // ------------------------------------------------------------------
  // HEALTH CHECK RUNNER
  // ------------------------------------------------------------------
  private async runHealthChecks(
    data: DeployJobData,
    handlers: PipelineHandlers,
    components: ComponentRef[],
    current?: ReadonlyMap<ComponentRef, unknown>,
  ): Promise<{ healthy: boolean; score: number }> {
    let totalScore = 0
    let allHealthy = true

    for (const component of components) {
      const ctx = await this.buildHealthCheckContext(data, component)
      const result = await handlers.healthCheck({ ...ctx, currentRollbackData: current?.get(component) })
      totalScore += result.score
      if (!result.healthy) allHealthy = false

      for (const check of result.checks) {
        await this.addLog(
          data.deploymentId,
          check.passed ? 'info' : 'error',
          `Health [${component.hostname}] ${check.name}: ${check.passed ? 'PASS' : 'FAIL'} - ${check.message}`,
        )
      }
    }

    const avgScore = components.length > 0 ? totalScore / components.length : 0
    await this.updateDeployment(data.deploymentId, { healthScore: avgScore })

    return { healthy: allHealthy, score: avgScore }
  }

  // ------------------------------------------------------------------
  // AUTO-ROLLBACK CHECK
  // ------------------------------------------------------------------
  private async checkAutoRollback(data: DeployJobData): Promise<void> {
    const policy = await this.getPolicy(data.environmentId, data.customerId, data.appId)
    if (!data.planRecovery && !policy?.autoRollbackOnError) return

    const deployment = await this.db.deployment.findUniqueOrThrow({
      where: { id: data.deploymentId },
    })

    if (!readJournal(deployment.rollbackData)?.steps.some(step => step.payload != null)) {
      await this.addLog(data.deploymentId, 'warn', 'No recorded changes to undo automatically. Verify the target state.')
      return
    }

    await this.addLog(data.deploymentId, 'info', data.planRecovery ? 'Automatic deployment plan recovery' : 'Auto-rollback triggered by environment policy')

    await this.enqueueJob('pipeline-rollback', {
      deploymentId: data.deploymentId,
      automatic: true,
      reason: 'Auto-rollback triggered by deployment failure',
      triggeredById: data.triggeredById,
    } satisfies RollbackJobData)
  }

  // ------------------------------------------------------------------
  // CONTEXT BUILDERS
  // ------------------------------------------------------------------

  private async buildDeployContext(
    data: DeployJobData,
    component: ComponentRef,
    snapshot: CanvasSnapshot,
    canaryPercent?: number,
  ): Promise<DeployContext> {
    const { credential, connectivity, connectivityProvider } = await this.getComponentAccess(component.id)
    const user = await this.db.user.findUniqueOrThrow({ where: { id: data.triggeredById } })
    const env = await this.db.tag.findUniqueOrThrow({ where: { id: data.environmentId } })

    return {
      appId: data.appId,
      customerId: data.customerId,
      configTypeId: data.configTypeId,
      canvas: await resolveReferences(this.db, data.customerId, data.environmentId, snapshot),
      environment: { id: env.id, name: env.name },
      user: { id: user.id, email: user.email, name: user.name },
      settings: {},
      platform: createPlatformDataApi(this.db, data.customerId, component.id, data.environmentId, component.hostname),
      permissions: await resolvePermissionSnapshotForUser(user.id),
      component,
      credential,
      connectivity,
      connectivityProvider,
      previousConfig: await this.getPreviousConfig(data.deploymentId),
      strategy: data.strategy,
      canaryPercent,
    }
  }

  private async buildRollbackContext(
    deployment: { appId: string; customerId: string; environmentId: string; triggeredById: string; canvas?: { entityType: string } },
    component: ComponentRef,
    targetSnapshot: CanvasSnapshot,
    rollbackData: unknown,
  ): Promise<RollbackContext> {
    const { credential, connectivity, connectivityProvider } = await this.getComponentAccess(component.id)
    const env = await this.db.tag.findUniqueOrThrow({ where: { id: deployment.environmentId } })
    const user = await this.db.user.findUniqueOrThrow({ where: { id: deployment.triggeredById } })

    return {
      appId: deployment.appId,
      customerId: deployment.customerId,
      configTypeId: deployment.canvas?.entityType || '',
      canvas: targetSnapshot,
      environment: { id: env.id, name: env.name },
      user: { id: user.id, email: user.email, name: user.name },
      settings: {},
      platform: createPlatformDataApi(this.db, deployment.customerId, component.id, deployment.environmentId, component.hostname),
      permissions: await resolvePermissionSnapshotForUser(user.id),
      component,
      credential,
      connectivity,
      connectivityProvider,
      rollbackData,
      targetVersion: targetSnapshot,
    }
  }

  private async buildHealthCheckContext(
    data: DeployJobData,
    component: ComponentRef,
  ): Promise<HealthCheckContext> {
    const { credential, connectivity, connectivityProvider } = await this.getComponentAccess(component.id)
    const user = await this.db.user.findUniqueOrThrow({ where: { id: data.triggeredById } })
    const env = await this.db.tag.findUniqueOrThrow({ where: { id: data.environmentId } })
    const snapshot = await this.getCanvasSnapshot(data.canvasId, data.historyId, true)

    return {
      appId: data.appId,
      customerId: data.customerId,
      configTypeId: data.configTypeId,
      canvas: await resolveReferences(this.db, data.customerId, data.environmentId, snapshot),
      environment: { id: env.id, name: env.name },
      user: { id: user.id, email: user.email, name: user.name },
      settings: {},
      platform: createPlatformDataApi(this.db, data.customerId, component.id, data.environmentId, component.hostname),
      permissions: await resolvePermissionSnapshotForUser(user.id),
      component,
      credential,
      connectivity,
      connectivityProvider,
    }
  }

  // ------------------------------------------------------------------
  // DATA HELPERS
  // ------------------------------------------------------------------

  private async getTargetComponents(data: { customerId: string; appId: string; configTypeId: string; environmentId?: string }): Promise<ComponentRef[]> {
    // `data.appId` is the app SLUG (canvas.toolType, e.g. 'crowdstrike-edr'), but
    // AppConfigurationType.appId stores the App UUID. Resolve the App by slug
    // first, then look up its config type to know which component types to target.
    const app = await this.db.app.findUnique({ where: { appId: data.appId } })
    const configType = app
      ? await this.db.appConfigurationType.findFirst({
          where: { appId: app.id, configTypeId: data.configTypeId },
        })
      : null

    if (!configType) {
      // Missing registration must never broaden a deploy or rollback to every tool.
      throw new Error('Cannot resolve deployment targets for ' + data.appId + '/' + data.configTypeId)
    }

    const candidates = await this.db.component.findMany({
      include: { tags: true },
      where: {
        customerId: data.customerId,
        ...(configType?.componentTypes?.length
          ? { type: { hasSome: configType.componentTypes } }
          : {}),
      },
    })

    const components = data.environmentId ? narrowToEnvironment(candidates, data.environmentId) : candidates
    if (data.appId === 'okta-identity' && (components.length !== 1 ||
      !components[0].type.includes('okta-org') || !components[0].tags.some(t => t.tagId === data.environmentId))) {
      throw new Error('Select exactly one registered Okta organization in the target environment.')
    }

    return components.map((c) => ({
      id: c.id,
      hostname: c.hostname,
      port: c.port,
      type: c.type,
      toolId: c.toolId,
    }))
  }

  private async getComponentAccess(componentId: string): Promise<{
    credential: CredentialRef | null;
    connectivity: ConnectivityRef | null;
    connectivityProvider: ConnectivityProviderRef | null;
  }> {
    const connectivity = await this.db.componentConnectivity.findUnique({
      where: { componentId },
    })

    // Resolve the component's credential (its "Connection"). Prefer the one
    // explicitly linked on the component (credentialId); fall back to the first
    // credential registered for the tool for components predating the link.
    // Secrets are encrypted at rest, so decrypt before handing to handlers.
    const component = await this.db.component.findUnique({ where: { id: componentId } })
    const rawCredential = component
      ? component.credentialId
        ? await this.db.credential.findFirst({ where: { id: component.credentialId, customerId: component.customerId } })
        : await this.db.credential.findFirst({
            where: { toolId: component.toolId, customerId: component.customerId },
          })
      : null
    const credential = rawCredential ? await resolveAppCredential(rawCredential) : null

    // Resolve the connectivity provider for THIS server: honour the server's
    // explicit choice (component.connectivityProviderId — BYO) first, falling
    // back to the tenant's default provider only when none is set. (This
    // previously always used the tenant default, so the per-server picker was
    // ignored at deploy time.)
    let connectivityProviderRef: ConnectivityProviderRef | null = null
    if (component) {
      const provider =
        (component.connectivityProviderId
          ? await this.db.connectivityProvider.findFirst({
              where: {
                id: component.connectivityProviderId,
                customerId: component.customerId,
                isEnabled: true,
              },
            })
          : null) ??
        (await this.db.connectivityProvider.findFirst({
          where: { customerId: component.customerId, isDefault: true, isEnabled: true },
        }))
      if (provider) {
        // Decrypt sensitive config fields so pipeline handlers receive real credentials
        const rawConfig = (provider.config ?? {}) as Record<string, unknown>
        const { getAdapter } = await import('../../module/connectivity-provider/adapters')
        const { decryptFields } = await import('../../utils/encryption')
        const adapter = getAdapter(provider.providerType)
        const decryptedConfig = decryptFields(rawConfig, adapter.getSensitiveFields())

        connectivityProviderRef = {
          id: provider.id,
          providerType: provider.providerType,
          name: provider.name,
          status: provider.status,
          config: decryptedConfig,
        }
      }
    }

    return {
      credential: credential
        ? {
            id: credential.id,
            name: credential.name,
            username: credential.username,
            password: credential.password,
            apiToken: credential.apiToken,
            certificate: credential.certificate,
          }
        : null,
      connectivity: connectivity
        ? {
            id: connectivity.id,
            status: connectivity.status,
            sshCommand: connectivity.sshCommand,
            httpsUrl: connectivity.httpsUrl,
            tailscaleDeviceIP: connectivity.tailscaleDeviceIP,
          }
        : null,
      connectivityProvider: connectivityProviderRef,
    }
  }

  private async getCanvasSnapshot(canvasId: string, historyId: string, requireCurrent = false): Promise<CanvasSnapshot> {
    const history = await this.db.configurationCanvasHistory.findUniqueOrThrow({
      where: { id: historyId, canvasId },
    })

    const canvas = await this.db.configurationCanvas.findUniqueOrThrow({
      where: { id: canvasId },
      include: { sections: { include: { fields: true } } },
    })

    if (requireCurrent && history.version !== canvas.version) {
      throw new Error('Configuration version changed after queueing. Review the current version before deploying.')
    }
    const items = toCanvasItems(canvas.sections)
    return {
      id: history.id,
      canvasId: canvas.id,
      version: history.version,
      name: canvas.name,
      toolType: canvas.toolType,
      entityType: canvas.entityType,
      items,
      sections: items,
      snapshot: history.snapshot as Record<string, unknown>,
    }
  }

  private async getPolicy(envId: string, customerId: string, appId: string) {
    const appPolicy = await this.db.environmentPolicy.findUnique({
      where: { tagId_customerId_appId: { tagId: envId, customerId, appId } },
    })
    if (appPolicy) return appPolicy

    // Fall back to the global policy. Global policies are stored with appId ''
    // (empty string) — the convention shared with the environment module — so a
    // policy created in the Environments UI still drives canary steps / strategy
    // / auto-rollback here.
    return this.db.environmentPolicy.findFirst({
      where: { tagId: envId, customerId, appId: '' },
    })
  }

  private async getPreviousConfig(deploymentId: string): Promise<CanvasSnapshot | null> {
    const deployment = await this.db.deployment.findUnique({
      where: { id: deploymentId },
      select: { previousDeploymentId: true },
    })
    if (!deployment?.previousDeploymentId) return null

    const previous = await this.db.deployment.findUnique({
      where: { id: deployment.previousDeploymentId },
      select: { canvasId: true, historyId: true },
    })
    if (!previous?.historyId) return null

    return this.getCanvasSnapshot(previous.canvasId, previous.historyId)
  }

  private async updateDeployment(id: string, data: Prisma.DeploymentUpdateInput) {
    await this.db.deployment.update({ where: { id }, data })
  }

  // Strategies run one handler at a time. Keep the journal across pause/resume.
  private async persistRollbackData(deploymentId: string, component: ComponentRef, payload: unknown) {
    const prior = await this.db.deployment.findUniqueOrThrow({
      where: { id: deploymentId }, select: { rollbackData: true },
    })
    const journal = appendStep(prior.rollbackData, component.id, payload, component.hostname)
    await this.db.deployment.update({
      where: { id: deploymentId },
      data: { rollbackData: journal as unknown as Prisma.InputJsonValue },
    })
  }

  /**
   * Persist a component's DeployResult.artifacts on the deployment, MERGING the
   * `resources` array across components (each server contributes its own — e.g. a
   * per-server HEC token value). Best-effort: a failure is logged, never fatal.
   */
  private async persistArtifacts(deploymentId: string, artifacts: unknown) {
    if (!artifacts || typeof artifacts !== 'object') return
    const incoming = artifacts as { resources?: unknown[] } & Record<string, unknown>
    try {
      const row = await this.db.deployment.findUnique({
        where: { id: deploymentId },
        select: { artifacts: true },
      })
      const prior = ((row?.artifacts as Record<string, unknown> | null) ?? {}) as {
        resources?: unknown[]
      } & Record<string, unknown>
      const merged = {
        ...prior,
        ...incoming,
        resources: [
          ...(Array.isArray(prior.resources) ? prior.resources : []),
          ...(Array.isArray(incoming.resources) ? incoming.resources : []),
        ],
      }
      await this.db.deployment.update({
        where: { id: deploymentId },
        data: { artifacts: merged as Prisma.InputJsonValue },
      })
    } catch (err) {
      await this.addLog(deploymentId, 'warn', `Could not persist deploy artifacts: ${err instanceof Error ? err.message : 'unknown'}`)
    }
  }

  private async updateCanvas(id: string, status: string, lastDeployError?: string | null) {
    // `lastDeployError` is only touched when the caller passes it: a string sets
    // the failure reason (surfaced on the "Deploy failed" badge), null clears a
    // stale one on retry/success, and `undefined` leaves it untouched.
    const data: Prisma.ConfigurationCanvasUpdateInput = { status } as Prisma.ConfigurationCanvasUpdateInput
    if (lastDeployError !== undefined) {
      ;(data as { lastDeployError?: string | null }).lastDeployError = lastDeployError
    }
    await this.db.configurationCanvas.update({ where: { id }, data })
  }

  private async addLog(deploymentId: string, level: string, message: string, metadata?: unknown) {
    await this.db.deploymentLog.create({
      data: { deploymentId, level, message, metadata: metadata as Prisma.InputJsonValue },
    })
  }

  private async succeedDeployment(data: DeployJobData) {
    await this.updateDeployment(data.deploymentId, {
      status: 'SUCCEEDED',
      completedAt: new Date(),
    })
    await this.updateCanvas(data.canvasId, 'DEPLOYED', null)
    await this.addLog(data.deploymentId, 'info', 'Deployment completed successfully')
    // Central configuration history so the Version History panel shows "Deployed"
    // (the pipeline's per-canvas history is separate). Best-effort.
    await this.recordDeployHistory(data, 'deployed', 'Deployment completed successfully')
    // Change management: reflect the success onto any linked ticket (best-effort).
    await this.reflectTicket(data, { outcome: 'deploy_succeeded' })
  }

  /**
   * Reflect a deploy outcome onto the canvas's linked change tickets. Best-effort
   * and fully isolated — the ticketing service already swallows its own errors,
   * and this extra guard guarantees ticketing can NEVER fail a deploy.
   */
  private async reflectTicket(data: DeployJobData, transition: TicketStatusTransition): Promise<void> {
    try {
      await ticketingService.reflectDeployStatus(data.canvasId, data.customerId, transition)
    } catch {
      // ignore — ticketing must never affect the deploy lifecycle
    }
  }

  private async failDeployment(id: string, message: string) {
    await this.updateDeployment(id, { status: 'FAILED', completedAt: new Date() })
    await this.addLog(id, 'error', `Deployment failed: ${message}`)
  }

  /**
   * Write a central configuration-history entry for a deploy outcome so it shows
   * in the Version History / Reviews panel alongside validate/approve/edit. The
   * deploy path otherwise only writes the pipeline's per-canvas history table.
   * Best-effort — history logging must never fail a deploy.
   */
  private async recordDeployHistory(
    data: DeployJobData,
    deployState: 'deployed' | 'failed',
    message: string,
  ): Promise<void> {
    try {
      const canvas = await this.db.configurationCanvas.findUnique({
        where: { id: data.canvasId },
        select: { name: true },
      })
      await configurationHistoryService.createHistoryEntry({
        action: ConfigActionType.DEPLOYED,
        entityType: 'CONFIGURATION_CANVAS',
        entityId: data.canvasId,
        entityName: canvas?.name ?? 'Configuration',
        userId: data.triggeredById,
        customerId: data.customerId,
        deployState,
        details: { message },
      })
    } catch {
      // ignore — history logging must not affect the deploy lifecycle
    }
  }
}
