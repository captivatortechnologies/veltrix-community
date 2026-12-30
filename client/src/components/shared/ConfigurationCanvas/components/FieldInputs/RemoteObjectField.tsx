import { useEffect, useId, useRef, useState } from 'react'
import { Check, Loader2, Search, X } from 'lucide-react'
import type { FieldInputProps } from '../../types'
import { useConfigCanvasContext } from '../../context'
import {
  fetchRelationships,
  fetchConfigOptions,
  type ConfigOptionItem,
} from '@/pages/apps/appConfigResources'

type Props = FieldInputProps<string[]> & { single?: boolean }

// Recreate the cache when the connection context changes. An ID in a different
// environment must never be displayed with the old environment's label.
export function RemoteObjectField(props: Props) {
  const { appId, entityType, environmentId } = useConfigCanvasContext()
  const source = props.field.optionsSource
  if (!appId || !entityType || !source) {
    return (
      <div className="rounded-md border border-border p-3 text-sm text-warning">
        {props.value.join(', ')}
        {source
          ? ' Select a connection and environment to browse objects.'
          : ' No options source configured.'}
      </div>
    )
  }
  const scope = { appId, configTypeId: entityType, environmentId, source }
  return <ObjectPicker key={JSON.stringify(scope)} {...props} scope={scope} />
}

function ObjectPicker({
  field,
  value,
  onChange,
  disabled,
  className,
  error,
  single,
  scope,
}: Props & { scope: Parameters<typeof fetchConfigOptions>[0] }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const multiple = !single && field.optionsMulti !== false
  const [open, setOpen] = useState(false)
  const [raw, setRaw] = useState('')
  const [active, setActive] = useState(0)
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState('')
  const [loading, setLoading] = useState(false)
  const [options, setOptions] = useState<ConfigOptionItem[]>([])
  const cache = useRef(new Map<string, string>())
  const initial = useRef<ConfigOptionItem[]>([])
  const query = raw.trim().replace(/^[@/]/, '').trim()
  const scopeKey = JSON.stringify(scope)
  const needsLabels = value.some((v) => !cache.current.has(v))
  const visible = open && !disabled
  const shouldLoad = visible || needsLabels
  const label = field.label || scope.source
  const close = () => {
    setOpen(false)
    setRaw('')
    setActive(0)
  }

  useEffect(() => {
    if (!shouldLoad) return
    let current = true
    setFailed('')
    setOptions([])
    setLoading(true)
    setActive(0)
    const timer = setTimeout(
      async () => {
        try {
          const params = JSON.parse(scopeKey)
          const sources: Record<string, string> = {
            users: 'users',
            groups: 'groups',
            apps: 'apps',
            authServers: 'authorization-servers',
            userTypes: 'user-types',
            brands: 'brands',
            resourceSets: 'resource-sets',
            emailDomains: 'email-domains',
            zones: 'network-zones',
          }
          const type = params.appId === 'okta-identity' && params.environmentId && sources[params.source]
          const [remote, graph] = await Promise.allSettled([
            fetchConfigOptions({ ...params, query: query || undefined }),
            type ? fetchRelationships(params.appId, params.environmentId) : Promise.resolve(null),
          ])
          const items: ConfigOptionItem[] =
            graph.status === 'fulfilled' && graph.value
              ? graph.value.nodes
                  .filter(
                    (n) =>
                      n.type === type &&
                      n.status !== 'ARCHIVED' &&
                      n.name.toLowerCase().includes(query.toLowerCase()),
                  )
                  .map((n) => ({
                    value: 'canvas:' + n.id,
                    label: n.name,
                    description:
                      n.status === 'DEPLOYED'
                        ? 'Configuration · follows environment'
                        : 'Configuration · deploy first',
                  }))
              : []
          if (remote.status === 'fulfilled') items.unshift(...remote.value)
          else if (!items.length) throw remote.reason
          if (!current) return
          if (!query) initial.current = items
          // Vendor searches often only match prefixes. Keep matches from the
          // first page when the user searches for part of a label or an ID.
          const needle = query.toLowerCase()
          const local = query
            ? initial.current.filter((o) => [o.value, o.label].some((s) => s.toLowerCase().includes(needle)))
            : []
          const results = new Map<string, ConfigOptionItem>()
          for (const item of [...items, ...local]) {
            results.set(item.value, item)
            cache.current.set(item.value, item.label)
          }
          setOptions(Array.from(results.values()))
        } catch (e) {
          if (current) setFailed(e instanceof Error ? e.message : 'Could not load objects.')
        } finally {
          if (current) setLoading(false)
        }
      },
      query ? 240 : 0,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [scopeKey, query, retry, shouldLoad])

  useEffect(() => {
    if (visible && options[active])
      document.getElementById(id + '-' + active)?.scrollIntoView?.({ block: 'nearest' })
  }, [active, visible, options, id])

  const choose = (item: ConfigOptionItem) => {
    if (disabled || loading) return
    const selected = value.includes(item.value)
    const next = multiple
      ? selected
        ? value.filter((v) => v !== item.value)
        : [...value, item.value]
      : [item.value]
    onChange(next)
    if (!multiple) close()
    else {
      setRaw('')
      setActive(0)
      input.current?.focus()
    }
  }
  return (
    <div
      className={className}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((v) => (
            <span
              key={v}
              title={v}
              className="inline-flex max-w-full items-center gap-1 rounded-lg bg-primary-subtle px-2 py-1 text-xs font-medium text-primary-subtle-foreground"
            >
              <span className="truncate">{cache.current.get(v) || v}</span>
              {!disabled && (
                <button
                  type="button"
                  className="rounded p-0.5 hover:bg-surface-hover"
                  aria-label={single ? 'Clear selection' : 'Remove ' + (cache.current.get(v) || v)}
                  onClick={() => onChange(value.filter((item) => item !== v))}
                >
                  <X size={14} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <div
        className={
          'rounded-lg border bg-surface-raised focus-within:ring-2 focus-within:ring-focus ' +
          (error ? 'border-danger' : 'border-border')
        }
      >
        <div className="flex items-center gap-2 px-3 py-2">
          <Search size={16} aria-hidden className="shrink-0 text-content-secondary" />
          <input
            ref={input}
            role="combobox"
            autoComplete="off"
            aria-label={label}
            aria-autocomplete="list"
            aria-expanded={visible}
            aria-controls={visible ? id : undefined}
            aria-activedescendant={visible && options[active] ? id + '-' + active : undefined}
            disabled={disabled}
            value={raw}
            placeholder={'Type @ or / to find ' + label.toLowerCase()}
            className="min-w-0 flex-1 bg-transparent text-sm text-content-primary outline-none focus:outline-none focus-visible:outline-none"
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setRaw(e.target.value)
              setOpen(true)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape' && visible) {
                e.preventDefault()
                e.stopPropagation()
                close()
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                setOpen(true)
                if (visible && options.length)
                  setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                if (visible && options[active]) choose(options[active])
                else setOpen(true)
              }
            }}
          />
          {loading && (
            <Loader2 size={16} className="animate-spin text-content-secondary" aria-label="Loading" />
          )}
        </div>
        {visible && (
          <div className="border-t border-border">
            {failed ? (
              <div role="alert" className="p-3 text-sm text-danger">
                {failed}{' '}
                <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>
                  Retry
                </button>
              </div>
            ) : (
              !options.length && (
                <p role="status" className="p-3 text-sm text-content-secondary">
                  {loading ? 'Loading…' : 'No matching objects'}
                </p>
              )
            )}
            <div
              id={id}
              role="listbox"
              aria-label={label}
              aria-multiselectable={multiple}
              aria-busy={loading}
              className="max-h-56 overflow-y-auto"
            >
              {options.map((o, index) => (
                <div
                  role="option"
                  id={id + '-' + index}
                  key={o.value}
                  aria-selected={value.includes(o.value)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                  className={
                    'flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-surface-hover ' +
                    (active === index
                      ? 'bg-primary-subtle text-primary-subtle-foreground'
                      : 'text-content-primary')
                  }
                >
                  <span className="min-w-0 flex-1 break-words text-sm">
                    {o.label}
                    {o.description && (
                      <span className="block break-all text-xs text-content-secondary">{o.description}</span>
                    )}
                  </span>
                  {value.includes(o.value) && <Check size={16} aria-hidden />}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
