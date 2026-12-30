import { useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Textarea } from '@/components/shared/Textarea'
import { reviewMentions, type MentionPerson } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'

type Props = Omit<ComponentProps<typeof Textarea>, 'value' | 'onChange'> & {
  value: string; canvasId: string; onValue: (value: string) => void
}

export function mentionAt(value: string, cursor: number) {
  const match = value.slice(0, cursor).match(/(?:^|[\s([{,;:])@([a-z0-9_.-]*)$/i)
  if (!match) return null
  const tail = value.slice(cursor).match(/^[a-z0-9_.-]+/i)?.[0].replace(/\.+$/, '') ?? ''
  return { query: match[1].toLowerCase(), start: cursor - match[1].length - 1, end: cursor + tail.length }
}

export function MentionField({ value, canvasId, onValue, ...props }: Props) {
  const input = useRef<HTMLTextAreaElement>(null)
  // Restore the caret in the same commit, before the next keystroke.
  const caret = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (caret.current === null) return
    input.current?.focus()
    input.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  })
  const listId = useId()
  const [at, setAt] = useState<ReturnType<typeof mentionAt>>(null)
  const [people, setPeople] = useState<MentionPerson[]>()
  const [failed, setFailed] = useState(false)
  const pending = useRef(false)
  const [index, setIndex] = useState(0)
  const choices = at ? people?.filter(p => p.handle.includes(at.query) || p.name.toLowerCase().includes(at.query))
    .sort((a, b) => Number(b.handle.startsWith(at.query)) - Number(a.handle.startsWith(at.query)) || a.handle.localeCompare(b.handle))
    .slice(0, 6) ?? [] : []
  function locate(el: HTMLTextAreaElement) {
    const token = el.selectionStart === el.selectionEnd ? mentionAt(el.value, el.selectionStart) : null
    setAt(token)
    setIndex(0)
    if (!token || people || pending.current) return
    pending.current = true
    setFailed(false)
    reviewMentions.people(canvasId).then(setPeople).catch(() => setFailed(true)).finally(() => { pending.current = false })
  }
  function choose(person: MentionPerson) {
    if (!at) return
    const suffix = value.slice(at.end)
    const next = value.slice(0, at.start) + '@' + person.handle + (/^[\s.,;:!?)]/.test(suffix) ? '' : ' ')
    caret.current = next.length
    setAt(null)
    onValue(next + suffix)
  }
  return <div className="relative">
    <Textarea {...props} ref={input} value={value} aria-autocomplete="list"
      aria-controls={at ? listId : undefined} aria-activedescendant={choices.length ? listId + '-' + index : undefined}
      onChange={e => { onValue(e.currentTarget.value); locate(e.currentTarget) }}
      onClick={e => locate(e.currentTarget)}
      onBlur={() => setAt(null)}
      onKeyUp={e => { if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) locate(e.currentTarget) }}
      onKeyDown={e => {
        if (!at || e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAt(null); return }
        if (!choices.length) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length
          setIndex(next)
          document.getElementById(listId + '-' + next)?.scrollIntoView?.({ block: 'nearest' })
        }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); choose(choices[index]) }
      }} />
    <p className="mt-1 text-xs text-content-secondary">Type @ to mention a teammate</p>
    {at && <div className="absolute bottom-full left-0 z-20 mb-1 max-h-[min(15rem,36dvh)] w-full max-w-sm overflow-auto rounded-xl border border-border bg-surface-overlay p-1.5 text-sm text-content-primary shadow-lg">
      <div id={listId} role="listbox" aria-label="Mention a teammate">
        {choices.map((person, i) => <button key={person.id} id={listId + '-' + i} type="button" role="option" tabIndex={-1}
          aria-selected={index === i} onMouseDown={e => e.preventDefault()} onClick={() => choose(person)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left hover:bg-surface-hover aria-selected:bg-surface-hover">
          <span className="truncate font-semibold">{person.name}</span><span className="truncate text-xs text-content-secondary">@{person.handle}</span>
        </button>)}
      </div>
      {!choices.length && <p role="status" className="p-2">{failed ? 'Directory unavailable. Try again.' : people ? 'No matching teammates' : 'Finding teammates…'}</p>}
    </div>}
  </div>
}

export function MentionText({ body, mentions }: { body: string; mentions?: { handle: string; userId: string }[] }) {
  const known = new Set(mentions?.map(m => m.handle))
  return <>{body.split(/((?:^|[\s([{,;:])@[a-z0-9][a-z0-9_.-]*(?![a-z0-9_.@-]))/gi).map((part, i) => {
    if (i % 2 === 0) return part
    const pos = part.indexOf('@')
    const handle = part.slice(pos + 1).replace(/\.+$/, '').toLowerCase()
    if (!known.has(handle)) return part
    return <span key={i}>{part.slice(0, pos)}<mark className="rounded-md border border-border bg-surface-hover px-1 font-semibold text-content-primary">{part.slice(pos, pos + handle.length + 1)}</mark>{part.slice(pos + handle.length + 1)}</span>
  })}</>
}
