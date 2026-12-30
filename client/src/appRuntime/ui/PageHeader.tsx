import React from 'react'

export interface AppPageHeaderProps {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
}

/**
 * The heading of an app page. The app shell owns the page's `<h1>` (the app's
 * name), so this renders an `<h2>`.
 */
export const PageHeader: React.FC<AppPageHeaderProps> = ({ title, description, actions }) => (
  <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div className="min-w-0">
      <h2 className="font-display text-xl font-semibold text-content-primary">{title}</h2>
      {description && <p className="mt-1 max-w-2xl text-sm text-content-secondary">{description}</p>}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>
)
