import React from 'react'
import { ConnectivityProvidersView } from '../../features/connectivity-providers'

/**
 * Settings › Connectivity (ZTNA).
 *
 * Zero-Trust Network Access / connectivity providers are cross-app: every app
 * that deploys configuration reaches its targets through the customer's
 * configured providers (Tailscale, WireGuard, SSH, Cloudflare Tunnel, ...).
 * They previously lived inside a per-app settings tab; this surfaces them once,
 * platform-wide, under Settings.
 */
const ConnectivityPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-6xl space-y-5 [overflow-wrap:anywhere]">
      <header>
        <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">Connectivity (ZTNA)</h1>
        <p className="mt-1 text-sm text-content-secondary">Choose how apps reach private servers and networks.</p>
      </header>
      <ConnectivityProvidersView />
    </div>
  )
}

export default ConnectivityPage
