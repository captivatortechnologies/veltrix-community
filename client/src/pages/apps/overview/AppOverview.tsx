import { RelationshipPanel } from './RelationshipPanel'
import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BookOpen, CircleAlert, CircleCheck, Clock3, Layers, LayoutDashboard, Rocket } from 'lucide-react'
import { Skeleton } from '@/components/shared/Skeleton'
import { useApps } from '../../../contexts/AppContext'
import { useAppContext } from '../../../appRuntime/installHostRuntime'
import { pipelinePath } from '../pipelineStatus'
import { ConfigTypeDirectory } from './ConfigTypeDirectory'
import { ReadinessChecklist } from './ReadinessChecklist'
import { OverviewWarning } from './OverviewWarning'
import { useAppOverviewData } from './useAppOverviewData'

export interface AppOverviewProps {
  /** The app's own description of what it manages, shown as prose. */
  children?: React.ReactNode
}

/**
 * The shared Overview page for an installed app, provided by the platform so
 * every app's landing page reflects the tenant's own state: the steps left
 * before a first deployment, the pipeline at a glance, and the configuration
 * types as links. Apps pass only their prose.
 */
const AppOverview: React.FC<AppOverviewProps> = ({ children }) => {
  const { appId } = useAppContext()
  const { enabledApps } = useApps()
  const app = enabledApps.find((candidate) => candidate.appId === appId)
  const data = useAppOverviewData(app)

  if (data.isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  const { steps, counts, configTypes } = data
  const setupDone = steps.every((step) => step.done)
  const metrics = [
    { label: 'Configurations', count: counts.total, icon: Layers, tint: 'bg-surface-hover text-content-secondary' },
    { label: 'Awaiting approval', count: counts.awaitingApproval, icon: Clock3, status: 'PENDING_APPROVAL', tint: 'bg-warning-subtle text-warning-subtle-foreground' },
    { label: 'Ready to deploy', count: counts.readyToDeploy, icon: Rocket, status: 'APPROVED', tint: 'bg-primary-subtle text-primary-subtle-foreground' },
    { label: 'Needs attention', count: counts.failed, icon: CircleAlert, status: 'attention', tint: 'bg-danger-subtle text-danger-subtle-foreground' },
    { label: 'Deployed', count: counts.deployed, icon: CircleCheck, status: 'DEPLOYED', tint: 'bg-success-subtle text-success-subtle-foreground' },
  ]

  return (
    <div className="space-y-6 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">App overview</h2>
        <div className="flex flex-wrap items-center gap-2">
        {app?.pages?.some(page => page.path === '/setup') && (
          <Link to={`/apps/${appId}/setup`} className="inline-flex min-h-10 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
            <BookOpen size={16} aria-hidden className="mr-2" />Setup guide
          </Link>
        )}
        <Link to={'/apps/' + encodeURIComponent(appId) + '?dashboard=1'}
          className="inline-flex items-center min-h-10 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover">
          <LayoutDashboard size={16} aria-hidden className="mr-2" />View app dashboard
        </Link>
        </div>
      </div>
      {data.unavailable.length ? <OverviewWarning unavailable={data.unavailable} retry={data.retry} /> : !setupDone && <ReadinessChecklist steps={steps} />}

      {counts.total > 0 && (
        <section aria-label="Pipeline at a glance" className="grid grid-cols-2 gap-3 xl:grid-cols-5">
          {metrics.map(({ label, count, icon: Icon, status, tint }) => (
            <Link key={label} to={pipelinePath(appId, status)}
              className="group flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border bg-surface-raised p-3 hover:border-primary hover:shadow-sm focus-visible:ring-2 focus-visible:ring-primary first:col-span-2 first:flex-row first:items-center sm:p-4 xl:first:col-span-1 xl:first:flex-col xl:first:items-stretch">
              <span className="flex items-center justify-between gap-2">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tint}`}><Icon size={17} aria-hidden /></span>
                <ArrowUpRight size={15} className={`text-content-secondary group-hover:text-content-primary ${status ? '' : 'hidden xl:block'}`} aria-hidden />
              </span>
              <span className={`flex flex-col items-start gap-1 ${status ? '' : 'flex-1 flex-row flex-wrap items-center justify-between xl:flex-none xl:flex-col xl:items-start'}`}>
                <span className="text-sm font-medium text-content-secondary">{label}</span>
                <span className="text-2xl font-semibold tabular-nums text-content-primary">{count}</span>
              </span>
            </Link>
          ))}
        </section>
      )}

      <RelationshipPanel key={appId} appId={appId} />

      {children && (
        <section aria-label="About this app" className="max-w-3xl space-y-3 text-sm leading-relaxed text-content-secondary">
          {children}
        </section>
      )}

      <ConfigTypeDirectory appId={appId} types={configTypes} countsAvailable={!data.unavailable.includes('configurations')} />
    </div>
  )
}

export default AppOverview
