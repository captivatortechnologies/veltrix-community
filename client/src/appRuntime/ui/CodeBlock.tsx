import React, { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'

export interface CodeBlockProps {
  code: string
  /** Names the block for assistive technology and the copy button, e.g. "Install command". */
  label?: string
  copyable?: boolean
  /** Wraps long lines instead of scrolling sideways. */
  wrap?: boolean
}

const COPIED_MS = 2000

/** Preformatted text (a command, a snippet, JSON) with a copy button. */
export const CodeBlock: React.FC<CodeBlockProps> = ({ code, label, copyable = true, wrap = false }) => {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), COPIED_MS)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="relative rounded-md border border-border bg-surface-hover">
      <pre
        tabIndex={0}
        aria-label={label}
        className={`max-h-96 overflow-auto p-3 font-mono text-xs text-content-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${
          copyable ? 'pr-12' : ''
        } ${wrap ? 'whitespace-pre-wrap break-words' : ''}`}
      >
        <code>{code}</code>
      </pre>
      {copyable && (
        <button
          type="button"
          onClick={copy}
          aria-label={label ? `Copy ${label}` : 'Copy'}
          className="absolute right-2 top-2 rounded-md border border-border bg-surface-raised p-1.5 text-content-secondary hover:text-content-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
        >
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
      <span role="status" className="sr-only">
        {copied ? 'Copied' : ''}
      </span>
    </div>
  )
}
