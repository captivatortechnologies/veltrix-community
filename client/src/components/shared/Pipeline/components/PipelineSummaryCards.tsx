import React from 'react'
import { Link } from 'react-router-dom'
import {
  Clock,
  Rocket,
  XCircle,
  AlertTriangle,
} from 'lucide-react'
import type { PipelineSummary } from '../api/pipelineApi'

export type PipelineSummaryCardKey =
  | 'pendingApprovals'
  | 'activeDeployments'
  | 'failedDeployments'
  | 'unresolvedDrifts'

interface PipelineSummaryCardsProps {
  summary: PipelineSummary
  loading?: boolean
  active?: PipelineSummaryCardKey
  /** When given, a card becomes a link to the view that lists what it counts. */
  links?: Partial<Record<PipelineSummaryCardKey, string>>
}

const PipelineSummaryCards: React.FC<PipelineSummaryCardsProps> = ({
  summary,
  loading = false,
  active,
  links,
}) => {
  const cards: Array<{
    key: PipelineSummaryCardKey
    label: string
    value: number
    icon: typeof Clock
    color: string
    bgColor: string
  }> = [
    {
      key: 'pendingApprovals',
      label: 'Pending Approvals',
      value: summary.pendingApprovals,
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
      bgColor: 'bg-warning-subtle',
    },
    {
      key: 'activeDeployments',
      label: 'Active Deployments',
      value: summary.activeDeployments,
      icon: Rocket,
      color: 'text-sky-700 dark:text-sky-400',
      bgColor: 'bg-sky-100 dark:bg-sky-950',
    },
    {
      key: 'failedDeployments',
      label: 'Failed Deployments',
      value: summary.failedDeployments,
      icon: XCircle,
      color: 'text-danger',
      bgColor: 'bg-danger-subtle',
    },
    {
      key: 'unresolvedDrifts',
      label: 'Drift Alerts',
      value: summary.unresolvedDrifts,
      icon: AlertTriangle,
      color: summary.unresolvedDrifts > 0 ? 'text-danger' : 'text-success',
      bgColor: summary.unresolvedDrifts > 0
        ? 'bg-danger-subtle'
        : 'bg-success-subtle',
    },
  ]

  if (loading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4" aria-busy="true">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-surface-raised rounded-2xl border border-border shadow-sm p-3 sm:p-4 motion-safe:animate-pulse">
            <div className="h-4 bg-surface-sunken rounded w-2/3 mb-3" />
            <div className="h-8 bg-surface-sunken rounded w-1/3" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-4">
      {cards.map((card) => {
        const Icon = card.icon
        const href = links?.[card.key]
        const body = (
          <div className="flex items-start justify-between gap-1">
            <div>
              <p className="text-[13px] text-content-secondary">{card.key === 'failedDeployments' ? (
                  <><span className="sm:hidden">Failed runs</span><span className="hidden sm:inline">{card.label}</span> · All time</>
                ) : card.label}</p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  card.value > 0 ? card.color : 'text-content-primary'
                }`}
              >
                {card.value}
              </p>
            </div>
            <div className={`hidden xl:block p-2 rounded-lg ${card.bgColor}`}>
              <Icon className={`w-5 h-5 ${card.color}`} aria-hidden="true" />
            </div>
          </div>
        )
        const tileClasses =
          'block bg-surface-raised rounded-2xl shadow-sm border border-border p-3 sm:p-4'
        return href ? (
          <Link
            key={card.label}
            to={href}
            aria-current={card.key === active ? 'true' : undefined}
            className={`${tileClasses} aria-[current=true]:ring-2 aria-[current=true]:ring-primary transition-colors hover:border-border-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface`}
          >
            {body}
          </Link>
        ) : (
          <div key={card.label} className={tileClasses}>
            {body}
          </div>
        )
      })}
    </div>
  )
}

export default PipelineSummaryCards
