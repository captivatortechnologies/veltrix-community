import { brokerStatus, closeBroker, publishObservation } from './collector-broker'
import { compareDriftExport, collectorKeys } from './drift-export'

type Result = { key: string; state: 'matched' | 'changed' | 'failed'; at: string }
let observations: Result[] = []
let timer: ReturnType<typeof setInterval> | undefined
let busy = false

export function collectorRuntime() {
  return { broker: brokerStatus(), lab: observations }
}

// These fixed, isolated development probes have no database access. Never resolve a tenant incident here.
const expected: Record<string, object> = {
  'soc-users': { email: 'test@example.invalid', action: 'enable' },
  'firewall-access': { group: 'lab', host: '192.0.2.5', action: 'include' },
  'suricata-rules': { sid: 1000001, action: 'enable' },
  'zeek-config': { logType: 'dns', action: 'enable' },
  'hash-exceptions': { hash: 'a'.repeat(64), list_type: 'blocklist' },
  'terms-of-use-agreements': {
    name: 'Lab agreement', viewingBeforeAcceptanceRequired: true, perDeviceAcceptanceRequired: false,
  },
}

async function probe(key: string): Promise<Result> {
  const [appId, configTypeId] = key.split('/')
  const scope = {
    appId, configTypeId, customerId: 'localdemo', canvasId: configTypeId,
    componentId: 'probe', environmentId: 'lab', targetHostname: 'lab.invalid',
  }
  const previous = observations.find((row) => row.key === key)
  const deployment = {
    id: 'lab-' + configTypeId, completedAt: new Date(Date.now() - 60000),
    lastDriftCheckAt: previous ? new Date(previous.at) : null,
  }
  let state: Result['state'] = 'failed'
  try {
    const diffs = await compareDriftExport(scope, deployment, [{ name: 'sample', fields: expected[configTypeId] }],
      (source) => { if (source !== 'feed') throw new Error('Expected a lab feed') })
    state = diffs.length ? 'changed' : 'matched'
  } catch {
    // Report the failing adapter only. Diagnostics must not expose feed details.
  }
  return { key, state, at: new Date().toISOString() }
}

export async function runCollectorDiagnostics() {
  if (busy) return
  busy = true
  try {
    const lab = process.env.NODE_ENV === 'development' && process.env.VELTRIX_COLLECTOR_LAB === 'true'
    observations = lab ? await Promise.all(collectorKeys.map(probe)) : []
    await publishObservation(lab ? 'lab' : 'heartbeat', observations)
  } finally {
    busy = false
  }
}

export function startCollectorDiagnostics() {
  if (timer || (!process.env.VELTRIX_COLLECTOR_AMQP_URL && process.env.VELTRIX_COLLECTOR_LAB !== 'true')) return
  void runCollectorDiagnostics()
  timer = setInterval(() => void runCollectorDiagnostics(), 60000)
  timer.unref()
}

export function stopCollectorDiagnostics() {
  clearInterval(timer)
  timer = undefined
  closeBroker()
}
