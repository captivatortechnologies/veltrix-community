import { useRef } from 'react'
import { Search, X } from 'lucide-react'

interface Props {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  result: string
}

export function DirectorySearch({ label, placeholder, value, onChange, result }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-content-secondary" aria-hidden />
        <input ref={input} type="text" role="searchbox" aria-label={label}
          className="h-10 w-full rounded-lg border border-border bg-surface-raised pl-10 pr-11 text-sm text-content-primary focus:ring-2 focus:ring-primary"
          value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape' && value) {
              event.preventDefault()
              onChange('')
            }
          }} />
        {value && <button type="button" aria-label="Clear search"
          className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-lg text-content-secondary hover:bg-surface-hover"
          onClick={() => { onChange(''); input.current?.focus() }}><X size={16} aria-hidden /></button>}
      </div>
      <span role="status" className="text-sm text-content-secondary">{result}</span>
    </div>
  )
}
