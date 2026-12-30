import { Link } from 'react-router-dom'
import { ClipboardCheck, Layers, ChartColumn, Users } from 'lucide-react'

const shortcuts = [
  { name: 'My reviews', to: '/pipeline?view=approvals&mine=1', icon: ClipboardCheck },
  { name: 'Environments', to: '/environments', icon: Layers },
  { name: 'Reports', to: '/reports', icon: ChartColumn },
  { name: 'Access control', to: '/access-control', icon: Users },
]

export function Shortcuts() {
  return (
    <nav aria-label="Dashboard shortcuts" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {shortcuts.map(({ name, to, icon: Icon }) => (
        <Link key={to} to={to} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised px-2 py-2 text-center text-sm font-medium text-content-primary hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-primary">
          <Icon size={16} className="shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          {name}
        </Link>
      ))}
    </nav>
  )
}
