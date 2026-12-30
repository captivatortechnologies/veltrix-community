import { connect, type ConfirmChannel } from 'amqplib'

const queue = 'veltrix.drift.observations'
let current: Promise<ConfirmChannel> | undefined
let last: { at: string; confirmed: boolean } | undefined
let dispose: (() => void) | undefined

export function brokerStatus() {
  const configured = !!process.env.VELTRIX_COLLECTOR_AMQP_URL
  const fresh = last && Date.now() - Date.parse(last.at) < 125000
  return {
    state: !configured ? 'off' : !last ? 'starting' : !fresh ? 'stale' :
      last.confirmed && current ? 'confirmed' : 'unavailable',
    at: last?.at ?? null,
  }
}

function channel(url: string) {
  if (current) return current
  const connection = connect(url, { timeout: 5000 })
  const pending: Promise<ConfirmChannel> = connection.then(async (conn) => {
    if (current !== pending) {
      await conn.close().catch(() => {})
      throw new Error('Connection superseded')
    }
    const reset = () => {
      if (current !== pending) return
      current = undefined
      dispose = undefined
      void conn.close().catch(() => {})
    }
    conn.on('error', reset)
    conn.on('close', reset)
    dispose = reset
    const ch = await conn.createConfirmChannel()
    ch.on('error', reset)
    ch.on('close', reset)
    await ch.assertQueue(queue, {
      durable: true,
      arguments: { 'x-message-ttl': 3600000, 'x-max-length': 10000 },
    })
    return ch
  })
  current = pending
  return pending
}

// Independent of the incident transaction. Never send profiles, credentials, identities or values.
export async function publishObservation(
  kind: 'heartbeat' | 'lab' | 'target',
  checks: { key: string; state: 'matched' | 'changed' | 'failed' }[],
) {
  const url = process.env.VELTRIX_COLLECTOR_AMQP_URL
  if (!url) return
  const pending = channel(url)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const body = Buffer.from(JSON.stringify({
      kind, at: new Date().toISOString(), checks: checks.map(({ key, state }) => ({ key, state })),
    }))
    await Promise.race([
      pending.then((ch) => new Promise<void>((resolve, reject) => {
        if (current !== pending) return reject(new Error('Channel closed'))
        ch.sendToQueue(queue, body, { persistent: true, contentType: 'application/json' },
          (err) => err ? reject(err) : resolve())
      })),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Confirmation timed out')), 8000)
      }),
    ])
    last = { at: new Date().toISOString(), confirmed: true }
  } catch {
    if (current === pending) closeBroker()
    last = { at: new Date().toISOString(), confirmed: false }
  } finally {
    clearTimeout(timer)
  }
}

export function closeBroker() {
  dispose?.()
  current = undefined
}
