import type { ReactNode } from 'react'
import { GitBranch, ShieldCheck, SlidersHorizontal } from 'lucide-react'

/** Shared frame for public account screens. Keep the form first on small screens. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-surface px-3 py-6 sm:p-8">
      <div className="grid w-full max-w-md overflow-hidden rounded-2xl border border-border bg-surface-raised shadow-xl lg:max-w-5xl lg:grid-cols-[0.94fr_1.06fr]">
        <div aria-hidden="true" className="relative hidden min-h-[570px] flex-col justify-between overflow-hidden bg-slate-900 p-12 text-white lg:flex">
          <div className="absolute inset-0 opacity-40"
            style={{ backgroundImage: 'radial-gradient(circle at 70% 62%, #af6222, transparent 50%), radial-gradient(#ffffff44 1px, transparent 1px)', backgroundSize: '100% 100%, 22px 22px' }} />
          <div className="relative">
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.19em] text-amber-300">Security operations</p>
            <p className="text-4xl font-semibold leading-tight tracking-tight">From configuration<br />to deployment</p>
          </div>
          <div className="relative my-10 space-y-6">
            <svg viewBox="0 0 300 170" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" fill="none">
              <path d="M70 22V57Q70 85 98 85H200Q230 85 230 115V150" stroke="currentColor" strokeOpacity=".65" strokeDasharray="5 5" strokeWidth="2" />
            </svg>
            {[
              { icon: SlidersHorizontal, label: 'Configure', style: 'mr-auto' },
              { icon: ShieldCheck, label: 'Review', style: 'mx-auto' },
              { icon: GitBranch, label: 'Deploy', style: 'ml-auto' },
            ].map(({ icon: Icon, label, style }) => (
              <div key={label} className={`relative flex w-44 items-center gap-3 rounded-xl border border-white/20 bg-white/10 p-3 text-sm font-medium shadow-md backdrop-blur-md ${style}`}>
                <span className="rounded-lg bg-primary text-primary-foreground p-2"><Icon size={18} /></span>
                {label}
              </div>
            ))}
          </div>
          <p className="relative max-w-xs text-sm leading-relaxed text-white/80">Manage configurations, review changes and track deployments across environments.</p>
        </div>
        <div className="flex min-w-0 items-center px-5 py-8 sm:p-10 lg:px-14">
          <div className="w-full min-w-0 space-y-5 [overflow-wrap:anywhere] [&_input:not([type=checkbox])]:min-h-11 [&_button[type=submit]]:min-h-11 [&_button[type=submit]]:items-center [&_input:focus-visible]:ring-2">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
