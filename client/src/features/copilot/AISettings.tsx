import { useEffect, useState } from 'react'
import { Check, Cpu, ExternalLink, KeyRound, Layers, ShieldCheck, Sparkles } from 'lucide-react'
import api from '@/lib/apiClient'

const names = {
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  claude: 'Anthropic Claude',
  bedrock: 'AWS Bedrock',
  huggingface: 'Hugging Face',
}
type Vendor = keyof typeof names
const vendors = Object.keys(names) as Vendor[]
const credentialLinks: Record<Vendor, [string, string]> = {
  openai: ['Create an OpenAI API key', 'https://platform.openai.com/api-keys'],
  gemini: ['Create a Gemini key in Google AI Studio', 'https://aistudio.google.com/apikey'],
  claude: ['Create a Claude API key', 'https://platform.claude.com/keys/api-keys'],
  bedrock: [
    'How to generate an AWS Bedrock API key',
    'https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html',
  ],
  huggingface: ['Create a Hugging Face access token', 'https://huggingface.co/settings/tokens'],
}
type Provider = {
  enabled: boolean
  models: string[]
  configured: boolean
  region: string
  key?: string | null
}
type Policy = { limit: number; providers: Record<Vendor, Provider> }
type Org = Omit<Provider, 'models'> & {
  funding: 'own' | 'included'
  includedVendor?: Vendor
  includedModel?: string
  allApps: boolean
  apps: string[]
  vendor: Vendor
  model: string
}
interface Settings {
  org: Org
  apps: { appId: string; name: string }[]
  community: boolean
  policy: Policy | null
  used: number
}
const box = 'rounded-xl border border-border bg-surface-raised p-5 space-y-4'
const input =
  'mt-1.5 block w-full rounded-lg border border-border bg-surface px-3 py-2.5 font-normal text-content-primary focus:ring-2 focus:ring-focus'
const muted = 'text-sm font-normal leading-5 text-content-secondary'
const problem = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error ||
  'Could not access AI settings. Check administrator permissions.'
function Switch({
  value,
  label,
  change,
}: {
  value: boolean
  label: string
  change: (b: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={value}
      onClick={() => change(!value)}
      className={
        'relative h-6 w-11 shrink-0 rounded-full transition-colors ' +
        (value ? 'bg-primary' : 'bg-[#667085]')
      }
    >
      <span
        className={
          'absolute top-1 h-4 w-4 rounded-full bg-white transition-all ' + (value ? 'left-6' : 'left-1')
        }
      />
    </button>
  )
}
function Credential({
  vendor,
  data,
  change,
}: {
  vendor: Vendor
  data: Omit<Provider, 'models'>
  change: (v: Partial<Provider>) => void
}) {
  const [linkLabel, href] = credentialLinks[vendor]
  return (
    <div className="flex flex-wrap items-end gap-3">
      {vendor === 'bedrock' && (
        <label>
          Region
          <input
            className={input}
            required
            value={data.region}
            onChange={(e) => change({ region: e.target.value })}
          />
        </label>
      )}
      <label className="min-w-0 flex-1">
        {names[vendor]} {vendor === 'huggingface' ? 'access token' : 'API key'}
        <input
          type="password"
          minLength={8}
          autoComplete="new-password"
          className={input}
          value={data.key || ''}
          placeholder={
            data.key === null
              ? 'Removed on save'
              : data.configured
                ? 'Key saved · enter to replace'
                : 'Paste a key'
          }
          onChange={(e) => change({ key: e.target.value || undefined })}
        />
      </label>
      {data.configured && (
        <button
          type="button"
          className="p-2 underline"
          onClick={() => change({ key: data.key === null ? undefined : null })}
        >
          {data.key === null ? 'Undo' : 'Remove'}
        </button>
      )}
      <div className="basis-full">
        <a
          className="inline-flex items-center gap-1 text-sm text-content-secondary underline underline-offset-2 hover:text-content-primary"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {linkLabel}
          <ExternalLink size={14} aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
    </div>
  )
}

export default function AISettings({ platform = false }: { platform?: boolean }) {
  const path = platform ? '/platform-admin/ai' : '/pipeline/copilot/settings'
  const [policy, setPolicy] = useState<Policy>()
  const [settings, setSettings] = useState<Settings>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [restricted, setRestricted] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const org = settings?.org
  function load() {
    return api.get(path).then(({ data }) => (platform ? setPolicy(data) : setSettings(data)))
  }
  useEffect(() => {
    load().catch((e) => {
      if (e.response?.status === 403) setRestricted(true)
      else setError(problem(e))
    })
  }, [path])
  const update = (patch: Partial<Org>) => {
    if (settings) setSettings({ ...settings, org: { ...settings.org, ...patch } })
    setNotice('')
  }
  const updateProvider = (v: Vendor, patch: Partial<Provider>) => {
    if (policy)
      setPolicy({
        ...policy,
        providers: { ...policy.providers, [v]: { ...policy.providers[v], ...patch } },
      })
    setNotice('')
  }
  async function save() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const payload =
        platform && policy
          ? {
              limit: policy.limit,
              providers: Object.fromEntries(
                vendors.map((v) => {
                  const p = policy.providers[v]
                  return [
                    v,
                    {
                      enabled: p.enabled,
                      region: p.region,
                      key: p.key,
                      models: [...new Set(p.models.map((m) => m.trim()).filter(Boolean))],
                    },
                  ]
                }),
              ),
            }
          : { ...org, configured: undefined }
      await api.put(path, payload)
      await load()
      setNotice('Settings saved')
    } catch (e) {
      setError(problem(e))
    } finally {
      setBusy(false)
    }
  }
  const allowed = vendors.filter((v) => !settings?.policy || settings.policy.providers[v].enabled)
  const limit = settings?.policy?.limit ?? 0
  const includedVendors = allowed.filter((v) => limit > 0 && settings?.policy?.providers[v].configured)
  const funded = includedVendors.length > 0
  const included = org?.funding === 'included'
  const available = included ? includedVendors : allowed
  const selectedVendor = included ? (org.includedVendor ?? org.vendor) : org?.vendor
  const selectedModel = included ? (org.includedModel ?? org.model) : org?.model
  const chosen = selectedVendor && settings?.policy?.providers[selectedVendor]
  function chooseDefault(funding: 'own' | 'included') {
    if (!org || funding === org.funding) return
    if (funding === 'own') return update({ funding })
    const previous = org.includedVendor ?? org.vendor
    const includedVendor = includedVendors.includes(previous) ? previous : includedVendors[0]
    if (!includedVendor) return
    const models = settings?.policy?.providers[includedVendor].models ?? []
    const previousModel = org.includedModel ?? org.model
    update({
      funding,
      includedVendor,
      includedModel: models.includes(previousModel) ? previousModel : models[0],
    })
  }
  if (restricted)
    return (
      <section className={box}>
        <h1 className="text-xl font-semibold">{platform ? 'AI providers' : 'AI Copilot'}</h1>
        <p className={muted}>
          {platform
            ? 'Platform administrator access is required to manage providers.'
            : 'An organization administrator manages model access and provider keys. Open Copilot from a configuration review to see the change overview.'}
        </p>
      </section>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      className="mx-auto max-w-5xl space-y-6 py-4 text-sm font-medium text-content-primary"
    >
      <header className="flex flex-wrap items-center gap-4">
        <div className="rounded-2xl bg-primary p-3 text-primary-foreground">
          <Sparkles size={24} />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold">{platform ? 'AI providers' : 'AI Copilot'}</h1>
          <p className={muted}>
            {platform
              ? 'Choose which vendors and models organizations can use.'
              : 'Review configuration changes and ask about their impact.'}
          </p>
        </div>
        {org && (
          <div className="flex items-center gap-3">
            {org.enabled ? 'Enabled' : 'Off'}
            <Switch
              value={org.enabled}
              label="Enable Copilot"
              change={(enabled) => update({ enabled })}
            />
          </div>
        )}
      </header>
      {!settings && !policy && !error && <p>Loading settings…</p>}
      {policy && (
        <>
          <section className={box}>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Layers size={18} /> Included usage
            </h2>
            <div className="flex flex-wrap items-center gap-5">
              <label>
                Monthly tokens per organization
                <input
                  type="number"
                  min="0"
                  max="1000000000"
                  required
                  className={input}
                  value={policy.limit}
                  onChange={(e) => {
                    setPolicy({ ...policy, limit: Number(e.target.value) })
                    setNotice('')
                  }}
                />
              </label>
              <p className={muted + ' max-w-md'}>
                Set zero for organization keys only. Included requests require a platform key and share
                one allowance across models. Usage resets monthly in UTC.
              </p>
            </div>
          </section>
          <div className="grid gap-4 md:grid-cols-2">
            {vendors.map((v) => {
              const p = policy.providers[v]
              return (
                <section key={v} className={box}>
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <Cpu size={18} />
                      {names[v]}
                    </h2>
                    <Switch
                      value={p.enabled}
                      label={'Allow ' + names[v]}
                      change={(enabled) => updateProvider(v, { enabled })}
                    />
                  </div>
                  <label className="block">
                    Allowed model IDs <span className={muted}>(comma separated)</span>
                    <textarea
                      required={p.enabled}
                      className={input}
                      rows={2}
                      value={p.models.join(',')}
                      onChange={(e) => updateProvider(v, { models: e.target.value.split(',') })}
                    />
                  </label>
                  <Credential vendor={v} data={p} change={(patch) => updateProvider(v, patch)} />
                </section>
              )
            })}
          </div>
        </>
      )}
      {org && settings && (
        <div className="grid items-start gap-5 lg:grid-cols-[1.1fr_1fr]">
          <section className={box}>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <KeyRound size={18} /> Model connection
            </h2>
            <p className={muted}>
              {settings.community
                ? 'Community uses your own provider key.'
                : settings.policy
                  ? 'Your platform administrator controls the available models.'
                  : 'Choose a provider and connect an organization key.'}
            </p>
            {!settings.community && (
              <fieldset className="space-y-2">
                <legend className="mb-2 font-semibold">Default AI provider</legend>
                {(['included', 'own'] as const).map((source) => {
                  const platformKey = source === 'included'
                  const disabled = platformKey && !funded
                  return (
                    <label
                      key={source}
                      className={
                        'flex items-start gap-3 rounded-xl border p-3 ' +
                        (source === org.funding ? 'border-primary bg-surface' : 'border-border') +
                        (disabled ? ' cursor-not-allowed' : ' cursor-pointer hover:bg-surface-hover')
                      }
                    >
                      <input
                        type="radio"
                        name="funding"
                        value={source}
                        className="mt-1 accent-primary"
                        checked={source === org.funding}
                        disabled={disabled}
                        onChange={() => chooseDefault(source)}
                      />
                      <span>
                        {platformKey ? 'Built-in (platform)' : 'My provider'}
                        <span className={'mt-1 block ' + muted}>
                          {platformKey
                            ? funded
                              ? 'Use your monthly allowance.'
                              : 'Platform allowance unavailable'
                            : 'Use your organization’s API key and provider billing.'}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}
            {!settings.community && !funded && (
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className={muted}>
                  {allowed.length
                    ? 'Select My provider to connect your own key. Veltrix never switches billing automatically.'
                    : 'Your platform administrator must allow a provider before an organization key can be used.'}
                </p>
              </div>
            )}
            {funded && (
              <div className="rounded-lg border border-border p-3">
                <div className="flex justify-between gap-3">
                  <span>Included tokens</span>
                  <span>
                    {settings.used.toLocaleString()} / {limit.toLocaleString()}
                  </span>
                </div>
                {limit > 0 && (
                  <progress
                    className="mt-2 h-1.5 w-full accent-primary"
                    value={settings.used}
                    max={limit}
                  />
                )}
                <p className={muted}>{limit ? 'Resets monthly in UTC' : 'Organization keys only'}</p>
              </div>
            )}
            {available.length ? (
              <>
                <label className="block">
                  Provider
                  <select
                    className={input}
                    value={selectedVendor}
                    onChange={(e) => {
                      const vendor = e.target.value as Vendor
                      if (included) {
                        update({
                          includedVendor: vendor,
                          includedModel: settings.policy?.providers[vendor].models[0] ?? '',
                        })
                        return
                      }
                      update({
                        vendor,
                        model:
                          settings.policy?.providers[vendor].models[0] ??
                          (vendor === 'gemini' ? 'gemini-helium' : ''),
                        key: undefined,
                        configured: false,
                        funding: 'own',
                      })
                    }}
                  >
                    {(!selectedVendor || !available.includes(selectedVendor)) && (
                      <option value={selectedVendor} disabled>
                        Select a provider
                      </option>
                    )}
                    {available.map((v) => (
                      <option value={v} key={v}>
                        {names[v]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  Model ID
                  {!settings.policy ? (
                    <input
                      className={input}
                      required={org.enabled}
                      value={selectedModel ?? ''}
                      placeholder="Enter your provider’s model ID"
                      onChange={(e) =>
                        update(included ? { includedModel: e.target.value } : { model: e.target.value })
                      }
                    />
                  ) : (
                    <select
                      className={input}
                      required={org.enabled}
                      value={selectedModel ?? ''}
                      onChange={(e) =>
                        update(included ? { includedModel: e.target.value } : { model: e.target.value })
                      }
                    >
                      <option value="">Select a model</option>
                      {chosen?.enabled && chosen.models.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  )}
                </label>
                {org.funding === 'own' && <Credential data={org} vendor={org.vendor} change={update} />}
              </>
            ) : (
              <p className="rounded-lg border border-border p-3">
                {included
                  ? 'Select My provider to use an organization key or disable Copilot until platform access is restored.'
                  : 'No providers enabled. An administrator can enable models in Platform Admin → AI.'}
              </p>
            )}
          </section>
          <section className={box}>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Layers size={18} /> App access
            </h2>
            <div className="flex items-center justify-between gap-3">
              <div>
                All current and future apps<p className={muted}>Turn off to select individual apps.</p>
              </div>
              <Switch
                label="All current and future apps"
                value={org.allApps}
                change={(allApps) => update({ allApps })}
              />
            </div>
            {!org.allApps && (
              <>
                <input
                  type="search"
                  className={input}
                  aria-label="Filter apps"
                  placeholder="Find an installed app…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <div className="max-h-72 divide-y divide-border overflow-auto">
                  {settings.apps
                    .filter((a) => (a.name + a.appId).toLowerCase().includes(filter.toLowerCase()))
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((a) => (
                      <label key={a.appId} className="flex cursor-pointer items-center gap-3 py-2.5">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          checked={org.apps.includes(a.appId)}
                          onChange={(e) =>
                            update({
                              apps: e.target.checked
                                ? [...org.apps, a.appId]
                                : org.apps.filter((id) => id !== a.appId),
                            })
                          }
                        />
                        {a.name}
                      </label>
                    ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}
      <p className={muted + ' flex items-start gap-2'}>
        <ShieldCheck size={18} className="shrink-0" />
        Keys are encrypted. Copilot sends questions and filtered change context only on request. It
        cannot approve or deploy.
      </p>
      {error && (
        <p role="alert" className="rounded-lg border border-border p-3">
          {error}
        </p>
      )}
      {(settings || policy) && (
        <footer className="flex items-center justify-end gap-4">
          {notice && (
            <span role="status" className="flex gap-2">
              <Check size={16} />
              {notice}
            </span>
          )}
          <button
            disabled={busy}
            className="rounded-lg bg-primary px-5 py-2.5 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </footer>
      )}
    </form>
  )
}
