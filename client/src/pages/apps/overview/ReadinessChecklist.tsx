import React from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Circle } from 'lucide-react'
import type { ReadinessStep } from './readiness'

/**
 * The ordered steps from "app enabled" to "first deployment". Finished steps
 * are ticked; the first unfinished one is the current step and carries the link.
 */
export const ReadinessChecklist: React.FC<{ steps: ReadinessStep[] }> = ({ steps }) => {
  const currentId = steps.find((step) => !step.done)?.id
  const doneCount = steps.filter((step) => step.done).length
  return (
    <section aria-labelledby="app-readiness-heading" className="rounded-lg border border-border bg-surface-raised p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="app-readiness-heading" className="text-base font-semibold text-content-primary">
          Get set up
        </h2>
        <p className="text-sm text-content-tertiary">
          {doneCount} of {steps.length} done
        </p>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-hover">
        <div className="h-full bg-primary" style={{ width: doneCount / steps.length * 100 + '%' }} />
      </div>
      <ol className="mt-4 space-y-3">
        {steps.map((step) => {
          const current = step.id === currentId
          return (
            <li key={step.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap" aria-current={current ? 'step' : undefined}>
              {step.done ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-success" aria-hidden="true" />
              ) : (
                <Circle
                  className={`mt-0.5 h-5 w-5 flex-shrink-0 ${current ? 'text-primary' : 'text-content-tertiary'}`}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 flex-1 basis-44">
                <p className={`text-sm font-medium ${step.done ? 'text-content-secondary' : 'text-content-primary'}`}>
                  {step.title}
                  <span className="sr-only">{step.done ? ' (done)' : current ? ' (next)' : ' (to do)'}</span>
                </p>
                {!step.done && <p className="mt-0.5 text-sm text-content-tertiary">{step.description}</p>}
              </div>
              {current && step.href && (
                <Link
                  to={step.href}
                  className="ml-8 inline-flex min-h-10 items-center rounded-md bg-primary px-3 py-1.5 sm:ml-0 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  {step.actionLabel}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
