import { useSearchParams } from 'react-router-dom'
import { Bot, Sparkles } from 'lucide-react'
import AISettings from './AISettings'
import AgentInventory from '../agents/AgentInventory'

const tabs = [
  { id: 'copilot', label: 'AI Copilot', icon: Sparkles },
  { id: 'agents', label: 'AI agents', icon: Bot },
]

export default function AIWorkspace() {
  const [params, setParams] = useSearchParams()
  const active = params.get('tab') === 'agents' ? 'agents' : 'copilot'
  function select(id: string) {
    const next = new URLSearchParams(params)
    if (id === 'agents') next.set('tab', id)
    else next.delete('tab')
    setParams(next)
  }
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div role="tablist" aria-label="AI settings" className="flex gap-1 border-b border-border">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={'tab-' + id}
            aria-controls={'panel-' + id}
            aria-selected={active === id}
            tabIndex={active === id ? 0 : -1}
            onClick={() => select(id)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
              e.preventDefault()
              const target =
                e.key === 'Home'
                  ? 'copilot'
                  : e.key === 'End'
                    ? 'agents'
                    : id === 'agents'
                      ? 'copilot'
                      : 'agents'
              document.getElementById('tab-' + target)?.focus()
              select(target)
            }}
            className="flex items-center gap-2 rounded-t-lg border-b-2 border-transparent px-4 py-3 text-sm font-medium text-content-secondary hover:bg-surface-hover aria-selected:border-current aria-selected:bg-surface-raised aria-selected:font-semibold aria-selected:text-content-primary"
          >
            <Icon size={17} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      {tabs.map(({ id }) => (
        <div
          key={id}
          role="tabpanel"
          id={'panel-' + id}
          aria-labelledby={'tab-' + id}
          hidden={active !== id}
        >
          {active === id && (id === 'agents' ? <AgentInventory /> : <AISettings />)}
        </div>
      ))}
    </div>
  )
}
