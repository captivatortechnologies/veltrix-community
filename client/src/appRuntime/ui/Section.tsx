import React, { useId } from 'react'

export interface AppSectionProps {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  children?: React.ReactNode
}

/** A titled block of an app page: an `<h3>` under the page's `PageHeader`. */
export const Section: React.FC<AppSectionProps> = ({ title, description, actions, children }) => {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="mb-8 last:mb-0">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id={headingId} className="text-base font-semibold text-content-primary">
            {title}
          </h3>
          {description && <p className="mt-1 max-w-2xl text-sm text-content-secondary">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}
