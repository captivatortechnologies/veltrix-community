import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { Modal } from '../../Modal/Modal'
import { MultiSelect } from '../../MultiSelect'

interface User {
  id: string;
  name: string;
  email: string;
  role?: string;
}

interface Tag {
  id: string;
  name: string;
  color?: string;
}

interface ApprovalSubmissionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: ApprovalSubmissionData) => Promise<void>;
  configName: string;
  submitterId?: string;
  creatorId?: string;
  fetchUsers: () => Promise<User[]>;
  fetchTags: () => Promise<Tag[]>;
  /** Pre-select environments already chosen on the canvas */
  initialSelectedEnvironments?: string[];
}

export interface ApprovalSubmissionData {
  environmentIds: string[];
  approverIds: string[];
  independentReview?: boolean;
  comment?: string;
}

export function ApprovalSubmissionDialog(props: ApprovalSubmissionDialogProps) {
  return props.isOpen ? <ApprovalRequest key={JSON.stringify([props.configName, props.initialSelectedEnvironments?.slice().sort()])} {...props} /> : null
}

const secondary = 'min-h-10 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium text-content-primary hover:bg-surface-hover disabled:opacity-50'

function ApprovalRequest({
  configName, submitterId, creatorId, fetchUsers, fetchTags, initialSelectedEnvironments = [], onClose, onSubmit,
}: ApprovalSubmissionDialogProps) {
  const [independent, setIndependent] = useState(false)
  const [users, setUsers] = useState<User[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [approvers, setApprovers] = useState<string[]>([])
  const saved = useRef(new Set(initialSelectedEnvironments)).current
  const [environments, setEnvironments] = useState(() => [...saved])
  const [comment, setComment] = useState('')
  const [search, setSearch] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  // Capture the initial loaders once per opening. Parent polling must not reset the form.
  const loaders = useRef({ fetchTags, fetchUsers })
  useEffect(() => {
    let current = true
    const source = loaders.current
    Promise.all([source.fetchUsers(), source.fetchTags()]).then(([people, targets]) => {
      if (!current) return
      // API-key actors cannot sign in to review a change.
      setUsers(people.filter(user => !user.email?.toLowerCase().endsWith('.apikey.system.veltrix.internal')))
      setTags(saved.size ? targets.filter(target => saved.has(target.id)) : targets)
      setEnvironments(previous => previous.filter(id => targets.some(target => target.id === id)))
      setState('ready')
    }).catch(() => { if (current) setState('failed') })
    return () => { current = false }
  }, [attempt, saved])

  const term = search.trim().toLowerCase()
  const eligible = independent ? users.filter(user => user.id !== submitterId && user.id !== creatorId) : users
  const matches = eligible.filter(user => [user.name, user.email, user.role].join(' ').toLowerCase().includes(term))
  const selected = eligible.filter(user => approvers.includes(user.id))
  const ready = state === 'ready' && !!environments.length && !!selected.length && !submitting
  function toggle(id: string) {
    setApprovers(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id])
  }
  async function submit() {
    if (!ready) return
    setSubmitting(true)
    setError('')
    try {
      await onSubmit({ approverIds: selected.map(user => user.id), ...(independent ? { independentReview: true } : {}), environmentIds: environments, comment: comment.trim() || undefined })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit this request. Try again.')
      setSubmitting(false)
    }
  }

  return (
    <Modal isOpen onClose={() => { if (!submitting) onClose() }} title="Submit for Approval" subtitle={configName}
      size="lg" disableBackdropClose disableEscapeClose={submitting} hideCloseButton={submitting}
      className="flex max-h-[94dvh] flex-col [overflow-wrap:anywhere] max-sm:[&>div]:px-3"
      footer={<div className="flex w-full flex-wrap items-center justify-end gap-2">
        {state === 'ready' && <span role="status" className="mr-auto text-xs text-content-secondary">
          {environments.length} {environments.length === 1 ? 'environment' : 'environments'} · {selected.length} {selected.length === 1 ? 'approver' : 'approvers'}
        </span>}
        <button type="button" className={secondary} onClick={onClose} disabled={submitting}>Cancel</button>
        <button type="button" onClick={() => void submit()} disabled={!ready}
          className="min-h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {submitting ? 'Submitting…' : 'Submit for Approval'}
        </button>
      </div>}>
      {state === 'loading' ? <p role="status">Loading users and environments…</p> : state === 'failed' ? (
        <div role="alert" className="space-y-3">
          <p>Could not load users and environments.</p>
          <button type="button" className={secondary} onClick={() => { setState('loading'); setAttempt(n => n + 1) }}>Retry</button>
        </div>
      ) : (
        <fieldset disabled={submitting} className="min-w-0 space-y-5 text-sm text-content-primary">
          <div className="space-y-2">
            <h4 className="font-semibold">Target environments</h4>
            {saved.size > tags.length ? <p role="alert" className="text-xs text-danger">Some saved environments are unavailable. Check your access before submitting.</p>
              : saved.size > 0 && <p className="text-xs text-content-secondary">Selected from the saved configuration.</p>}
            {tags.length ? <MultiSelect aria-label="Target environments" placeholder="Choose environments…"
              options={tags.map(tag => ({ value: tag.id, label: tag.name }))} value={environments} onChange={setEnvironments} />
              : <p role="alert">No environments available. Check your access or create an environment first.</p>}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold">Approvers</h4>
              <span className="text-xs text-content-secondary">{matches.length} of {eligible.length} users</span>
            </div>
            <label className="relative block">
              <Search size={16} aria-hidden className="absolute left-3 top-3 text-content-secondary" />
              <input type="search" aria-label="Search approvers" placeholder="Find a name, email or role"
                value={search} onChange={event => setSearch(event.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-surface-raised pl-9 pr-3" />
            </label>
            {selected.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selected.map(user => <button key={user.id} type="button" onClick={() => toggle(user.id)}
                  className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-lg bg-primary-subtle px-3 text-xs font-medium text-primary-subtle-foreground"
                  aria-label={'Remove ' + (user.name || user.email)}>
                  {user.name || user.email}<X size={14} aria-hidden />
                </button>)}
              </div>
            )}
            <div className="max-h-52 overflow-y-auto rounded-lg border border-border">
              {matches.length ? (
                <ul className="divide-y divide-border">
                  {matches.map(user => (
                    <li key={user.id}>
                      <label className="flex cursor-pointer items-center gap-3 p-3 hover:bg-surface-hover has-[:checked]:bg-surface">
                        <input type="checkbox" checked={approvers.includes(user.id)} onChange={() => toggle(user.id)}
                          className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{user.name || user.email}</span>
                          <span className="text-xs text-content-secondary">{user.email}</span>
                        </span>
                        {typeof user.role === 'string' && user.role && <span className="max-w-[35%] text-xs text-content-secondary">{user.role}</span>}
                      </label>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-3 py-4 text-content-secondary">{users.length ? 'No matches. Try another name or email.' : 'No approvers are available.'}</p>}
            </div>
          </div>
          {submitterId && <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface p-3">
            <input className="mt-1" type="checkbox" checked={independent} onChange={event => {
              setIndependent(event.target.checked)
              if (event.target.checked) setApprovers(ids => ids.filter(id => id !== submitterId && id !== creatorId))
            }} />
            <span><strong>Require independent review</strong><span className="block text-xs text-content-secondary">
              Exclude the configuration creator and the person submitting this request.
            </span></span>
          </label>}
          <label className="block space-y-2 font-medium">Note for approvers (optional)
            <textarea rows={3} className="block w-full rounded-lg border border-border bg-surface-raised p-3 font-normal"
              value={comment} onChange={event => setComment(event.target.value)} placeholder="What changed and what should reviewers check?" />
          </label>
          {error && <div role="alert" className="rounded-lg bg-danger-subtle p-3 text-danger-subtle-foreground">{error}</div>}
        </fieldset>
      )}
    </Modal>
  )
}

export default ApprovalSubmissionDialog
