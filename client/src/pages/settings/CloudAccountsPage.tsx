import React from 'react'
import { CloudAccountsView } from '../../features/cloud-accounts'
import { tenantCloudAccountApi } from '../../services/cloudAccountApi'

/**
 * Settings › Cloud Accounts (BYOC).
 *
 * Bring-your-own-cloud credentials are cross-app: any app that provisions or
 * manages cloud infrastructure reaches your cloud accounts through the
 * connections configured here (AWS, Azure, GCP, Hetzner). This mirrors the
 * Connectivity (ZTNA) settings page pattern — configure once, every
 * installed app that provisions cloud resources can use it.
 */
const CloudAccountsPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-6xl space-y-5 [overflow-wrap:anywhere]">
      <header>
        <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">Cloud Accounts</h1>
        <p className="mt-1 text-sm text-content-secondary">Connect the accounts your apps use to provision infrastructure.</p>
      </header>
      <CloudAccountsView api={tenantCloudAccountApi} />
    </div>
  )
}

export default CloudAccountsPage
