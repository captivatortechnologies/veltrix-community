import { fetchRelationships, type RelationshipGraph } from './appConfigResources'
import { useEffect, useState } from 'react'
import { ArrowRight, Undo2 } from 'lucide-react'
import { configurationCanvasApi, type ConfigurationCanvasHistoryEntry, type ConfigurationCanvasListItem, type VersionComparisonResult } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'

type Config = ConfigurationCanvasListItem
const protectedField = /password|secret|token|private|credential|passphrase|api.?key|certificate|authorization/i

// Render only known scalar display fields. Review payloads may contain secrets.
export function reviewValue(path: string, value: unknown) {
  if (protectedField.test(path)) return 'Protected'
  if (value == null || value === '') return 'Empty'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.length + (value.length === 1 ? ' item' : ' items')
  if (/(^|\/)groupType$/i.test(path)) {
    switch (value) {
      case 'static': return 'Static'
      case 'staticByID': return 'Static by ID'
      case 'dynamic': return 'Dynamic'
      default: return 'Value hidden'
    }
  }
  if (typeof value !== 'string' || !/(^|\/)(name|description|displayName|title|label|status|mode|type)$/i.test(path)) return 'Value hidden'
  return value
}

export function FieldComparison({ config, history }: { config: Config; history: ConfigurationCanvasHistoryEntry[] }) {
  const [result, setResult] = useState<{ key: string; diff?: VersionComparisonResult['diff'] }>()
  const versions = history.filter(item => item.hasSections && item.canvasId === config.id && item.version <= config.version)
    .sort((a, b) => b.version - a.version)
  const to = versions[0]
  const from = versions.find(item => item.version < to.version)
  const key = [config.id, from?.id, to?.id].join('/')
  useEffect(() => {
    if (!to || !from) return
    let current = true
    configurationCanvasApi.compareVersions(config.id, from.id, to.id)
      .then(data => { if (current) setResult({ key, diff: data.diff }) })
      .catch(() => { if (current) setResult({ key }) })
    return () => { current = false }
  }, [config.id, key, from, to])
  const diff = result?.key === key ? result.diff : undefined
  if (!to) return <p className="text-xs text-content-secondary">No saved field versions available for comparison.</p>
  return (
    <section className="space-y-2 text-sm [overflow-wrap:anywhere]" aria-label="Field comparison">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-content-primary">Field changes</h3>
        <span className="text-xs font-medium text-content-secondary">{from ? 'v' + from.version + ' → ' : ''}v{to.version}</span>
      </div>
      {!from ? <p>First available field snapshot. Review the proposed fields below.</p>
        : !diff ? <p role="status">{result?.key === key ? 'Comparison unavailable. Review the saved version.' : 'Comparing fields…'}</p>
        : !diff.changes.length ? <p>No field changes between these saved versions.</p>
        : diff.changes.map((change, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface-raised p-3">
            <p className="mb-2 text-xs font-medium text-content-secondary">{change.path.replace(/^sections\//, '').replace('/fields/', ' / ')} · {change.type}</p>
            <div className="grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
              <div className="min-w-0"><p className="text-xs text-content-secondary">Before</p>{change.type === 'added' ? 'Absent' : reviewValue(change.path, change.oldValue)}</div>
              <ArrowRight size={15} className="hidden sm:block" aria-hidden />
              <div className="min-w-0 font-medium text-content-primary"><p className="text-xs text-content-secondary">Proposed</p>{change.type === 'removed' ? 'Removed' : reviewValue(change.path, change.newValue)}</div>
            </div>
          </div>
        ))}
    </section>
  )
}

export function ProposedFields({ config }: { config: Config }) {
  const [resolved, setResolved] = useState<{ key: string; graphs: Array<RelationshipGraph | undefined> }>()
  const app = config.appId ?? config.toolType
  const tags = config.tags ?? []
  const ids = tags.map(tag => tag.tagId).join(',')
  const lookupKey = [app, ids, config.id, config.version].join('/')
  const linked = config.sections?.some(section => section.fields.some(field =>
    (Array.isArray(field.value) ? field.value : [field.value]).some(value =>
      typeof value === 'string' && /^canvas:[a-f0-9-]{36}$/i.test(value))))
  useEffect(() => {
    let current = true
    if (linked && ids && app === 'okta-identity') {
      Promise.all(ids.split(',').map(id => fetchRelationships(app,id).catch(() => undefined)))
        .then(graphs => { if (current) setResolved({ key: lookupKey, graphs }) })
    }
    return () => { current = false }
  }, [lookupKey, ids, app, linked])
  function describe(field: { fieldType: string; key: string; value?: unknown }) {
    const path = field.fieldType + '/' + field.key
    if (app !== 'okta-identity' || protectedField.test(path)) return reviewValue(path, field.value)
    if (field.key === 'scopeId' && typeof field.value === 'string' && /^okta\.[a-zA-Z0-9.]+\.read$/.test(field.value)) return field.value
    const raw = Array.isArray(field.value) ? field.value : [field.value]
    if (raw.length && raw.every(v => typeof v === 'string' && /^canvas:[a-f0-9-]{36}$/i.test(v))) {
      if (!ids) return 'Unverified link'
      if (resolved?.key !== lookupKey) return 'Checking linked configurations…'
      return tags.map((tag, index) => {
        const graph = resolved.graphs[index]
        const matches = raw.map(v => {
          const edge = graph?.edges.find(e => e.from === config.id && e.field === field.key && e.to === v.slice(7))
          const target = graph?.nodes.find(n => n.id === edge?.to)
          if (!target) return 'Unverified link'
          return target.name + ' · ' + (target.deploymentId ? 'deployed' : target.status === 'DEPLOYED' ? 'not deployed here' : target.status.toLowerCase())
        })
        return <span key={tag.tagId} className="block mb-1">
          {tags.length > 1 && <span className="block text-content-secondary">{tag.tag?.name}</span>}
          {matches.join(', ')}
        </span>
      })
    }
    return reviewValue(path, field.value)
  }
  const sections = config.sections ?? []
  if (!sections.length) return <p>Field preview unavailable. Check configuration details before continuing.</p>
  return <div className="space-y-2">
    {sections.map((section, i) => (
      <details key={i} open={i === 0} className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer font-medium text-content-primary">{section.name} · {section.fields.length} fields</summary>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          {section.fields.map(field => <div className="contents" key={field.key}>
            <dt>{field.label || field.key}</dt><dd className="font-medium text-content-primary">{describe(field)}</dd>
          </div>)}
        </dl>
      </details>
    ))}
  </div>
}

export function ReleasePreview({ config }: { config: Config }) {
  const [history, setHistory] = useState<ConfigurationCanvasHistoryEntry[]>([])
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const entries = await configurationCanvasApi.getHistory(config.id)
        if (active) setHistory(entries ?? [])
      } catch { if (active) setHistory([]) }
    }
    void load()
    return () => { active = false }
  }, [config.id, config.version])
  const groups = config.appId === 'okta-identity' && config.entityType === 'groups'
  return <div className="space-y-4 [overflow-wrap:anywhere]">
    <FieldComparison config={config} history={history} />
    <div className="space-y-2">
      <h3 className="font-semibold text-content-primary">{groups ? 'Create or update Okta groups' : 'Proposed configuration'}</h3>
      <ProposedFields config={config} />
    </div>
    <div className="rounded-xl bg-surface-raised p-3 text-sm">
      <h3 className="mb-1 flex items-center gap-2 font-semibold text-content-primary"><Undo2 size={16} aria-hidden />Rollback plan</h3>
      {groups ? 'A first deployment can remove newly created groups when membership is unmanaged and the creation record is complete. For updates, check the previous deployment and saved profile before rollback.'
        : 'Check deployment history for an eligible previous run. Recovery depends on what the connector records. A first deployment may have no rollback target.'}
    </div>
    <p className="text-xs">This preview compares saved fields. The connector checks the live target during deployment.</p>
  </div>
}
