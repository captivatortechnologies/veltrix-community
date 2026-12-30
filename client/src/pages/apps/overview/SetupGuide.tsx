import React from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { useApps } from '../../../contexts/AppContext'
import { useAppContext } from '../../../appRuntime/installHostRuntime'
import type { ReadinessStepId } from './readiness'
import { OverviewWarning } from './OverviewWarning'
import { useAppOverviewData } from './useAppOverviewData'

export interface SetupGuideStep {
  title: string
  content: React.ReactNode
  /** Where this step is carried out: an app page (`page`, e.g. "/connections") or a platform route (`href`). */
  action?: { label: string; page?: string; href?: string }
  /** Ticks the step once the tenant has done it. */
  completes?: ReadinessStepId
}

export interface SetupGuideProps {
  steps: SetupGuideStep[]
  /** Shown above the steps. */
  intro?: React.ReactNode
  /** Reference material shown after the steps (e.g. troubleshooting). */
  children?: React.ReactNode
}

const ACTION_CLASS =
  'inline-flex min-h-10 items-center rounded-md border border-border bg-surface-raised px-3 py-1.5 text-sm font-medium text-content-primary hover:bg-surface-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary'

/**
 * The shared Setup Guide for an installed app. All steps are visible at once
 * and numbered; a step can link to the page where it is carried out and shows
 * as done once the tenant has completed it. "What this app manages" comes from
 * the manifest, so it cannot drift from the app's real configuration types.
 */
const SetupGuide: React.FC<SetupGuideProps> = ({ steps, intro, children }) => {
  const { appId } = useAppContext()
  const { enabledApps } = useApps()
  const app = enabledApps.find((candidate) => candidate.appId === appId)
  const data = useAppOverviewData(app)
  const done = new Set(data.isLoading || data.unavailable.length ? [] : data.steps.filter((step) => step.done).map((step) => step.id))

  const targets = React.useRef<Array<HTMLHeadingElement | null>>([])
  const [onlyRemaining, setOnlyRemaining] = React.useState(false)
  const completed = steps.filter(step => step.completes && done.has(step.completes)).length
  const tracked = steps.filter(step => step.completes).length

  return (
    <div className="max-w-4xl space-y-5 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{app?.name} setup guide</h2>
        {!data.isLoading && !data.unavailable.length && tracked > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span role="status">{completed} of {tracked} milestones complete</span>
            {completed > 0 && <button type="button" aria-pressed={onlyRemaining}
              className="min-h-10 rounded-lg border border-border bg-surface-raised px-3 font-medium hover:bg-surface-hover"
              onClick={() => setOnlyRemaining(value => !value)}>{onlyRemaining ? 'Show all steps' : 'Hide completed'}</button>}
          </div>
        )}
      </header>
      {!data.isLoading && data.unavailable.length > 0 && <OverviewWarning unavailable={data.unavailable} retry={data.retry} />}
      {!data.isLoading && !data.unavailable.length && tracked > 0 && (
        <div className="flex gap-1.5" aria-hidden="true">
          {steps.filter(step => step.completes).map(step => (
            <div key={step.title} className={`h-1.5 flex-1 rounded-full ${step.completes && done.has(step.completes) ? 'bg-success' : 'bg-border'}`} />
          ))}
        </div>
      )}
      {steps.length > 2 && (
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium">
          Jump to step
          <select value="" className="min-h-11 min-w-0 max-w-full flex-1 rounded-lg border border-border bg-surface-raised px-3 text-content-primary"
            onChange={event => {
              const heading = targets.current[Number(event.target.value)]
              heading?.focus({ preventScroll: true })
              heading?.scrollIntoView({ block: 'start' })
            }}>
            <option value="" disabled>Choose a step</option>
            {steps.map((step, index) => {
              const complete = step.completes && done.has(step.completes)
              if (complete && onlyRemaining) return null
              return <option key={step.title} value={index}>{index + 1}. {step.title}{complete ? ' (complete)' : ''}</option>
            })}
          </select>
        </label>
      )}
      {intro && <div className="space-y-3 text-sm leading-relaxed text-content-secondary">{intro}</div>}

      <ol className="space-y-4" aria-label="Setup steps">
        {steps.map((step, index) => {
          const isDone = !!step.completes && done.has(step.completes)
          if (isDone && onlyRemaining) return null
          const to = step.action?.page ? `/apps/${appId}${step.action.page}` : step.action?.href
          const external = !!to && /^https?:\/\//.test(to)
          return (
            <li key={step.title} className="rounded-xl border border-border bg-surface-raised p-3 shadow-sm sm:p-5 [&_pre]:max-w-full [&_pre]:overflow-auto [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
              <div className="flex items-start gap-3">
                <span
                  className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary-subtle text-sm font-semibold text-primary-subtle-foreground"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-3">
                  <h3 ref={node => { targets.current[index] = node }} tabIndex={-1} className="scroll-mt-28 flex flex-wrap items-center gap-2 text-base font-semibold text-content-primary">
                    <span className="sr-only">Step {index + 1}: </span>
                    {step.title}
                    {isDone && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Done
                      </span>
                    )}
                  </h3>
                  <div className="space-y-3 text-sm leading-relaxed text-content-secondary">{step.content}</div>
                  {to && step.action && (
                    external ? (
                      <a href={to} target="_blank" rel="noreferrer" className={ACTION_CLASS}>
                        {step.action.label}
                      </a>
                    ) : (
                      <Link to={to} className={ACTION_CLASS}>
                        {step.action.label}
                      </Link>
                    )
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>

      {app && app.configurationTypes.length > 0 && (
        <section aria-labelledby="setup-manages-heading">
          <h2 id="setup-manages-heading" className="text-base font-semibold text-content-primary">What this app manages</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {app.configurationTypes.map(type => (
              <li key={type.id} className="min-w-0">
                <Link to={`/apps/${appId}/config/${type.id}`}
                  className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface-raised px-3 py-1 text-sm text-content-primary hover:bg-surface-hover">
                  {type.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {children && (
        <div className="space-y-6 text-sm leading-relaxed text-content-secondary [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-content-primary [&_section]:space-y-3">
          {children}
        </div>
      )}
    </div>
  )
}

export default SetupGuide
