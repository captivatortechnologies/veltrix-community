import { rejectInlineClientSecrets } from '../rejectInlineClientSecrets'
const check = (value: unknown) =>
  rejectInlineClientSecrets('okta-identity', 'apps', [{ fields: [{ value }] }])
it('rejects client secrets in structured and stringified canvas data', () => {
  const data = { oauthClient: { client_secret: 'synthetic' } }
  expect(() => check(data)).toThrow()
  expect(() => check(JSON.stringify(data))).toThrow()
  expect(() => check({ privateKey: 'synthetic' })).toThrow()
  expect(() => check({ oauthClient: { token_endpoint_auth_method: 'client_secret_basic' } })).not.toThrow()
})
