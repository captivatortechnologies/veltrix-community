import { SUMMARY_LINKS } from './pipeline/queueLinks'
import React, { useEffect, useState } from 'react'
import GettingStarted from './GettingStarted'
import { Link, useSearchParams } from 'react-router-dom'
import { GitBranch, Puzzle, ShieldCheck, AlertCircle } from 'lucide-react'
import { PipelineSummaryCards, pipelineApi, type PipelineSummary } from '../components/shared/Pipeline'
import AppsIntegrationsCard from './HomePageDashboards/AppsIntegrationsCard'
import SandboxesCard from './HomePageDashboards/SandboxesCard'
import { Shortcuts } from './HomePageDashboards/Shortcuts'
import RecentActivity from './HomePageDashboards/RecentActivity'
import { useBrand } from '../brand'

const EMPTY_SUMMARY: PipelineSummary = {
  pendingValidations: 0,
  pendingApprovals: 0,
  activeDeployments: 0,
  failedDeployments: 0,
  unresolvedDrifts: 0,
}

const HomePage: React.FC = () => {
  const [params] = useSearchParams()
  return params.get('setup') === '1' ? <GettingStarted /> : <Dashboard />
}

const Dashboard: React.FC = () => {
  const brand = useBrand()
  const [attempt, setAttempt] = useState(0)
  const [summary, setSummary] = useState<PipelineSummary>(EMPTY_SUMMARY)
  const [summaryLoading, setSummaryLoading] = useState(true)
  const [summaryError, setSummaryError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setSummaryLoading(true)
    setSummaryError(null)
    pipelineApi
      .getSummary()
      .then((data) => {
        if (!cancelled) setSummary(data)
      })
      .catch((err) => {
        if (!cancelled)
          setSummaryError(err instanceof Error ? err.message : 'Failed to load pipeline summary')
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">Dashboard</h1>
          <p className="mt-1.5 text-sm text-content-secondary">Track deployments, apps and recent changes in {brand.name}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/?setup=1" className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover">Get started</Link>
          <Link to="/apps" aria-label="Apps" className="hidden min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 sm:inline-flex text-sm font-medium hover:bg-surface-hover">
            <Puzzle size={16} aria-hidden /> Apps
          </Link>
          <Link to="/pipeline/drift" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover">
            <ShieldCheck size={16} aria-hidden /> Review drift
          </Link>
          <Link to="/pipeline" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
            <GitBranch size={16} aria-hidden /> Open pipeline
          </Link>
        </div>
      </header>
      <section aria-labelledby="pipeline-health-heading" className="space-y-4">
        <h2 id="pipeline-health-heading" className="text-lg font-semibold text-content-primary">Pipeline health</h2>
        {summaryError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-danger-subtle-foreground">
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden />
            <span>{summaryError}</span>
            <button className="ml-auto px-2 py-1 font-medium underline" onClick={() => setAttempt(value => value + 1)}>Retry</button>
          </div>
        ) : (
          <PipelineSummaryCards links={SUMMARY_LINKS} summary={summary} loading={summaryLoading} />
        )}
      </section>
      <Shortcuts />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-5">
        <AppsIntegrationsCard />
        <SandboxesCard />
      </div>
      <RecentActivity />
    </div>
  )
}

export default HomePage
