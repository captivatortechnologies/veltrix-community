import { useState } from 'react'
import { useConfigCanvasContext } from '../../context'

const style =
  'rounded-md border border-border bg-surface-raised text-content-primary px-3 py-2 min-w-0 max-w-full'
type Props = { fieldKey: string; value: string; onChange: (value: string) => void }
function RuleCondition({ value, onChange }: Props) {
  const [key, setKey] = useState('department')
  const [match, setMatch] = useState('')
  return (
    <details className="mb-2 text-sm">
      <summary className="cursor-pointer font-medium py-1">Build an exact match</summary>
      <div className="flex flex-wrap gap-2 items-center mt-2">
        <select
          aria-label="User attribute"
          className={style}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        >
          {['department', 'login', 'email', 'title', 'city', 'countryCode'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <span>equals</span>
        <input
          className={style}
          aria-label="Match value"
          value={match}
          onChange={(e) => setMatch(e.target.value)}
        />
        <button
          type="button"
          disabled={!match.trim()}
          className={style + ' disabled:opacity-50'}
          onClick={() => onChange('user.' + key + ' == ' + JSON.stringify(match.trim()))}
        >
          {value ? 'Replace expression' : 'Use expression'}
        </button>
      </div>
    </details>
  )
}
type Leaf = { path: string[]; value: string | number | boolean }
function collect(value: unknown, path: string[], out: Leaf[]) {
  if (path.length > 8 || out.length >= 50) return
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (
        !/secret|token|pass(word)?|signing|private|keymaterial|certificate|x5c|^(__proto__|constructor|prototype)$/i.test(
          k,
        )
      )
        collect(v, [...path, k], out)
    }
  } else if (
    path.length &&
    (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number')
  )
    out.push({ path, value })
}
export function OktaFieldTools(props: Props) {
  const { appId, entityType } = useConfigCanvasContext()
  const { fieldKey, value, onChange } = props
  if (appId !== 'okta-identity') return null
  if (entityType === 'group-rules' && fieldKey === 'expression') return <RuleCondition {...props} />
  if (!fieldKey?.endsWith('Json')) return null
  if (fieldKey === 'credentialsJson')
    return (
      <p className="text-sm mb-2 text-content-secondary">
        Use non-secret settings only. Client secrets and private keys cannot be saved here.
      </p>
    )
  if (!value?.trim()) return null
  let obj: unknown
  try {
    obj = JSON.parse(value)
  } catch {
    return <p className="text-sm text-content-secondary mb-2">Complete the JSON to edit its fields.</p>
  }
  const out: Leaf[] = []
  collect(obj, [], out)
  const edit = (path: string[], next: Leaf['value']) => {
    const copy = JSON.parse(value)
    let parent = copy
    for (const part of path.slice(0, -1)) parent = parent[part]
    parent[path[path.length - 1]] = next
    onChange(JSON.stringify(copy, null, 2))
  }
  return (
    <details className="mb-2 text-sm">
      <summary className="cursor-pointer font-medium py-1">Edit individual fields</summary>
      <div className="mt-2 space-y-2 max-h-72 overflow-auto">
        {out.map(({ path, value: v }) => (
          <label key={JSON.stringify(path)} className="grid gap-1 sm:grid-cols-2 items-center">
            <span className="break-words">{path.join(' / ')}</span>
            {typeof v === 'boolean' ? (
              <input
                type="checkbox"
                className="justify-self-start"
                checked={v}
                onChange={(e) => edit(path, e.target.checked)}
              />
            ) : typeof v === 'number' ? (
              <input
                type="number"
                className={style}
                value={v}
                onChange={(e) => {
                  if (Number.isFinite(e.target.valueAsNumber)) edit(path, e.target.valueAsNumber)
                }}
              />
            ) : (
              <textarea className={style} rows={1} value={v} onChange={(e) => edit(path, e.target.value)} />
            )}
          </label>
        ))}
      </div>
      <p className="mt-2 text-content-secondary">
        Up to 50 editable values are shown. Use JSON below to add or remove fields.
      </p>
    </details>
  )
}
