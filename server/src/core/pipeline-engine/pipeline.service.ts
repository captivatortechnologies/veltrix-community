import { resolveAppCredential } from '../../module/okta-connector/renewal'
import { PlanConflict, reviewPromotion } from './deployment-plan'
import { resolveReferences, guardRemoval } from './relationships'
import { creationRollback, canRemoveCreatedLinks, canRemoveCreatedGroups, retryableActionRemoval } from './first-deployment-rollback'
import { claimRecovery, inspectRecovery, RecoveryConflict, releaseRecovery } from './deployment-recovery'
import { ACTIVE_DEPLOYMENT_STATUSES } from './deployment-statuses'
// ========================================================================
// Pipeline Service - The core orchestrator for Security-as-Code
//
// This service coordinates the full lifecycle:
//   Author -> Validate -> Approve -> Deploy -> Monitor -> Drift Detect
//
// Apps provide handlers; this engine calls them in the right order
// with the right context, strategies, and rollback guarantees.
// ========================================================================

import { PrismaClient } from '@prisma/client'
import type {
  ValidateJobData,
  DeployJobData,
  RollbackJobData,
  PipelineHandlers,
  PipelineContext,
  CanvasSnapshot,
  EnvironmentRef,
  UserRef,
} from './types'
import type { ValidationResult, DeploymentStrategy } from '../../../../shared/types/pipeline'
import { createPlatformDataApi } from './platform-data-api'
import { toCanvasItems } from './canvasSnapshot'
import { resolvePermissionSnapshotForUser } from '../../lib/permissions'
import { resolveConnectionForConfigType } from './connection-resolver'
import { ticketingService } from '../../module/ticketing/ticketing.service'

export class PipelineService {
  constructor(
    private db: PrismaClient,
    private getHandlers: (appId: string, configTypeId: string) => PipelineHandlers | null,
    private enqueueJob: (queue: string, data: unknown) => Promise<void>,
  ) {}

  // ------------------------------------------------------------------
  // VALIDATE: Run app's validator on a canvas before approval
  // ------------------------------------------------------------------
  async validate(canvasId: string, userId: string): Promise<ValidationResult> {
    const canvas = await this.db.configurationCanvas.findUniqueOrThrow({
      where: { id: canvasId },
      include: { sections: { include: { fields: true } }, tags: true },
    })

    if (canvas.status !== 'DRAFT' && canvas.status !== 'VALIDATION_FAILED') {
      throw new Error(`Canvas must be in DRAFT or VALIDATION_FAILED to validate. Current: ${canvas.status}`)
    }

    // Update status to VALIDATION_PENDING
    await this.db.configurationCanvas.update({
      where: { id: canvasId },
      data: { status: 'VALIDATION_PENDING' },
    })

    const handlers = this.getHandlers(canvas.toolType, canvas.entityType)
    if (!handlers) {
      // No app registered for this toolType/entityType - skip validation
      await this.db.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'DRAFT' },
      })
      return { valid: true, errors: [], warnings: [] }
    }

    try {
      const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } })
      const result: ValidationResult = { valid: true, errors: [], warnings: [] }
      const ids = [...new Set(canvas.tags.map(t => t.tagId))]
      // Resolve references and credentials independently. Only unassigned drafts use static defaults.
      for (const tagId of ids.length ? ids : [undefined]) {
        const environment = tagId === undefined
          ? { id: 'default', name: 'default' }
          : await this.db.tag.findFirst({
              where: { id: tagId, customerId: canvas.customerId },
              select: { id: true, name: true },
            })
        if (!environment) throw new Error('A saved environment is unavailable. Review the configuration.')
        const snapshot = this.buildCanvasSnapshot(canvas)
        const ctx = await this.buildPipelineContext(canvas, snapshot, environment, user)

        // Best-effort: give validate the same connection deploy will use, so a
        // validator can do LIVE checks (e.g. verify referenced ids exist in the
        // target system). If nothing is registered, validate runs static-only.
        try {
          const conn = await resolveConnectionForConfigType(
            canvas.customerId,
            canvas.toolType,
            canvas.entityType,
            { environmentId: environment.id },
          )
          ctx.component = conn.component
          ctx.credential = conn.credential
        } catch {
          // best-effort — validate stays static-only if resolution fails
        }

        const prefix = ids.length > 1 ? '[' + environment.name + '] ' : ''
        let outcome: ValidationResult
        try {
          ctx.canvas = await resolveReferences(this.db, canvas.customerId, environment.id, snapshot)
          outcome = await handlers.validate(ctx)
        } catch (error) {
          if (!prefix || !(error instanceof Error)) throw error
          throw new Error(prefix + error.message)
        }
        result.valid = result.valid && outcome.valid
        result.errors.push(...outcome.errors.map(issue => ({ ...issue, message: prefix + issue.message })))
        result.warnings.push(...outcome.warnings.map(issue => ({ ...issue, message: prefix + issue.message })))
      }

      await this.db.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: result.valid ? 'DRAFT' : 'VALIDATION_FAILED' },
      })

      // Reflect the validate outcome onto any linked ticket (best-effort, async).
      void ticketingService
        .reflectActivity(
          canvasId,
          canvas.customerId,
          result.valid
            ? `Validation passed for "${canvas.name}"`
            : `Validation failed for "${canvas.name}" (${result.errors.length} issue(s))`,
        )
        .catch(() => {})

      return result
    } catch (err) {
      await this.db.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'VALIDATION_FAILED' },
      })
      throw err
    }
  }

  // ------------------------------------------------------------------
  // SUBMIT FOR APPROVAL: Validate first, then move to pending approval
  // ------------------------------------------------------------------
  async submitForApproval(
    canvasId: string,
    userId: string,
    approvers: Array<{ approverId: string; environmentTagIds: string[] }>,
    submissionComment?: string,
  ): Promise<void> {
    const canvas = await this.db.configurationCanvas.findUniqueOrThrow({
      where: { id: canvasId },
      include: { sections: { include: { fields: true } }, tags: true },
    })

    if (canvas.status !== 'DRAFT' && canvas.status !== 'VALIDATION_FAILED') {
      throw new Error(`Canvas must be in DRAFT to submit for approval. Current: ${canvas.status}`)
    }

    // Run validation first
    const validationResult = await this.validate(canvasId, userId)
    if (!validationResult.valid) {
      throw new Error(`Validation failed: ${validationResult.errors.map((e) => e.message).join(', ')}`)
    }

    // Check environment policy for approval requirements
    const saved = canvas.tags.map(t => t.tagId)
    const policies = await Promise.all(saved.map(id => this.getEnvironmentPolicyById(id, canvas.customerId, canvas.toolType)))
    if (policies.length && policies.every(p => p?.requireApproval === false)) {
      // Auto-approve if policy says no approval needed
      await this.db.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'APPROVED' },
      })
      await this.createHistoryEntry(canvasId, userId, 'APPROVED', 'Auto-approved by environment policy')
      return
    }

    // Create approval records
    await this.db.$transaction(async (tx) => {
      // Clear any existing approvals
      await tx.configurationCanvasApproval.deleteMany({ where: { canvasId } })

      for (const approver of approvers) {
        const approval = await tx.configurationCanvasApproval.create({
          data: {
            canvasId,
            approverId: approver.approverId,
            submissionComment,
          },
        })

        const targets = approver.environmentTagIds.length ? approver.environmentTagIds : saved
        if (saved.length && targets.some(id => !saved.includes(id))) throw new Error('Environment is not assigned to this configuration')
        if (targets.length > 0) {
          await tx.configurationCanvasApprovalEnvironment.createMany({
            data: targets.map((tagId) => ({
              approvalId: approval.id,
              tagId,
            })),
          })
        }
      }

      await tx.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'PENDING_APPROVAL' },
      })
    })

    await this.createHistoryEntry(canvasId, userId, 'UPDATED', submissionComment || 'Submitted for approval')
  }

  // ------------------------------------------------------------------
  // APPROVE / REJECT
  // ------------------------------------------------------------------
  async approve(canvasId: string, userId: string, comment?: string): Promise<void> {
    const approval = await this.db.configurationCanvasApproval.findUnique({
      where: { canvasId_approverId: { canvasId, approverId: userId } },
    })

    if (!approval) {
      throw new Error('You are not assigned as an approver for this canvas')
    }

    if (approval.status !== 'PENDING') {
      throw new Error(`Approval already ${approval.status}`)
    }

    await this.db.configurationCanvasApproval.update({
      where: { id: approval.id },
      data: { status: 'APPROVED', comment, respondedAt: new Date() },
    })

    // Check if ALL approvers have approved
    const allApprovals = await this.db.configurationCanvasApproval.findMany({
      where: { canvasId },
    })

    const allApproved = allApprovals.every((a) => a.status === 'APPROVED')

    if (allApproved) {
      await this.db.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'APPROVED' },
      })
      await this.createHistoryEntry(canvasId, userId, 'APPROVED', 'All approvers approved')
    }
  }

  async reject(canvasId: string, userId: string, reason: string): Promise<void> {
    const approval = await this.db.configurationCanvasApproval.findUnique({
      where: { canvasId_approverId: { canvasId, approverId: userId } },
    })

    if (!approval) {
      throw new Error('You are not assigned as an approver for this canvas')
    }

    await this.db.$transaction(async (tx) => {
      await tx.configurationCanvasApproval.update({
        where: { id: approval.id },
        data: { status: 'REJECTED', comment: reason, respondedAt: new Date() },
      })

      // Any rejection reverts canvas to DRAFT
      await tx.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'DRAFT' },
      })

      // Reset other pending approvals
      await tx.configurationCanvasApproval.updateMany({
        where: { canvasId, status: 'PENDING' },
        data: { status: 'PENDING' },
      })
    })

    await this.createHistoryEntry(canvasId, userId, 'REJECTED', reason)
  }

  // ------------------------------------------------------------------
  // DEPLOY: Queue a deployment job for a canvas
  // ------------------------------------------------------------------
  async deploy(
    canvasId: string,
    environmentId: string,
    triggeredById: string,
    strategyOverride?: DeploymentStrategy,
    pin?: { version: number; customerId: string; status: 'APPROVED' | 'DEPLOYED'; recover: boolean },
  ): Promise<string> {
    const canvas = await this.db.configurationCanvas.findUniqueOrThrow({
      where: { id: canvasId },
      include: {
        sections: { include: { fields: true } },
        tags: true,
        approvals: { select: { environments: { select: { tagId: true } } } },
        history: { orderBy: { version: 'desc' }, take: 1 },
      },
    })

    const reviewed = canvas.approvals?.flatMap(a => a.environments.map(e => e.tagId)) ?? []
    if (canvas.tags?.length && !canvas.tags.some(t => t.tagId === environmentId)) {
      throw new Error('Deployment target is not assigned to this configuration')
    }
    if (reviewed.length && !reviewed.includes(environmentId)) {
      throw new Error('Deployment target was not included in the review')
    }

    // APPROVED is the normal gate. DEPLOYED re-deploys the same config, and
    // DEPLOYMENT_FAILED / ROLLED_BACK let a failed or reverted deploy be retried
    // as-is (e.g. after fixing the cause in the target system) without a fresh
    // approval cycle. Editing the config instead resets it to DRAFT and forces
    // re-approval (see configuration-canvas.service.update).
    const DEPLOYABLE_STATUSES = ['APPROVED', 'DEPLOYED', 'DEPLOYMENT_FAILED', 'ROLLED_BACK']
    if (!DEPLOYABLE_STATUSES.includes(canvas.status)) {
      throw new Error(
        `Canvas must be approved (or a failed/rolled-back deploy) to deploy. Current: ${canvas.status}`,
      )
    }

    // Check environment promotion requirement
    const policy = await this.getEnvironmentPolicyById(environmentId, canvas.customerId, canvas.toolType)
    if (policy?.requirePreviousEnv && policy.previousEnvTagId) {
      const previousDeployment = await this.db.deployment.findFirst({
        where: {
          canvasId,
          environmentId: policy.previousEnvTagId,
          status: 'SUCCEEDED',
        },
        orderBy: { completedAt: 'desc' },
      })
      if (!previousDeployment) {
        throw new Error('This configuration must be successfully deployed to the previous environment first')
      }
    }

    await resolveReferences(this.db, canvas.customerId, environmentId, this.buildCanvasSnapshot(canvas))
    const strategy = strategyOverride || policy?.deploymentStrategy || 'ROLLING'
    const latestHistory = canvas.history[0]

    if (!latestHistory) {
      throw new Error('Canvas has no version history')
    }

    // Find previous deployment in this environment (for rollback reference)
    const previousDeployment = await this.db.deployment.findFirst({
      where: { canvasId, environmentId, status: 'SUCCEEDED' },
      orderBy: { completedAt: 'desc' },
    })

    // Create deployment record
    const record = {
      data: {
        canvasId,
        historyId: latestHistory.id,
        environmentId,
        customerId: canvas.customerId,
        appId: canvas.toolType,
        strategy,
        status: 'QUEUED' as const,
        previousDeploymentId: previousDeployment?.id,
        triggeredById,
      },
    }
    const deployment = pin
      ? await this.db.$transaction(async (tx) => {
          if (latestHistory.version !== pin.version) throw new PlanConflict('Deployment version changed.')

          const claim = await tx.configurationCanvas.updateMany({
            where: {
              id: canvasId,
              customerId: pin.customerId,
              status: pin.status,
              version: pin.version,
              tags: { some: { tagId: environmentId } },
              approvals: { some: { status: 'APPROVED', environments: { some: { tagId: environmentId } } } },
              deployments: {
                none: {
                  environmentId,
                  status: {
                    in: ['QUEUED', 'IN_PROGRESS', 'HEALTH_CHECKING', 'PAUSED', 'ROLLING_BACK', 'SUCCEEDED'],
                  },
                },
              },
            },
            data: { status: 'DEPLOYMENT_QUEUED' },
          })
          if (claim.count !== 1)
            throw new PlanConflict(
              'Configuration changed or already queued. Review the environment and approval again.',
            )
          return tx.deployment.create(record)
        })
      : await this.db.deployment.create(record)

    if (!pin)
      await this.db.configurationCanvas.update({
        where: { id: canvasId },
        data: { status: 'DEPLOYMENT_QUEUED' },
      })

    // Enqueue the deployment job
    const jobData: DeployJobData = {
      ...(pin?.recover ? { planRecovery: true } : {}),
      deploymentId: deployment.id,
      canvasId,
      historyId: latestHistory.id,
      environmentId,
      customerId: canvas.customerId,
      appId: canvas.toolType,
      configTypeId: canvas.entityType,
      strategy,
      triggeredById,
    }

    await this.enqueueJob('pipeline-deploy', jobData)
    await this.createHistoryEntry(canvasId, triggeredById, 'DEPLOYED', `Deployment queued to environment`)

    return deployment.id
  }

  // ------------------------------------------------------------------
  // ROLLBACK: Revert a deployment to the previous version
  // ------------------------------------------------------------------
  async rollback(deploymentId: string, userId: string, reason: string, guarded = false): Promise<string> {
    const deployment = await this.db.deployment.findUniqueOrThrow({
      where: { id: deploymentId },
      include: { canvas: { select: { entityType: true } } },
    })

    await guardRemoval(
      this.db,
      deployment.customerId,
      deployment.appId,
      deployment.canvasId,
      deployment.environmentId,
    )
    const retryRemoval = retryableActionRemoval(deployment) && !!deployment.rolledBackAt
    if (
      !retryRemoval && !deployment.previousDeploymentId &&
      !canRemoveCreatedGroups(deployment) &&
      !canRemoveCreatedLinks(deployment) && !creationRollback(deployment)
    ) {
      throw new Error('No previous deployment to rollback to')
    }

    // Create a new deployment record for the rollback
    const rollbackDeployment = await this.db.$transaction(async (tx) => {
      if (!deployment.previousDeploymentId || guarded) {
        // Claim the exact run and reject stale or concurrent first-run removals.
        const claimed = await tx.deployment.updateMany({
          where: {
            id: deployment.id,
            status: retryRemoval ? 'ROLLING_BACK' : 'SUCCEEDED',
            ...(retryRemoval ? { rolledBackAt: deployment.rolledBackAt } : {}),
            previousDeploymentId: deployment.previousDeploymentId,
            canvas: {
              status: 'DEPLOYED',
              deployments: retryRemoval ? {
                some: {
                  previousDeploymentId: deployment.id, status: 'FAILED', completedAt: { not: null },
                  customerId: deployment.customerId, environmentId: deployment.environmentId,
                  appId: deployment.appId, historyId: deployment.historyId, strategy: 'DIRECT',
                },
                none: {
                  environmentId: deployment.environmentId, id: { not: deployment.id },
                  startedAt: { gte: deployment.startedAt },
                  OR: [
                    { previousDeploymentId: null }, { previousDeploymentId: { not: deployment.id } },
                    { status: { not: 'FAILED' } }, { completedAt: null },
                  ],
                },
              } : {
                none: {
                  environmentId: deployment.environmentId,
                  id: { not: deployment.id },
                  startedAt: { gte: deployment.startedAt },
                },
              },
            },
          },
          data: { status: 'ROLLING_BACK', rolledBackById: userId, rolledBackAt: new Date() },
        })
        if (claimed.count !== 1) throw new Error('Deployment changed. Refresh before rolling back.')
      } else {
        await tx.deployment.update({
          where: { id: deploymentId },
          data: { status: 'ROLLING_BACK', rolledBackById: userId, rolledBackAt: new Date() },
        })
      }
      return tx.deployment.create({
        data: {
          canvasId: deployment.canvasId,
          historyId: deployment.historyId,
          environmentId: deployment.environmentId,
          customerId: deployment.customerId,
          appId: deployment.appId,
          strategy: 'DIRECT', // Rollbacks are always direct
          status: 'QUEUED',
          previousDeploymentId: deploymentId,
          triggeredById: userId,
        },
      })
    })

    const jobData: RollbackJobData = {
      deploymentId: rollbackDeployment.id,
      reason,
      triggeredById: userId,
    }

    await this.enqueueJob('pipeline-rollback', jobData)
    await this.createHistoryEntry(deployment.canvasId, userId, 'REVERTED', reason)

    return rollbackDeployment.id
  }

  // ------------------------------------------------------------------
  // PAUSE / RESUME a deployment in progress
  // ------------------------------------------------------------------
  async pauseDeployment(deploymentId: string): Promise<void> {
    await this.db.deployment.update({
      where: { id: deploymentId },
      data: { status: 'PAUSED' },
    })

    const deployment = await this.db.deployment.findUniqueOrThrow({ where: { id: deploymentId } })
    await this.db.configurationCanvas.update({
      where: { id: deployment.canvasId },
      data: { status: 'DEPLOYMENT_PAUSED' },
    })
  }

  async recoverDeployment(
    deploymentId: string,
    customerId: string,
    userId: string,
    action: 'retry' | 'resume',
  ) {
    const run = await this.db.deployment.findFirst({
      where: {
        id: deploymentId,
        customerId,
        environment: { customerId },
        canvas: { customerId },
        status: action === 'retry' ? 'FAILED' : 'PAUSED',
      },
      include: { canvas: { select: { entityType: true } } },
    })
    if (!run) throw new RecoveryConflict('This run is no longer available for recovery.')
    const { canvasId, environmentId, historyId, appId, strategy } = run
    const { id, recoveryLogId } = await this.db.$transaction((tx) => claimRecovery(tx, run, userId))
    try {
      await this.enqueueJob('pipeline-deploy', {
        deploymentId: id,
        canvasId,
        historyId,
        environmentId,
        customerId,
        appId,
        recoveryLogId,
        configTypeId: run.canvas.entityType,
        strategy,
        triggeredById: userId,
      } satisfies DeployJobData)
    } catch (error) {
      await this.db.$transaction((tx) => releaseRecovery(tx, run, id, recoveryLogId))
      throw error
    }
    return id
  }

  // ------------------------------------------------------------------
  // PROMOTE: Deploy to the next environment in the chain
  // ------------------------------------------------------------------
  async promote(
    deploymentId: string,
    targetEnvironmentId: string,
    userId: string,
    customerId: string,
  ): Promise<string> {
    const source = await reviewPromotion(this.db, customerId, deploymentId, targetEnvironmentId,resolveAppCredential)
    return this.deploy(source.canvasId, targetEnvironmentId, userId, undefined, {
      version: source.version,
      status: 'DEPLOYED',
      customerId,
      recover: false,
    })
  }

  // ------------------------------------------------------------------
  // GET deployment status
  // ------------------------------------------------------------------
  async getDeploymentStatus(deploymentId: string, customerId: string) {
    const deployment = await this.db.deployment.findUnique({
      where: { id: deploymentId, customerId },
      include: {
        logs: { orderBy: { timestamp: 'desc' }, take: 50 },
        canvas: { select: { name: true, toolType: true, entityType: true } },
        environment: { select: { id: true, name: true } },
        triggeredBy: { select: { id: true, name: true, email: true } },
      },
    })
    if (!deployment) return null
    // Surface the most recent error-log line as a top-level `error` so callers
    // (the deploy poll → failure modal) get the reason WHY, not just "FAILED".
    // Strip the internal "Deployment failed: " prefix the orchestrator adds.
    const errorLog = deployment.logs.find((l) => l.level === 'error')
    const error = errorLog ? errorLog.message.replace(/^Deployment failed:\s*/i, '') : null
    const recovery =
      deployment.status === 'FAILED' || deployment.status === 'PAUSED'
        ? await inspectRecovery(this.db, deployment)
        : undefined
    return { ...deployment, error, recovery }
  }

  // ------------------------------------------------------------------
  // GET pipeline overview for a customer
  // ------------------------------------------------------------------
  async getPipelineSummary(customerId: string) {
    const [pendingApprovals, activeDeployments, failedDeployments, unresolvedDrifts] = await Promise.all([
      this.db.configurationCanvas.count({
        where: { customerId, status: 'PENDING_APPROVAL' },
      }),
      this.db.deployment.count({
        where: { customerId, status: { in: [...ACTIVE_DEPLOYMENT_STATUSES] } },
      }),
      this.db.deployment.count({
        where: { customerId, status: 'FAILED' },
      }),
      this.db.driftRecord.count({
        where: { customerId, isResolved: false },
      }),
    ])

    return {
      pendingValidations: 0, // Validations are synchronous
      pendingApprovals,
      activeDeployments,
      failedDeployments,
      unresolvedDrifts,
    }
  }

  // ------------------------------------------------------------------
  // HELPERS
  // ------------------------------------------------------------------

  private buildCanvasSnapshot(canvas: any): CanvasSnapshot {
    const items = toCanvasItems(canvas.sections)
    return {
      id: canvas.history?.[0]?.id || canvas.id,
      canvasId: canvas.id,
      version: canvas.version,
      name: canvas.name,
      toolType: canvas.toolType,
      entityType: canvas.entityType,
      items,
      sections: items,
      snapshot: canvas.history?.[0]?.snapshot || {},
    }
  }

  private async buildPipelineContext(
    canvas: any,
    snapshot: CanvasSnapshot,
    environment: EnvironmentRef,
    user: any,
  ): Promise<PipelineContext> {
    return {
      appId: canvas.toolType,
      customerId: canvas.customerId,
      configTypeId: canvas.entityType,
      canvas: snapshot,
      environment,
      user: { id: user.id, email: user.email, name: user.name },
      settings: {},
      platform: createPlatformDataApi(this.db, canvas.customerId),
      permissions: await resolvePermissionSnapshotForUser(user.id),
    }
  }

  private async getEnvironmentPolicy(canvas: any) {
    const canvasTags = canvas.tags || []
    if (canvasTags.length === 0) return null

    // App-specific policy first (appId = the app slug / canvas.toolType)...
    const appPolicy = await this.db.environmentPolicy.findUnique({
      where: {
        tagId_customerId_appId: {
          tagId: canvasTags[0].tagId,
          customerId: canvas.customerId,
          appId: canvas.toolType,
        },
      },
    })
    if (appPolicy) return appPolicy

    // ...then fall back to the global policy (stored with appId ''), so a
    // requireApproval set globally in the Environments UI is honored here.
    return this.db.environmentPolicy.findFirst({
      where: {
        tagId: canvasTags[0].tagId,
        customerId: canvas.customerId,
        appId: '',
      },
    })
  }

  private async getEnvironmentPolicyById(envId: string, customerId: string, appId: string) {
    // Try app-specific policy first, then global
    const appPolicy = await this.db.environmentPolicy.findUnique({
      where: { tagId_customerId_appId: { tagId: envId, customerId, appId } },
    })
    if (appPolicy) return appPolicy

    return this.db.environmentPolicy.findUnique({
      where: { tagId_customerId_appId: { tagId: envId, customerId, appId: '' } },
    })
  }

  private async createHistoryEntry(canvasId: string, userId: string, action: string, comment?: string) {
    const canvas = await this.db.configurationCanvas.findUniqueOrThrow({
      where: { id: canvasId },
      include: { sections: { include: { fields: true } } },
    })

    await this.db.configurationCanvasHistory.create({
      data: {
        canvasId,
        version: canvas.version,
        action: action as any,
        snapshot: JSON.parse(JSON.stringify(canvas)),
        userId,
        comment,
      },
    })
  }
}
