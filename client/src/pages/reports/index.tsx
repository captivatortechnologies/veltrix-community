import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowUpRight, ShieldCheck, ClipboardCheck, ScrollText, Users, ChartColumn } from 'lucide-react'

const reports = [
  { name: 'Security Overview', path: '/reports/security-overview', icon: ShieldCheck, detail: 'Review security scores, active alerts and vulnerability trends.' },
  { name: 'Compliance', path: '/reports/compliance', icon: ClipboardCheck, detail: 'Compare frameworks and find controls that need attention.' },
  { name: 'Audit Logs', path: '/reports/audit-logs', icon: ScrollText, detail: 'Trace changes by event, user and time.' },
  { name: 'User Activity', path: '/reports/user-activity', icon: Users, detail: 'Inspect sessions and actions for individual users.' },
  { name: 'Resource Usage', path: '/reports/resource-usage', icon: ChartColumn, detail: 'Explore consumption by resource type and time range.' },
]

export default function ReportsPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const path = location.pathname.replace(/\/$/, '')
  const home = path === '/reports'
  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-5">
      <h1 className={`text-2xl font-bold text-content-primary sm:text-3xl ${home ? '' : 'max-md:sr-only'}`}>Reports &amp; Analytics</h1>
      {home ? (
        <nav aria-label="Reports" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {reports.map(({ name, path, icon: Icon, detail }) => (
            <Link key={path} to={path} aria-label={name}
              className="group flex flex-col gap-3 rounded-xl border border-border bg-surface-raised p-5 shadow-sm transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-primary">
              <div className="flex items-start justify-between">
                <span className="rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 p-2.5"><Icon size={21} aria-hidden /></span>
                <ArrowUpRight size={18} className="text-content-secondary group-hover:text-primary" aria-hidden />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-content-primary">{name}</h2>
                <p className="mt-1 text-sm text-content-secondary">{detail}</p>
              </div>
            </Link>
          ))}
        </nav>
      ) : (
        <>
          <nav aria-label="Reports" className="hidden flex-wrap gap-x-4 border-b border-border md:flex">
            {reports.map(report => (
              <Link key={report.path} to={report.path} aria-current={path === report.path ? 'page' : undefined}
                className={`-mb-px border-b-2 px-1 py-3 text-sm font-medium ${path === report.path
                  ? 'border-primary text-amber-800 dark:text-amber-400'
                  : 'border-transparent text-content-secondary hover:text-content-primary'}`}>
                {report.name}
              </Link>
            ))}
          </nav>
          <select aria-label="Switch report" className="min-h-11 w-full rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium text-content-primary md:hidden"
            value={path} onChange={event => navigate(event.target.value)}>
            <option value="/reports">All reports</option>
            {reports.map(report => <option key={report.path} value={report.path}>{report.name}</option>)}
          </select>
          <Outlet />
        </>
      )}
    </div>
  )
}
