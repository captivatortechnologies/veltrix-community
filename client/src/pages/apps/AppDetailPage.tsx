import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { AppDashboard } from './AppDashboard'
import AppSettingsDialog from './AppSettingsDialog'
import { usePermissions } from '@/hooks/usePermissions'
import { ChevronRight, Package, Settings } from 'lucide-react'
import { Card, CardBody, CardHeader } from '../../components/shared/Card'
import { EmptyState } from '../../components/shared/EmptyState'
import { Skeleton } from '../../components/shared/Skeleton'
import { Badge } from '../../components/shared/Badge'
import { appService } from '../../services/appService'
import { useApps } from '../../contexts/AppContext'
import type { AppDetail } from '../../../../shared/types/app'
import { AppShell, buildAppNavItems } from './AppShell'

/**
 * Home surface for any installed app: `/apps/:appId` — the "Open app" landing.
 *
 * Rendered inside the shared {@link AppShell}, so it carries the SAME branded
 * navbar as the app's own pages and the config authoring pages: [logo] [name]
 * [tabs], where the tabs link to the app's client pages and to each
 * configuration type. This page is the app's manifest-driven home — status,
 * description, clickable configuration types (each a one-click entry into the
 * Configuration Canvas), and declared settings — with the navbar making the
 * rest of the app reachable.
 *
 * Everything is driven by the app's manifest (`GET /api/apps/:appId`), scoped
 * to the signed-in organization. Apps with a bespoke platform experience (e.g.
 * splunk-enterprise) are matched by their own, more specific route first.
 */
export default function AppDetailPage() {
  const { appId = '' } = useParams<{ appId: string }>()
  const [params] = useSearchParams()
  const manage = params.get('manage') === '1'
  const dashboard = !manage && params.get('dashboard') === '1'
  const { hasPermission } = usePermissions()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { enabledApps, loading: appsLoading, error: appsError, refreshApps } = useApps()
  const [app, setApp] = useState<AppDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // The enabled-apps context drives the branded shell/navbar; the richer
  // AppDetail (settings, license, componentTypes) comes from its own fetch.
  const enabledApp = enabledApps.find((candidate) => candidate.appId === appId)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setSettingsOpen(false)
    appService.getAppDetail(appId).then(data => {
      if (active) setApp(data)
    }).catch(err => {
      if (!active) return
      setError(err instanceof Error ? err.message : 'Failed to load app')
      setApp(null)
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [appId, attempt])

  // Consolidate the app's "Home" (this generic platform view) with its own
  // Overview page: when the enabled app declares its own first page, the bare
  // /apps/:appId route redirects to it so there is a SINGLE landing surface
  // instead of two near-identical overviews. Apps that declare no pages of
  // their own fall through and render this detail view as their home.
  if (enabledApp && !manage && !dashboard) {
    const landing = buildAppNavItems(enabledApp).find(
      (item) => item.group === 'page' && item.path !== '/pipeline',
    )
    if (landing) {
      return <Navigate to={`/apps/${appId}${landing.path}`} replace />
    }
  }

  const body = (() => {
    if (loading || (!enabledApp && appsLoading)) {
      return (
        <div className="space-y-4 p-4 sm:p-6" aria-busy="true">
          <Skeleton className="h-10 w-full max-w-72" />
          <Skeleton className="h-40 w-full" />
        </div>
      )
    }

    if (appsError && !enabledApp) {
      return (
        <div role="alert" className="flex flex-wrap items-center gap-4 p-4">
          <span>Could not check whether this app is enabled.</span>
          <button type="button" className="min-h-10 underline" onClick={() => void refreshApps()}>Retry</button>
        </div>
      )
    }

    if (error || !app || app.appId !== appId) {
      return (
        <div className="p-4 sm:p-6">
          <EmptyState
            icon={<Package className="h-10 w-10" aria-hidden="true" />}
            title="App not available"
            description={
              error ??
              `No app "${appId}" is installed for your organization. Install it from the marketplace to continue.`
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-4">
                <button type="button" className="rounded-lg border border-border px-4 py-2" onClick={() => setAttempt(n => n + 1)}>Retry</button>
                <Link to="/marketplace" className="font-medium underline">Browse apps</Link>
              </div>
            }
          />
        </div>
      )
    }

    if (enabledApp && dashboard) {
      return <AppDashboard key={appId} app={app} canRead={hasPermission('configuration-canvas', 'read')} />
    }

    return (
      <div className={`mx-auto max-w-6xl space-y-5 [overflow-wrap:anywhere] ${manage ? '' : 'p-4 sm:p-6'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-content-primary">{app.name}</h1>
              <Badge variant={enabledApp ? 'success' : 'default'}>{enabledApp ? 'Enabled' : 'Not enabled'}</Badge>
            </div>
            <p className="mt-1 text-sm text-content-secondary">{app.vendor} · v{app.version} · {app.category}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm font-medium">
            {enabledApp && <Link className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface-raised px-3 hover:bg-surface-hover" to={`/apps/${appId}?dashboard=1`}>Dashboard</Link>}
            <Link className="inline-flex min-h-10 items-center rounded-lg border border-border bg-surface-raised px-3 hover:bg-surface-hover" to="/apps">Installed apps</Link>
            {enabledApp && app.settings.length > 0 && hasPermission('apps', 'write') && (
              <button className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-primary-foreground hover:bg-primary-hover"
                type="button" onClick={() => setSettingsOpen(true)}>
                <Settings size={16} aria-hidden /> Edit settings
              </button>
            )}
          </div>
        </div>
        {app.description && <p className="max-w-3xl text-content-secondary">{app.description}</p>}
        {!enabledApp && (
          <div role="status" className="rounded-xl border border-border bg-surface-raised p-4 text-sm">
            Enable this app in the marketplace to configure it.{' '}
            <Link to={'/marketplace?q=' + encodeURIComponent(app.name)} className="font-semibold underline">Open the marketplace</Link>
          </div>
        )}
        {settingsOpen && enabledApp && hasPermission('apps', 'write') && (
          <AppSettingsDialog open appId={appId} appName={app.name}
            onClose={() => setSettingsOpen(false)} onSaved={() => setSettingsOpen(false)} />
        )}

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-content-primary">Configuration types</h2>
          </CardHeader>
          <CardBody>
            {app.configurationTypes.length === 0 ? (
              <p className="text-sm text-content-tertiary">This app declares no configuration types.</p>
            ) : (
              <ul className="divide-y divide-border">
                {app.configurationTypes.map((ct) => (
                  <li key={ct.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 basis-52">
                      <p className="font-medium text-content-primary">{ct.name}</p>
                      <p className="mt-1 text-sm text-content-secondary">{ct.description || ct.id}</p>
                      {ct.componentTypes.length > 0 && <p className="mt-1 text-xs text-content-secondary">Targets · {ct.componentTypes.join(', ')}</p>}
                    </div>
                    {enabledApp && <Link to={`/apps/${appId}/config/${ct.id}`} aria-label={`Configure ${ct.name}`}
                      className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-hover">
                      Configure <ChevronRight className="h-4 w-4" aria-hidden />
                    </Link>}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {app.settings.length > 0 ? (
          <Card>
            <CardHeader>
              <h2 className="text-base font-semibold text-content-primary">Settings</h2>
            </CardHeader>
            <CardBody>
              <p className="mb-3 text-sm text-content-secondary">
                These settings apply to your organization.
              </p>
              <ul className="divide-y divide-border">
                {app.settings.map((setting) => (
                  <li key={setting.key} className="flex flex-wrap items-baseline gap-x-3 py-2">
                    <span className="font-medium text-content-primary">{setting.label}</span>
                    <code className="text-xs text-content-tertiary">{setting.key}</code>
                    {setting.required ? <Badge variant="warning">required</Badge> : null}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ) : null}
      </div>
    )
  })()

  // Enabled apps render inside the branded shell (navbar + tabs to pages and
  // configuration types). If the app isn't enabled for this org, there is no
  // shell context to build a navbar from — show the body (its own error/detail)
  // on its own.
  if (!enabledApp || manage || dashboard) {
    return <div className="min-h-full">{body}</div>
  }

  return (
    <AppShell app={enabledApp} navItems={buildAppNavItems(enabledApp)} activePath={null}>
      {body}
    </AppShell>
  )
}
