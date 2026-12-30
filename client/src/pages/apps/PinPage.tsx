import { Pin } from 'lucide-react'

interface Props {
  label: string
  pinned: boolean
  onToggle: () => void
}

export function PinPage({ label, pinned, onToggle }: Props) {
  const action = (pinned ? 'Unpin ' : 'Pin ') + label
  return (
    <button type="button" aria-label={action} title={action} aria-pressed={pinned} onClick={onToggle}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-content-secondary hover:bg-surface-hover aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
      <Pin size={16} fill={pinned ? 'currentColor' : 'none'} aria-hidden />
    </button>
  )
}
