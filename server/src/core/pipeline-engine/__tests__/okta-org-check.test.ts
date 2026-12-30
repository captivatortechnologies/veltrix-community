import { compareOktaOrgs } from '../okta-org-check'
afterEach(() => jest.restoreAllMocks())
const resolve = async (c: any) => c
function fixture() {
  const db: any = {
    component: {
      findMany: async ({ where }: any) => {
        const id = where.tags.some.tagId
        return [{ id, hostname: id + '.okta.com', credentialId: id, toolId: 'okta' }]
      },
    },
    credential: {
      findFirst: async ({ where }: any) => ({
        endpoint: 'https://' + where.id + '.okta.com',
        apiToken: 'dummy-' + where.id,
      }),
    },
  }
  const read = () => compareOktaOrgs(db, 'test', 'from', 'to', resolve)
  return { db, read }
}
test('compares actual org IDs even for different component IDs', async () => {
  const { read } = fixture()
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ id: 'same' })))
  expect((await read()).shared).toBe(true)
})
test('checks distinct organizations with separate credentials and refuses redirects', async () => {
  const { read } = fixture()
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const host = new URL(String(url)).hostname.split('.')[0]
    expect(init?.redirect).toBe('error')
    expect(new Headers(init?.headers).get('Authorization')).toBe('SSWS dummy-' + host)
    return new Response(JSON.stringify({ id: 'org-' + host }))
  })
  const pair = await read()
  expect(pair.shared).toBe(false)
  expect(JSON.stringify(pair)).not.toContain('dummy')
})
test('fails closed without disclosing an upstream error', async () => {
  const { read } = fixture()
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(Error('confidential'))
  await expect(read()).rejects.toThrow('Could not verify both')
})
test('never sends credentials to an unrelated host', async () => {
  const { db, read } = fixture()
  const request = jest.spyOn(globalThis, 'fetch').mockRejectedValue(Error())
  db.credential.findFirst = async () => ({ endpoint: 'https://other.okta.com', apiToken: 'dummy' })
  await expect(read()).rejects.toThrow('credential')
  expect(request).not.toHaveBeenCalled()
})
test('a shared component without a credential for both environments is unverified', async () => {
  const { db, read } = fixture()
  db.component.findMany = async () => [{ id: 'one', hostname: 'one.okta.com', credentialId: 'test' }]
  db.credential.findFirst = async () => null
  expect(await read()).toMatchObject({ shared: true, verified: false })
})
