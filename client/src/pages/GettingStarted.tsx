import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApps } from '@/contexts/AppContext'
import { usePermissions } from '@/hooks/usePermissions'
import { environmentsApi } from './environments/environmentsApi'
import { useAppConfigurations } from './apps/useAppConfigurations'

const control = 'min-h-10 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium text-content-primary'
type Step = { title: string; description: string; done: boolean; to?: string; action?: string }

export default function GettingStarted() {
  const [params, setParams] = useSearchParams()
  const { enabledApps, loading, error, refreshApps } = useApps()
  const { hasPermission } = usePermissions()
  const app = enabledApps.find(a => a.appId === params.get('app')) ?? enabledApps[0]
  const base = app ? '/apps/' + encodeURIComponent(app.appId) : '/apps'
  const types = app?.configurationTypes ?? []
  const [typeId, setTypeId] = useState('')
  const selectedType = types.find(type => type.id === typeId) ?? types[0]
  const canRead = hasPermission('configuration-canvas', 'read')
  const canCreate = canRead && hasPermission('configuration-canvas', 'write')
  const { rows, failed, retry } = useAppConfigurations(canRead && types.length ? app?.appId : undefined)
  const [envCount, setEnvCount] = useState<number>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setEnvCount(undefined)
    environmentsApi.list().then(items => {
      if (active) setEnvCount(items.length)
    }).catch(() => { if (active) setEnvCount(-1) })
    return () => { active = false }
  }, [attempt])

  const steps: Step[] = [{
    title: 'Enable an app',
    description: app ? app.name + ' is enabled.' : 'Choose an integration from the Marketplace or enable an installed app.',
    done: !!app, to: app ? base + '?dashboard=1' : '/marketplace', action: app ? 'App dashboard' : 'Marketplace',
  }]
  if (!app || types.length) {
    steps.push({
      title: 'Set up an environment',
      description: envCount === -1 ? 'Environment status unavailable.' : envCount === undefined ? 'Checking environments…' :
        envCount ? envCount + (envCount === 1 ? ' environment is available.' : ' environments are available.') : 'Add a deployment target such as staging.',
      done: !!envCount && envCount > 0, to: '/environments', action: 'Environments',
    })
    const created = !!rows?.length
    const deployed = rows?.some(row => row.status === 'DEPLOYED') ?? false
    steps.push({
      title: 'Save a configuration',
      description: !canRead ? 'Ask an administrator for configuration access.' : created ? 'Your app has saved configurations.' :
        !canCreate ? 'Ask an editor to create the first configuration.' : 'Choose a type and save your changes in the canvas.',
      done: created, to: !app || !canRead ? undefined : created ? base + '?dashboard=1' : canCreate ?
        base + '/config/' + encodeURIComponent(selectedType.id) + '?new=1' : undefined,
      action: created ? 'View configurations' : 'Open canvas',
    }, {
      title: 'Deploy through the pipeline',
      description: deployed ? 'A configuration is deployed.' : 'Review changes, check approvals and track deployment.',
      done: deployed, to: app && canRead ? base + '/pipeline' : undefined, action: 'Open pipeline',
    })
  }
  const completed = steps.filter(step => step.done).length
  const current = steps.findIndex(step => !step.done)
  const pending = loading || (steps.length > 1 && (envCount === undefined || (app && canRead && !rows && !failed)))
  const incomplete = error || failed || (steps.length > 1 && envCount === -1)

  return (
    <div className="mx-auto max-w-4xl space-y-5 [overflow-wrap:anywhere]">
      <Link to="/" className="inline-flex min-h-10 items-center gap-2 text-sm text-content-secondary hover:underline"><ArrowLeft size={16} aria-hidden />Back to dashboard</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-3xl font-bold">Get started</h1>
          <p className="mt-2 text-sm text-content-secondary">{app && !types.length ? 'This app has no configuration types. Open its dashboard to explore.' : 'Track setup from your first integration to a live deployment.'}</p>
        </div>
        {!!enabledApps.length && <label className="flex max-w-full flex-col gap-1 text-sm font-medium">App
          <select className={control + ' max-w-full'} value={app.appId}
            onChange={event => { setTypeId(''); setParams({ setup: '1', app: event.target.value }) }}>
            {enabledApps.map(a => <option key={a.appId} value={a.appId}>{a.name}</option>)}
          </select>
        </label>}
      </div>
      {app && types.length > 0 && !canRead && <p role="status" className="text-sm">Configuration access is required to check the last two steps.</p>}
      {incomplete ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4 text-sm">
          Could not verify setup progress.
          <button type="button" className={control} onClick={() => {
            if (error) void refreshApps()
            if (envCount === -1) setAttempt(n => n + 1)
            if (failed) retry()
          }}>Retry</button>
        </div>
      ) : pending ? <p role="status">Checking setup…</p> : app && types.length && !canRead ? null : (
        <div className="rounded-xl border border-border bg-surface-raised p-5 shadow-sm">
          <p role="status" className="mb-3 font-semibold">{completed} of {steps.length} steps complete</p>
          <div className="h-2 overflow-hidden rounded-full bg-surface-hover"><div className="h-full bg-primary" style={{ width: completed / steps.length * 100 + '%' }} /></div>
        </div>
      )}
      {!pending && !incomplete && <ol className="space-y-3">
        {steps.map(({ title, description, done, to, action }, i) => {
          const next = current === i
          return (
            <li key={title} className={`flex items-start gap-3 rounded-xl border bg-surface-raised p-4 sm:gap-4 sm:p-5 ${next ? 'border-primary' : 'border-border'}`}>
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${done ? 'bg-success-subtle text-success-subtle-foreground' : next ? 'bg-primary text-primary-foreground' : 'bg-surface text-content-secondary'}`}>
                {done ? <><Check size={18} aria-hidden /><span className="sr-only">Complete</span></> : i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <h2 className="font-semibold">{title}</h2>
                  <p className="mt-1 text-sm text-content-secondary">{description}</p>
                </div>
                {i === 2 && !done && canCreate && types.length > 1 &&
                  <select aria-label="Configuration type" className={control + ' max-w-full'} value={selectedType.id} onChange={event => setTypeId(event.target.value)}>
                    {types.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}
                  </select>}
                {to && <Link aria-label={action} className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium ${next ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'border border-border hover:bg-surface-hover'}`} to={to}><span className={done ? 'hidden sm:inline' : undefined}>{action}</span><ArrowRight size={14} aria-hidden /></Link>}
              </div>
            </li>
          )
        })}
      </ol>}
    </div>
  )
}
