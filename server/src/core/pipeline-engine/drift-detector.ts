import { resolveReferences } from './relationships'
import {saveCollectorCheck, type CollectorSource} from './collector-checks'
import { compareDriftExport, usesDriftExport } from './drift-export'
import { narrowToEnvironment } from './environment-scope'
// ========================================================================
// Drift Detector
//
// Periodically checks if live configurations match what was deployed
// through the pipeline. Detects unauthorized manual changes.
// This is the enforcement mechanism for Security-as-Code.
// ========================================================================

import { PrismaClient, Prisma } from '@prisma/client'
import type { PipelineHandlers, DriftContext, ComponentRef } from './types'
import type { DriftDiff } from '../../../../shared/types/pipeline'
import { createPlatformDataApi } from './platform-data-api'
import { canvasItemsOf } from './canvasSnapshot'
import { effectiveDriftFrequency, isDue } from './drift-schedule'
import { resolveAppCredential } from '../../module/okta-connector/renewal'
import { resolvePermissionSnapshotForUser, type PermissionSnapshot } from '../../lib/permissions'

/** Empty, non-privileged snapshot for the 'system' pseudo-user (no instance owner found for the tenant). */
const SYSTEM_PERMISSION_SNAPSHOT: PermissionSnapshot = {
  permissions: [],
  wildcards: { allAll: false, resources: [] },
  isPlatformAdmin: false,
}

/**
 * Pull the persisted canvas sections out of a deploy-time history snapshot. The
 * snapshot is `JSON.parse(JSON.stringify(canvas))` (see pipeline.service), so its
 * `sections[].fields[]` are the relational rows canvasItemsOf already flattens.
 * Returns undefined for a legacy snapshot with no sections so the caller can fall
 * back to the current canvas.
 */
export function snapshotSections(
  snapshot: unknown,
): Array<{ id?: string; name: string; fields?: unknown }> | undefined {
  const sections = (snapshot as { sections?: unknown } | null)?.sections
  return Array.isArray(sections) ? (sections as Array<{ id?: string; name: string; fields?: unknown }>) : undefined
}

/** Connectivity/read failures are observations about the check, not configuration changes. */
export function isCheckFailure(diff: DriftDiff): boolean {
  return /^(reachable|readable|accessible|available)$/i.test(String(diff.expected)) ||
    /^(unreachable|unreadable|list failed|read failed|connection failed|request failed|error:)/i.test(String(diff.actual))
}

export class DriftDetector {
  constructor(
    private db: PrismaClient,
    private getHandlers: (appId: string, configTypeId: string) => PipelineHandlers | null,
  ) {}

  /**
   * Run drift detection for all deployed configurations in an environment.
   * Called by a scheduled BullMQ job (e.g. hourly for prod, daily for staging).
   */
  private async latestDeployments(customerId: string, canvasId?: string, environmentId?: string) {
    return this.db.deployment.findMany({
      where: { customerId, ...(canvasId ? { canvasId } : {}), ...(environmentId ? { environmentId } : {}), status: 'SUCCEEDED' },
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      distinct: ['canvasId', 'environmentId'],
      include: { canvas: { include: { sections: { include: { fields: true } } } } },
    })
  }

  private async runDeployment(deployment: Awaited<ReturnType<DriftDetector['latestDeployments']>>[number]) {
    let error: string | null = null
    try {
      await this.detectForDeployment(deployment)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Drift check failed'
      throw err
    } finally {
      await this.db.deployment.update({ where: { id: deployment.id }, data: { lastDriftCheckAt: new Date(), lastDriftCheckError: error } })
    }
  }

  private async finalize(customerId: string, canvasId: string, work: () => Promise<void>) {
    let error: string | null = null
    try {
      await work()
    } catch (err) {
      error = err instanceof Error ? err.message : 'Drift check failed'
      throw err
    } finally {
      await this.db.configurationCanvas.updateMany({
        where: { id: canvasId, customerId },
        data: { driftCheckState: 'IDLE', lastDriftCheckAt: new Date(), lastDriftCheckError: error },
      })
    }
  }

  private async runDeployments(deployments: Awaited<ReturnType<DriftDetector['latestDeployments']>>) {
    const errors: string[] = []
    for (const deployment of deployments) {
      try { await this.runDeployment(deployment) }
      catch (err) { errors.push(err instanceof Error ? err.message : 'Drift check failed') }
    }
    if (errors.length) throw new Error(errors.join('; '))
  }

  async detectAll(customerId: string, environmentId: string): Promise<void> {
    const deployments = await this.latestDeployments(customerId, undefined, environmentId)
    const errors: string[] = []
    for (const deployment of deployments) {
      try { await this.finalize(customerId, deployment.canvasId, () => this.runDeployments([deployment])) }
      catch (err) { errors.push(err instanceof Error ? err.message : 'Drift check failed') }
    }
    if (errors.length) throw new Error(errors.join('; '))
  }

  async detectForCanvas(customerId: string, canvasId: string): Promise<void> {
    const deployments = await this.latestDeployments(customerId, canvasId)
    if (!deployments.length) throw new Error('No successful deployment is available to verify')
    await this.runDeployments(deployments)
  }

  async detectForCanvasAndFinalize(customerId: string, canvasId: string): Promise<void> {
    await this.finalize(customerId, canvasId, () => this.detectForCanvas(customerId, canvasId))
  }

  /** Verify precisely the environment belonging to a particular incident. */
  async verifyIncident(customerId: string, canvasId: string, environmentId: string): Promise<void> {
    const deployments = await this.latestDeployments(customerId, canvasId, environmentId)
    if (!deployments.length) throw new Error('No successful deployment is available to verify')
    await this.finalize(customerId, canvasId, () => this.runDeployments(deployments))
  }

  async detectForCustomer(customerId: string): Promise<void> {
    const deployments = await this.latestDeployments(customerId)
    const canvasIds = [...new Set(deployments.map(d => d.canvasId))]
    const errors: string[] = []
    for (const canvasId of canvasIds) {
      try { await this.detectForCanvasAndFinalize(customerId, canvasId) }
      catch (err) { errors.push(err instanceof Error ? err.message : 'Drift check failed') }
    }
    if (errors.length) throw new Error(errors.join('; '))
  }

  async sweepAll(): Promise<void> {
    const deployments = await this.db.deployment.findMany({
      where: { status: 'SUCCEEDED' },
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      distinct: ['canvasId', 'environmentId'],
      include: { canvas: { include: { sections: { include: { fields: true } } } } },
    })
    // Each environment has its own last check. A manual check in staging
    // must not postpone an overdue production check for the same canvas.
    const now = Date.now()
    const schedules = new Map<string, Awaited<ReturnType<typeof effectiveDriftFrequency>>>()
    const due = new Map<string, typeof deployments>()
    for (const d of deployments) {
      const key = JSON.stringify([d.customerId, d.appId])
      let frequency = schedules.get(key)
      if (!frequency) {
        frequency = await effectiveDriftFrequency(this.db, d.customerId, d.appId)
        schedules.set(key, frequency)
      }
      if (!isDue(frequency, d.lastDriftCheckAt, now)) continue
      const group = due.get(d.canvasId) || []
      group.push(d)
      due.set(d.canvasId, group)
    }
    const { loggerService } = await import('../../module/logger/logger.service')
    for (const [canvasId, group] of due) {
      try { await this.finalize(group[0].customerId, canvasId, () => this.runDeployments(group)) }
      catch (err) { loggerService.error(`Drift sweep failed for canvas ${canvasId}:`, err) }
    }
  }

  /**
   * Run drift detection for a specific deployment.
   */
  async detectForDeployment(deployment: {
    appId: string
    customerId: string
    environmentId: string
    canvasId: string
    id?: string
    completedAt?: Date | null
    lastDriftCheckAt?: Date | null
    historyId: string
    triggeredById: string
    canvas: { entityType: string; name: string; toolType: string; version?: number; sections: Array<{ name: string; fields: Array<{ key: string; value: unknown }> }> }
  }): Promise<void> {
    const handlers = this.getHandlers(deployment.appId, deployment.canvas.entityType)
    if (!handlers?.driftDetect) throw new Error('This configuration does not support drift verification')

    const configType = await this.db.appConfigurationType.findFirst({
      // Deployment stores the slug. The configuration type references App.id.
      where: { app: { appId: deployment.appId }, configTypeId: deployment.canvas.entityType },
    })
    if (!configType) throw new Error('Cannot verify drift without the registered configuration type')

    const candidates = await this.db.component.findMany({
      include: { tags: true },
      where: {
        customerId: deployment.customerId,
        ...(configType?.componentTypes?.length
          ? { type: { hasSome: configType.componentTypes } }
          : {}),
      },
    })

    const components = narrowToEnvironment(candidates, deployment.environmentId)
    if (deployment.appId === 'okta-identity' && (components.length !== 1 ||
      !components[0].type.includes('okta-org') || !components[0].tags.some(t => t.tagId === deployment.environmentId))) {
      throw new Error('Select exactly one registered Okta organization in the target environment.')
    }

    const env = await this.db.tag.findUniqueOrThrow({ where: { id: deployment.environmentId } })
    const user = await this.db.user.findFirst({ where: { customerId: deployment.customerId, isPlatformAdmin: true } })

    const snapshot = await this.db.configurationCanvasHistory.findUnique({
      where: { id: deployment.historyId, canvasId: deployment.canvasId },
    })

    if (!snapshot) throw new Error('The deployed configuration snapshot is unavailable')
    if (!snapshotSections(snapshot.snapshot) && deployment.canvas.version != null && snapshot.version !== deployment.canvas.version) {
      throw new Error('The deployed fields are unavailable. Cannot compare a newer canvas version.')
    }
    if (!components.length) throw new Error('No deployment targets are available to verify')
    const errors: string[] = []

    for (const component of components) {
      const scope = {
        appId: deployment.appId, configTypeId: deployment.canvas.entityType,
        customerId: deployment.customerId, canvasId: deployment.canvasId,
        environmentId: deployment.environmentId, componentId: component.id, targetHostname: component.hostname,
      }
      const saveObservation = async (diffs: DriftDiff[], checked: boolean) => {
        if (diffs.length) {
          await this.recordDrift(deployment, component, diffs)
        } else if (checked) {
          // Resolve any existing drift records for this component
          await this.db.driftRecord.updateMany({
            where: {
              appId: deployment.appId,
              configTypeId: deployment.canvas.entityType,
              canvasId: deployment.canvasId,
              environmentId: deployment.environmentId,
              customerId: deployment.customerId,
              componentId: component.id,
              isResolved: false,
            },
            data: { isResolved: true, resolvedAt: new Date(), resolvedAction: 'drift_cleared' },
          })
        }
      }
      try {
        if (usesDriftExport(scope.appId, scope.configTypeId)) {
          let source: CollectorSource = 'unknown'
          let state: 'changed' | 'matched' | 'failed' = 'failed'
          try {
            const diffs = await compareDriftExport(scope, deployment, snapshotSections(snapshot.snapshot), value => { source = value })
            await saveObservation(diffs, true)
            state = diffs.length ? 'changed' : 'matched'
          } finally {
            if (deployment.id) {
              await saveCollectorCheck(this.db, scope.customerId, deployment.id, scope.appId + '/' + scope.configTypeId, source, state)
            }
          }
          continue
        }
        const connectivity = await this.db.componentConnectivity.findUnique({
          where: { componentId: component.id },
        })

        // Prefer the component's linked Connection (credentialId); fall back to
        // the tool's first credential. Secrets are encrypted at rest — decrypt
        // before handing to handlers.
        const rawCredential = component.credentialId
          ? await this.db.credential.findFirst({ where: { id: component.credentialId, customerId: deployment.customerId } })
          : await this.db.credential.findFirst({
              where: { toolId: component.toolId, customerId: component.customerId },
            })
        const credential = rawCredential ? await resolveAppCredential(rawCredential) : null

        if (!credential && configType?.requiresCred !== false) throw new Error('Missing drift verification credential')

        // Resolve this server's connectivity provider — its explicit choice
        // (component.connectivityProviderId) first, else the tenant default —
        // mirroring deploy so drift is checked over the same path.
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

        // Drift detection runs as a scheduled job, not a live user action —
        // `user` is the tenant's first platform admin (found above) or
        // absent entirely. Resolve a real snapshot when we have a real
        // user; fall back to an empty, non-privileged snapshot otherwise
        // (apps must never treat drift-detect ctx.permissions as a bypass).
        const permissions = user
          ? await resolvePermissionSnapshotForUser(user.id)
          : SYSTEM_PERMISSION_SNAPSHOT

        const ctx: DriftContext = {
          appId: deployment.appId,
          customerId: deployment.customerId,
          configTypeId: deployment.canvas.entityType,
          canvas: {
            id: snapshot.id,
            canvasId: deployment.canvasId,
            version: snapshot.version,
            name: deployment.canvas.name,
            toolType: deployment.canvas.toolType,
            entityType: deployment.canvas.entityType,
            // Some handlers read canvas, others deployedConfig. Both must use the deployed version.
            ...canvasItemsOf(snapshotSections(snapshot.snapshot) ?? deployment.canvas.sections),
            snapshot: snapshot.snapshot as Record<string, unknown>,
          },
          environment: { id: env.id, name: env.name },
          user: user ? { id: user.id, email: user.email, name: user.name } : { id: 'system', email: 'system', name: 'System' },
          settings: {},
          platform: createPlatformDataApi(this.db, deployment.customerId, component.id, deployment.environmentId, component.hostname),
          permissions,
          component: {
            id: component.id,
            hostname: component.hostname,
            port: component.port,
            type: component.type,
            toolId: component.toolId,
          },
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
          connectivityProvider: provider
            ? await (async () => {
                const rawConfig = (provider.config ?? {}) as Record<string, unknown>
                const { getAdapter } = await import('../../module/connectivity-provider/adapters')
                const { decryptFields } = await import('../../utils/encryption')
                const adapter = getAdapter(provider.providerType)
                return {
                  id: provider.id,
                  providerType: provider.providerType,
                  name: provider.name,
                  status: provider.status,
                  config: decryptFields(rawConfig, adapter.getSensitiveFields()),
                }
              })()
            : null,
          deployedConfig: {
            id: snapshot.id,
            canvasId: deployment.canvasId,
            version: snapshot.version,
            name: deployment.canvas.name,
            toolType: deployment.canvas.toolType,
            entityType: deployment.canvas.entityType,
            // The DESIRED state is the frozen deploy-time snapshot (the canvas
            // serialized at deploy), NOT the live canvas — which may hold
            // undeployed edits. Reconstruct its items/sections so handlers, which
            // read deployedConfig.sections, see the approved spec. (Previously
            // hard-coded to [], so every drift check saw an empty desired spec and
            // reported no drift.) Fall back to the current canvas for any legacy
            // snapshot that predates section serialization.
            ...canvasItemsOf(snapshotSections(snapshot.snapshot) ?? deployment.canvas.sections),
            snapshot: snapshot.snapshot as Record<string, unknown>,
          },
        }

        ctx.canvas = await resolveReferences(this.db, deployment.customerId, deployment.environmentId, ctx.canvas)
        ctx.deployedConfig = { ...ctx.deployedConfig, items: ctx.canvas.items, sections: ctx.canvas.sections }
        const result = await handlers.driftDetect(ctx)

        const diffs = result.diffs.filter(diff => !isCheckFailure(diff))
        const checked = result.checked !== false && diffs.length === result.diffs.length &&
          result.hasDrift === (result.diffs.length > 0)
        if (!checked) errors.push(component.hostname)
        await saveObservation(diffs, checked)
      } catch (err) {
        errors.push(component.hostname)
        // Log but don't fail the entire run — use dynamic import to avoid circular deps
        const { loggerService } = await import('../../module/logger/logger.service')
        loggerService.error(`Drift detection failed for component ${component.hostname}:`, err)
      }
    }
    if (errors.length) throw new Error('Could not verify drift on ' + errors.length + ' target(s). Check connectivity, permissions and any configured drift exports.')
  }

  /**
   * Record a drift detection result
   */
  private async recordDrift(
    deployment: any,
    component: { id: string; hostname: string },
    diffs: DriftDiff[],
  ): Promise<void> {
    // Determine max severity
    const severity = diffs.some((d) => d.severity === 'critical')
      ? 'critical'
      : diffs.some((d) => d.severity === 'warning')
        ? 'warning'
        : 'info'

    // Check if there's already an unresolved drift for this component
    const existing = await this.db.driftRecord.findFirst({
      where: {
        appId: deployment.appId,
        configTypeId: deployment.canvas.entityType,
        canvasId: deployment.canvasId,
        environmentId: deployment.environmentId,
        customerId: deployment.customerId,
        componentId: component.id,
        isResolved: false,
      },
    })

    if (existing) {
      // Update existing drift record with latest diffs
      await this.db.driftRecord.update({
        where: { id: existing.id },
        data: { diffs: diffs as unknown as Prisma.InputJsonValue, severity, detectedAt: new Date() },
      })
    } else {
      // Create new drift record
      await this.db.driftRecord.create({
        data: {
          appId: deployment.appId,
          configTypeId: deployment.canvas.entityType,
          canvasId: deployment.canvasId,
          environmentId: deployment.environmentId,
          customerId: deployment.customerId,
          componentId: component.id,
          severity,
          diffs: diffs as unknown as Prisma.InputJsonValue,
        },
      })
    }

    // Create a platform alert for critical drift
    if (severity === 'critical') {
      await this.db.platformAlert.create({
        data: {
          severity: 'critical',
          category: 'security',
          title: `Configuration drift detected on ${component.hostname}`,
          message: `${diffs.length} unauthorized change(s) detected outside the Security-as-Code pipeline`,
          details: { appId: deployment.appId, componentId: component.id, diffs } as unknown as Prisma.InputJsonValue,
          customerId: deployment.customerId,
        },
      })
    }
  }
}
