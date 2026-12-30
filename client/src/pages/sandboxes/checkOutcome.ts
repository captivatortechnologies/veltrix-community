import type { RunSandboxResponse, RunnableSandboxHandler } from '../../services/sandboxApi'

type Outcome = { status: 'success' | 'issue' | 'unknown' | 'info' | 'failed'; label: string; detail: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function parseDraft(text: string) {
  if (!text.trim()) return undefined
  const value: unknown = JSON.parse(text)
  const items = Array.isArray(value) ? value : [value]
  if (!items.length || items.length > 200 || !items.every(item => isRecord(item) && Object.keys(item).length)) {
    throw new Error('Expected 1 to 200 field objects')
  }
  return { sections: items.map((fields, i) => ({ name: 'Sample ' + (i + 1), fields })) }
}

const unknown: Outcome = { status: 'unknown', label: 'Unverified', detail: 'The handler returned an incomplete result. Review the output and logs.' }

/** Runner success confirms execution only. Interpret the app result separately. */
export function checkOutcome(response: RunSandboxResponse, handler: RunnableSandboxHandler, hasDraft = false): Outcome {
  const data = response.result
  if (!response.ok || response.timedOut || response.error) {
    return { status: 'failed', label: 'Failed', detail: response.error || 'The handler could not finish.' }
  }
  if (!isRecord(data)) return unknown
  switch (handler) {
    case 'validate':
      if (data.valid === false || (Array.isArray(data.errors) && data.errors.length)) {
        return {status:'issue', label:'Invalid draft', detail:'Review the validation errors and supply sample fields for a single check.'}
      }
      if (data.valid !== true) return unknown
      return {status:'success', label:'Valid', detail:hasDraft ? 'The sample passed validation.' : 'The empty draft passed validation.'}
    case 'healthCheck': {
      const score = data.score
      const measured = typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100
      const suffix = measured ? ' · ' + Math.round(score * 10) / 10 + '%' : ''
      const failed = Array.isArray(data.checks) && data.checks.find(c => isRecord(c) && c.passed === false)
      if (data.healthy === false || failed) {
        return {status:'issue', label:'Unhealthy' + suffix, detail:typeof failed?.message === 'string' ? failed.message : 'Check the sandbox connection and target health.'}
      }
      if (data.healthy !== true || !measured || !Array.isArray(data.checks) || !data.checks.length ||
        !data.checks.every(c => isRecord(c) && c.passed === true)) return unknown
      return {status:'success', label:'Healthy' + suffix, detail:'The reported sandbox health checks passed.'}
    }
    case 'driftDetect': {
      if (!Array.isArray(data.diffs) || typeof data.hasDrift !== 'boolean' || (data.checked !== undefined && typeof data.checked !== 'boolean')) return unknown
      const incomplete = data.checked === false || data.hasDrift !== !!data.diffs.length ||
        data.diffs.some(d => !isRecord(d) || /^(reachable|readable|accessible|available)$/i.test(String(d.expected)) ||
          /^(unreachable|unreadable|list failed|read failed|connection failed|request failed|error:)/i.test(String(d.actual)))
      if (incomplete) return {status:'unknown', label:'Unverified', detail:'The live read was incomplete. Check target access and support for drift detection.'}
      if (data.hasDrift) return {status:'issue', label:'Drift detected', detail:'Compare expected and observed values in the result.'}
      if (!hasDraft) return {status:'unknown', label:'No baseline', detail:'Supply sample fields to compare a draft with the target.'}
      return {status:'success', label:'No drift reported', detail:'The handler reported no differences for this sample.'}
    }
    case 'getStatus':
      if (typeof data.deployed !== 'boolean') return unknown
      return {status:'info', label:data.deployed ? 'Deployed' : 'No deployment', detail:'Deployment history is separate from target health.'}
  }
}
