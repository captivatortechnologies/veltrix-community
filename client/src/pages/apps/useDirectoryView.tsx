import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Cloud, List, Users } from 'lucide-react'
import { supportsDirectory } from './directoryModel'

const accessSections: Record<string, string> = {
  roles: 'roles', 'user-roles': 'roles', 'user-permissions': 'permissions', 'enterprise-groups': 'groups',
  'organization-members': 'organizations', 'organization-member-roles': 'organizations',
}

export function useDirectoryView(appId: string, configTypeId: string) {
  const [params, setParams] = useSearchParams()
  const [revision, setRevision] = useState(0)
  const focus = appId === 'auth0' ? accessSections[configTypeId] : undefined
  const enabled = !!focus || supportsDirectory(appId, configTypeId)
  const view = enabled ? params.get('view') : null
  const live = view === 'live'
  const visible = !focus && view === 'directory'
  const switcher = enabled && (
    <div role="group" aria-label="Users view" className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-surface-raised p-1">
      {([['live', focus ? 'Live user access' : 'Live directory', Cloud], ['directory', 'Saved directory', Users], ['', 'Configurations', List]] as const).map(([key, label, Icon]) => {
        if (focus && key === 'directory') return null
        const selected = key ? key === view : !visible && !live
        return <button key={label} type="button" aria-pressed={selected}
          className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${selected
            ? 'bg-surface-overlay text-content-primary font-semibold ring-1 ring-border' : 'text-content-secondary hover:bg-surface-hover'}`}
          onClick={() => {
            if (selected) return
            const next = new URLSearchParams(params)
            if (key) next.set('view', key)
            else next.delete('view')
            setParams(next)
          }}><Icon size={16} aria-hidden />{label}</button>
      })}
    </div>
  )
  return { focus, live, visible, switcher, revision, refresh: () => setRevision(n => n + 1) }
}
