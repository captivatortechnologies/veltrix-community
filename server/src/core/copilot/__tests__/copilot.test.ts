import { historicalDiff } from '../context'
import { community } from '../edition'
import { answer, vendors } from '../provider'
import {
  connection,
  readPolicy,
  displayPolicy,
  orgInput,
  policyInput,
  replaceKey,
  reserve,
  type Org,
} from '../settings'
import { decrypt } from '../../../utils/encryption'
import db from '../../../db'

jest.mock('../../../db', () => ({ $executeRaw: jest.fn() }))
const policy = policyInput.parse({
  limit: 40000,
  providers: Object.fromEntries(
    vendors.map((vendor) => [
      vendor,
      {
        enabled: vendor === 'openai',
        models: ['example-model'],
        key: 'platform-example',
        region: 'us-west-2',
      },
    ]),
  ),
})
const org: Org = {
  enabled: true,
  allApps: false,
  apps: ['okta-identity'],
  vendor: 'openai',
  model: 'example-model',
  region: 'us-east-1',
  key: 'org-example',
  funding: 'own',
}

describe('Copilot policy', () => {
  it('upgrades saved policies with Gemini disabled and preserves existing provider choices', async () => {
    const providers = { ...policy.providers }
    Reflect.deleteProperty(providers, 'gemini')
    Object.assign(db, { $queryRaw: jest.fn().mockResolvedValue([{ settings: { ...policy, providers } }]) })
    const upgraded = await readPolicy()
    expect(upgraded.providers.openai).toEqual(policy.providers.openai)
    expect(displayPolicy(upgraded).providers.gemini).toMatchObject({ enabled: false, configured: false })
    const own = { ...org, vendor: 'gemini' as const, model: 'gemini-helium' }
    expect(Boolean(connection(own, upgraded))).toBe(community)
    upgraded.providers.gemini = { ...upgraded.providers.gemini, enabled: true, key: 'platform-example' }
    expect(connection(own, upgraded)?.key).toBe('org-example')
    expect(connection({ ...own, funding: 'included' }, upgraded)?.key).toBe(
      community ? undefined : 'platform-example',
    )
  })

  it('keeps credentials private and binds funding to the edition', () => {
    const included = { ...org, funding: 'included' as const }
    expect(orgInput.safeParse(included).success).toBe(!community)
    expect(connection(included, policy)?.key).toBe(community ? undefined : 'platform-example')
    expect(connection(included, { ...policy, limit: 0 })).toBeNull()
    expect(connection(org, policy)?.key).toBe('org-example')
    expect(JSON.stringify(displayPolicy(policy))).not.toContain('platform-example')
    const sealed = replaceKey('test-only-fake-value')
    expect(sealed).not.toBe('test-only-fake-value')
    expect(decrypt(sealed!)).toBe('test-only-fake-value')
    expect(replaceKey(undefined, sealed)).toBe(sealed)
    expect(replaceKey(null, sealed)).toBeNull()
  })
  it('enforces current and future app access and provider restrictions', () => {
    expect(connection(org, policy, 'another-app')).toBeNull()
    expect(connection({ ...org, allApps: true }, policy, 'future-app')).toBeTruthy()
    expect(connection({ ...org, enabled: false }, policy)).toBeNull()
    expect(connection({ ...org, key: null }, policy)).toBeNull()
    expect(Boolean(connection({ ...org, vendor: 'claude' }, policy))).toBe(community)
    expect(Boolean(connection({ ...org, model: 'unlisted' }, policy))).toBe(community)
    expect(orgInput.safeParse({ ...org, region: 'example.com/path' }).success).toBe(false)
    expect(orgInput.safeParse({ ...org, endpoint: 'http://localhost' }).success).toBe(false)
  })
  it('refuses oversized reservations and conflicts', async () => {
    const write = db.$executeRaw as jest.Mock
    expect(await reserve('tenant', '2026-12', 1001, 1000)).toBe(false)
    expect(write).not.toHaveBeenCalled()
    write.mockResolvedValueOnce(0).mockResolvedValueOnce(1)
    expect(await reserve('tenant', '2026-12', 500, 1000)).toBe(false)
    expect(await reserve('tenant', '2026-12', 500, 1000)).toBe(true)
  })
  it('computes changes without sending secrets or arbitrary values', () => {
    const result = historicalDiff({
      oldValue: { 'private name': { enabled: true, token: 'private token' } },
      newValue: {
        'private name': {
          enabled: false,
          uri: 'private url',
          authHeaderValue: 'private header',
          payload: { password: 'private data' },
          status: 'INACTIVE',
          members: ['private member'],
        },
      },
    })
    expect(JSON.stringify(result)).not.toMatch(/private|authHeader|token/)
    expect(result.fields).toContainEqual(
      expect.objectContaining({ field: 'enabled', from: true, to: false }),
    )
    expect(result.fields).toContainEqual(expect.objectContaining({ field: 'status', to: 'INACTIVE' }))
    expect(result.fields).toContainEqual(expect.objectContaining({ field: 'members', to: '1 item' }))
  })
})

describe('provider contracts', () => {
  afterEach(() => jest.restoreAllMocks())
  it.each(vendors)('sends text only and counts usage for %s', async (vendor) => {
    const data =
      vendor === 'claude'
        ? { content: [{ text: 'summary' }], usage: { input_tokens: 15, output_tokens: 5 } }
        : vendor === 'bedrock'
          ? { output: { message: { content: [{ text: 'summary' }] } }, usage: { totalTokens: 20 } }
          : { choices: [{ message: { content: 'summary' } }], usage: { total_tokens: 20 } }
    const send = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(data)))
    expect(await answer({ vendor, key: 'fake', model: 'model', region: 'us-east-1' }, 'review')).toEqual(
      { text: 'summary', tokens: 20 },
    )
    const [url, request] = send.mock.calls[0]
    expect(new URL(String(url)).hostname).toBe(
      {
        openai: 'api.openai.com',
        gemini: 'generativelanguage.googleapis.com',
        claude: 'api.anthropic.com',
        bedrock: 'bedrock-runtime.us-east-1.amazonaws.com',
        huggingface: 'router.huggingface.co',
      }[vendor],
    )
    if (vendor === 'gemini') {
      expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
      expect(request?.headers).toMatchObject({ Authorization: 'Bearer fake' })
      expect(JSON.parse(String(request?.body))).toMatchObject({
        model: 'model',
        max_tokens: 800,
        messages: [{ role: 'system' }, { role: 'user', content: 'review' }],
      })
    }
    expect(request?.redirect).toBe('error')
    expect(request?.body).not.toContain('fake')
    expect(request?.body).toContain('review')
  })
  it('suppresses upstream error bodies', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('private provider response', { status: 403 }))
    await expect(
      answer({ vendor: 'openai', key: 'fake', model: 'model', region: 'us-east-1' }, 'review'),
    ).rejects.toThrow('Provider rejected request')
  })
})

describe('Organization keys without platform funding', () => {
  it('allows own keys when no policy exists and honors an explicit denial', async () => {
    Object.assign(db, { $queryRaw: jest.fn().mockResolvedValue([]) })
    const missing = await readPolicy()
    expect(connection(org, missing)?.key).toBe(org.key)
    expect(connection({ ...org, funding: 'included' }, missing)).toBeNull()
    const disabled = {
      ...missing,
      providers: {
        ...missing.providers,
        openai: { ...missing.providers.openai, enabled: false, models: [org.model] },
      },
    }
    expect(Boolean(connection(org, disabled))).toBe(community)
  })
})

it('does not pass uppercase free text through enum-shaped fields', () => {
  const diff = historicalDiff({
    newValue: { item: { type: 'SENSITIVE_TEST_EXCLUDED', state: 'INACTIVE' } },
  })
  expect(JSON.stringify(diff)).not.toContain('SENSITIVE_TEST_EXCLUDED')
  expect(diff.fields[1].to).toBe('INACTIVE')
})

it('switches to a different included vendor without replacing the organization key', () => {
  const both = {
    ...policy,
    providers: {
      ...policy.providers,
      claude: {
        ...policy.providers.claude,
        enabled: true,
        models: ['platform-model'],
        key: 'funded-key',
      },
    },
  }
  const configured = { ...org, includedVendor: 'claude' as const, includedModel: 'platform-model' }
  expect(connection(configured, both)).toMatchObject({
    vendor: 'openai',
    key: 'org-example',
    included: false,
  })
  const selected = connection({ ...configured, funding: 'included' }, both)
  if (community) expect(selected).toBeNull()
  else
    expect(selected).toMatchObject({
      vendor: 'claude',
      model: 'platform-model',
      key: 'funded-key',
      included: true,
    })
  expect(connection({ ...configured, funding: 'included' }, policy)).toBeNull()
})
