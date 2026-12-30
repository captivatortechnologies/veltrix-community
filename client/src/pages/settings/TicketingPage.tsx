import React from 'react'
import { TicketingProvidersView } from '../../features/ticketing-providers'

/**
 * Settings › Ticketing.
 *
 * Per-tenant change/issue-management provider configuration (ServiceNow,
 * Zendesk, ...) used to link a configuration canvas to an external ticket.
 * Mirrors ConnectivityPage.tsx: configured once here, platform-wide.
 */
const TicketingPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-6xl space-y-5 [overflow-wrap:anywhere]">
      <header>
        <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">Ticketing</h1>
        <p className="mt-1 text-sm text-content-secondary">Link changes and incidents to your configuration workflow.</p>
      </header>
      <TicketingProvidersView />
    </div>
  )
}

export default TicketingPage
