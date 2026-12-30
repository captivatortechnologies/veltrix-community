import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { LayoutDashboard, Grid3X3, AlertTriangle } from 'lucide-react'

const navItems = [
  { to: '/pipeline', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/pipeline/environments', label: 'Deployment matrix', icon: Grid3X3 },
  { to: '/pipeline/drift', label: 'Drift', icon: AlertTriangle },
]

const PipelineNav: React.FC = () => {
  const location = useLocation()

  return (
    <nav aria-label="Pipeline" className="flex items-stretch gap-1 border-b border-border">
      {navItems.map((item) => {
        const isActive = location.pathname === item.to
        const Icon = item.icon
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={isActive ? 'page' : undefined}
            className={`flex items-center gap-2 px-2 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors ${
              isActive
                ? 'border-primary text-amber-800 dark:text-amber-400'
                : 'border-transparent text-content-secondary hover:text-content-secondary hover:border-border'
            }`}
          >
            <Icon className="hidden sm:block w-4 h-4" />
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}

export default PipelineNav
