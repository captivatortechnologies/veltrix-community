import React from 'react'
import { AlertTriangle, CheckCircle2, Info, MinusCircle, XCircle, type LucideIcon } from 'lucide-react'
import { Spinner } from '../../components/shared/Spinner'

export type StatusLineTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'loading'

export interface StatusLineProps {
  tone?: StatusLineTone
  children: React.ReactNode
}

const TONES: Record<Exclude<StatusLineTone, 'loading'>, { icon: LucideIcon; className: string; label: string }> = {
  success: { icon: CheckCircle2, className: 'text-success', label: 'Success' },
  warning: { icon: AlertTriangle, className: 'text-warning', label: 'Warning' },
  danger: { icon: XCircle, className: 'text-danger', label: 'Error' },
  info: { icon: Info, className: 'text-info', label: 'Information' },
  neutral: { icon: MinusCircle, className: 'text-content-tertiary', label: '' },
}

/**
 * One line reporting the state of something (a connection, a job, a check):
 * an icon and text, announced when it changes. The tone is never conveyed by
 * colour alone.
 */
export const StatusLine: React.FC<StatusLineProps> = ({ tone = 'neutral', children }) => {
  const loading = tone === 'loading'
  const { icon: Icon, className, label } = loading ? { ...TONES.neutral, label: 'In progress' } : TONES[tone]
  return (
    <p role="status" className="flex items-start gap-2 text-sm text-content-primary">
      {loading ? (
        <Spinner size="sm" className="mt-0.5 shrink-0" />
      ) : (
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${className}`} aria-hidden="true" />
      )}
      <span className="min-w-0 break-words">
        {label && <span className="sr-only">{label}: </span>}
        {children}
      </span>
    </p>
  )
}
