import { z } from 'zod'
import db from '../../db'
import { encrypt } from '../../utils/encryption'
import { community } from './edition'
import { vendors, type Vendor } from './provider'

const model = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_./:-]{0,139}$/)
  .refine((s) => !s.includes('..'))
const vendor = z.enum(vendors)
const region = z.string().regex(/^[a-z]{2}-[a-z]{3,12}-[1-9]$/)
const secret = z.string().trim().min(8).max(4096).regex(/^\S+$/).nullable().optional()
export const policyInput = z
  .object({
    limit: z.number().int().min(0).max(1000000000),
    providers: z.record(
      vendor,
      z
        .object({
          enabled: z.boolean(),
          models: z.array(model).max(50),
          region,
          key: secret,
        })
        .strict()
        .refine((p) => !p.enabled || p.models.length > 0),
    ),
  })
  .strict()
export const orgInput = z
  .object({
    enabled: z.boolean(),
    vendor,
    model: z.union([model, z.literal('')]),
    region,
    includedVendor: vendor.optional(),
    includedModel: z.union([model, z.literal('')]).optional(),
    funding: community ? z.literal('own') : z.enum(['own', 'included']),
    allApps: z.boolean(),
    apps: z.array(z.string().min(1).max(160)).max(1000),
    key: secret,
  })
  .strict()

export type Policy = z.infer<typeof policyInput>
export type Org = z.infer<typeof orgInput>
const defaults: Record<Vendor, string> = {
  openai: 'gpt-4.1-mini',
  gemini: 'gemini-helium',
  claude: 'claude-sonnet-4-6',
  bedrock: 'us.anthropic.claude-sonnet-4-6',
  huggingface: 'Qwen/Qwen3-32B',
}
const base = { enabled: false, region: 'us-east-1' }
const defaultPolicy: Policy = policyInput.parse({
  limit: 0,
  providers: Object.fromEntries(vendors.map((v) => [v, { ...base, models: [defaults[v]] }])),
})
const org: Org = { ...base, funding: 'own', vendor: 'openai', model: '', allApps: false, apps: [] }

async function read<T>(scope: string, fallback: T): Promise<T> {
  const rows = await db.$queryRaw<
    { settings: T }[]
  >`SELECT settings FROM "CopilotSettings" WHERE scope = ${scope}`
  return rows[0]?.settings ?? fallback
}
async function write(scope: string, value: Org | Policy) {
  await db.$executeRaw`INSERT INTO "CopilotSettings" (scope,settings) VALUES (${scope}, ${JSON.stringify(value)}::jsonb)
    ON CONFLICT (scope) DO UPDATE SET settings = EXCLUDED.settings`
}
export async function readPolicy() {
  const stored = await read('platform', defaultPolicy)
  // Old policies predate some vendors. Add them disabled without granting BYOK access.
  if (stored === defaultPolicy) return defaultPolicy
  return { ...stored, providers: { ...defaultPolicy.providers, ...stored.providers } }
}
// An absent policy permits organization-funded access only. A saved policy,
// including a deliberate empty allowlist, always wins. Storage errors propagate.
export const isUnconfigured = (value: Policy) => value === defaultPolicy
export const readOrg = (id: string) => read('org/' + id, org)
export function displayPolicy(value: Policy) {
  return {
    limit: value.limit,
    providers: Object.fromEntries(
      vendors.map((v) => {
        const { key, ...rest } = value.providers[v]
        return [v, { ...rest, configured: Boolean(key) }]
      }),
    ),
  }
}
export function replaceKey(key?: string | null, stored?: string | null) {
  return key === undefined ? stored : key === null ? null : encrypt(key)
}
export async function savePolicy(value: Policy) {
  const previous = await readPolicy()
  for (const v of vendors) {
    const current = value.providers[v]
    current.key = replaceKey(current.key, previous.providers[v].key)
  }
  await write('platform', value)
}
export function connection(org: Org, policy: Policy, app?: string) {
  if (!org.enabled || (app && !org.allApps && !org.apps.includes(app))) return null
  const included = org.funding === 'included'
  const vendor = included ? (org.includedVendor ?? org.vendor) : org.vendor
  const model = included ? (org.includedModel ?? org.model) : org.model
  const p = policy.providers[vendor]
  if (!community && !isUnconfigured(policy) && (!p.enabled || !p.models.includes(model))) return null
  if (included && (community || isUnconfigured(policy) || !policy.limit)) return null
  const { key, region } = included ? p : org
  return model && key ? { vendor, model, key, region, included } : null
}
export async function saveOrg(id: string, value: Org) {
  const previous = await readOrg(id)
  value.key = replaceKey(value.key, previous.vendor === value.vendor ? previous.key : null)
  if (
    value.enabled &&
    (!connection(value, await readPolicy()) || (!value.allApps && !value.apps.length))
  )
    return false
  await write('org/' + id, value)
  return true
}

// Atomically reserve the prompt upper estimate and maximum output before making a paid call.
// Scope and UTC month are pinned through settlement, including requests across midnight.
export const month = () => new Date().toISOString().slice(0, 7)
export async function usage(id: string) {
  const rows = await db.$queryRaw<
    { tokens: bigint }[]
  >`SELECT tokens FROM "CopilotUsage" WHERE "customerId" = ${id} AND month = ${month()}`
  return Number(rows[0]?.tokens ?? 0)
}
export async function reserve(id: string, period: string, hold: number, limit: number) {
  if (hold > limit) return false
  const written =
    await db.$executeRaw`INSERT INTO "CopilotUsage" ("customerId", month, tokens) VALUES (${id}, ${period}, ${hold})
    ON CONFLICT ("customerId", month) DO UPDATE SET tokens = "CopilotUsage".tokens + EXCLUDED.tokens
    WHERE "CopilotUsage".tokens + EXCLUDED.tokens <= ${limit}`
  return written === 1
}
export async function settle(id: string, period: string, hold: number, used: number) {
  await db.$executeRaw`UPDATE "CopilotUsage" SET tokens = tokens + ${used - hold} WHERE "customerId" = ${id} AND month = ${period}`
}
