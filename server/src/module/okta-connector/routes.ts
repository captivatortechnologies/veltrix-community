import { encodeToken, allowsRenewal } from './tokens'
import { createHash, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import prisma from '../../db'
import { hasPermission, verifyToken } from '../../middlewares/authMiddleware'
import { resolvePermissionSnapshotForUser, snapshotGrants } from '../../lib/permissions'
import { credentialService } from '../credential/credential.service'
import { consumeOAuthState, createOAuthFlowState } from '../oauth/oauth-state.store'

const appId = 'okta-identity'
const provider = 'oauth2-auth-code'
const stateType = 'okta-connection-pkce'
const route = '/' + appId + '/connections/onboard'
const callbackPath = '/api/apps' + route + '/callback'
const cookieName = (state: string) => 'vx_okta_pkce_' + sha(state).slice(0, 24)
const sha = (input: string) => createHash('sha256').update(input).digest('base64url')

function registration() {
  const client = process.env.OKTA_CONNECTOR_CLIENT_ID?.trim()
  const issuer = process.env.OKTA_CONNECTOR_ISSUER?.trim().toLowerCase().replace(/\/$/, '')
  const redirect = process.env.OKTA_CONNECTOR_REDIRECT_URI?.trim()
  if (
    !client ||
    !issuer ||
    !redirect ||
    !/^https:\/\/[a-z0-9-]+\.(?:okta|oktapreview|okta-emea)\.com$/.test(issuer)
  )
    return
  let url: URL
  try {
    url = new URL(redirect)
  } catch {
    return
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    return
  if (url.pathname !== callbackPath || url.search || url.hash || url.username || url.password) return
  const scopes = [
    ...new Set(['okta.orgs.read', ...(process.env.OKTA_CONNECTOR_SCOPES || '').split(/\s+/).filter(Boolean)]),
  ]
  if (scopes.some((s) => !/^okta\.[\w.]+\.(read|manage)$/.test(s))) return
  return {
    issuer,
    client,
    redirect,
    origin: url.origin,
    secure: url.protocol === 'https:',
    scope: scopes.join(' '),
    autoRefresh: allowsRenewal(scopes.join(' ')),
  }
}

async function target(customerId: string, environmentId: string) {
  const [installation, tag] = await Promise.all([
    prisma.appInstallation.findFirst({
      where: { customerId, enabled: true, app: { appId } },
      select: { app: { select: { name: true } } },
    }),
    prisma.tag.findFirst({ where: { id: environmentId, customerId }, select: { id: true } }),
  ])
  if (!installation || !tag) return
  return prisma.tool.findFirst({ where: { name: installation.app.name }, select: { id: true } })
}

// Repeating consent for a read-only connection renews only its OAuth token.
// Matching the name alone must never replace a manual or deployment credential.
async function renewalTarget(
  customerId: string,
  toolId: string,
  environmentId: string,
  name: string,
  reg: NonNullable<ReturnType<typeof registration>>,
) {
  const matches = await prisma.credential.findMany({
    where: { customerId, toolId, name, tags: { some: { tagId: environmentId } } },
    select: { id: true, components: { select: { id: true }, take: 1 } },
    take: 2,
  })
  if (matches.length === 0) return null
  if (matches.length !== 1 || matches[0].components.length || reg.scope !== 'okta.orgs.read') return false
  const current = await credentialService.getCredentialById(matches[0].id, customerId)
  if (
    current?.type !== 'TOKEN' ||
    current.username !== reg.client ||
    current.endpoint !== reg.issuer ||
    current.tags?.length !== 1 ||
    current.tags[0].id !== environmentId ||
    !current.apiToken?.startsWith('okta-oauth:' + new URL(reg.issuer).hostname + ':')
  )
    return false
  return current.id
}

// Single-org connector for self-hosted deployments. Only trusted server settings
// determine the issuer, callback, client and scopes. No client secret is needed.
export async function oktaConnectionRoutes(server: FastifyInstance) {
  server.post(
    route + '/start',
    {
      preHandler: [verifyToken, hasPermission('apps', 'write')],
    },
    async (req, reply) => {
      const reg = registration()
      if (!reg)
        return reply.code(409).send({
          error:
            'Configure the Okta OAuth client, issuer and callback on this server or use Add connection with an API token.',
        })
      const {
        provider: selected,
        environmentId,
        connectionName,
        settings,
      } = (req.body ?? {}) as {
        provider?: unknown
        environmentId?: unknown
        connectionName?: unknown
        settings?: { okta_org?: unknown }
      }
      const user = req.user
      if (!user?.customerId || !user.id) return reply.code(401).send()
      if (
        selected !== provider ||
        typeof environmentId !== 'string' ||
        !environmentId ||
        typeof connectionName !== 'string' ||
        !connectionName.trim() ||
        connectionName.length > 128 ||
        typeof settings?.okta_org !== 'string' ||
        settings.okta_org
          .trim()
          .toLowerCase()
          .replace(/^https:\/\//, '')
          .replace(/\/$/, '') !== new URL(reg.issuer).hostname
      ) {
        return reply
          .code(400)
          .send({ error: 'Enter the registered Okta org domain, a connection name and an environment.' })
      }
      const tool = await target(user.customerId, environmentId)
      if (!tool) return reply.code(404).send({ error: 'App or environment unavailable.' })
      const renewId = await renewalTarget(user.customerId, tool.id, environmentId, connectionName.trim(), reg)
      if (renewId === false)
        return reply.code(409).send({ error: 'Choose a different name to preserve the existing connection.' })
      if (
        renewId &&
        !snapshotGrants(await resolvePermissionSnapshotForUser(user.id), 'credential', 'write')
      ) {
        return reply
          .code(403)
          .send({ error: 'Renewing a connection requires permission to edit credentials.' })
      }
      const verifier = randomBytes(48).toString('base64url')
      const challenge = sha(verifier)
      const { state } = await createOAuthFlowState(stateType, user.customerId, {
        userId: user.id,
        environmentId,
        name: connectionName.trim(),
        renewId,
        challenge,
        binding: sha(JSON.stringify(reg)),
      })
      reply.setCookie(cookieName(state), verifier, {
        httpOnly: true,
        sameSite: 'lax',
        secure: reg.secure,
        maxAge: 600,
        path: callbackPath,
      })
      const query = new URLSearchParams({
        client_id: reg.client,
        redirect_uri: reg.redirect,
        response_type: 'code',
        scope: reg.autoRefresh ? reg.scope + ' offline_access' : reg.scope,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })
      return reply
        .header('Cache-Control', 'no-store')
        .send({ provider, authorizeUrl: reg.issuer + '/oauth2/v1/authorize?' + query })
    },
  )

  server.get(route + '/callback', { logLevel: 'silent' }, async (req, reply) => {
    const reg = registration()
    if (!reg) return reply.code(409).send({ error: 'Okta OAuth is not configured.' })
    reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
    const finish = (values: Record<string, string>) =>
      reply.redirect(reg.origin + '/apps/' + appId + '/connections?' + new URLSearchParams(values))
    const fail = (reason: string) => finish({ onboarded: 'error', reason })
    const { state, code, error } = req.query as Record<string, unknown>
    if (typeof state !== 'string' || !state) return fail('Restart Okta sign-in in the same browser.')
    const verifier = req.cookies[cookieName(state)]
    if (!verifier) return fail('Restart Okta sign-in in the same browser.')
    const record = await consumeOAuthState(state, stateType)
    const data = record?.metadata
    const customerId = record?.customerId
    if (
      !data ||
      !customerId ||
      data.challenge !== sha(verifier) ||
      data.binding !== sha(JSON.stringify(reg)) ||
      typeof data.userId !== 'string' ||
      typeof data.environmentId !== 'string' ||
      typeof data.name !== 'string'
    ) {
      return fail('Okta session expired or already used. Start again.')
    }
    reply.clearCookie(cookieName(state), {
      path: callbackPath,
      secure: reg.secure,
      sameSite: 'lax',
      httpOnly: true,
    })
    if (error || typeof code !== 'string' || !code) return fail('Okta consent was not completed.')
    try {
      const owner = await prisma.user.findFirst({
        where: { id: data.userId, customerId, isActive: true },
        select: { id: true },
      })
      const tool = await target(customerId, data.environmentId)
      if (
        !owner ||
        !tool ||
        !snapshotGrants(await resolvePermissionSnapshotForUser(owner.id), 'apps', 'write')
      ) {
        return fail('Connection permission or environment changed.')
      }
      const renewId = await renewalTarget(customerId, tool.id, data.environmentId, data.name, reg)
      if (
        renewId === false ||
        renewId !== data.renewId ||
        (renewId && !snapshotGrants(await resolvePermissionSnapshotForUser(owner.id), 'credential', 'write'))
      ) {
        return fail('The connection or your permissions changed. Restart Okta sign-in.')
      }
      const response = await fetch(reg.issuer + '/oauth2/v1/token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: reg.client,
          redirect_uri: reg.redirect,
          code,
          code_verifier: verifier,
          grant_type: 'authorization_code',
        }),
      })
      if (!response.ok) return fail('Okta could not exchange the authorization code.')
      const token = (await response.json()) as { access_token?: string }
      const apiToken = encodeToken(
        token,
        {
          issuer: reg.issuer,
          client: reg.client,
          scope: reg.scope,
          customerId,
          toolId: tool.id,
        },
        reg.autoRefresh,
      )
      if (!apiToken)
        return fail(
          reg.autoRefresh
            ? 'Okta did not grant renewal. Check the Refresh Token grant and reconnect.'
            : 'Okta did not grant the required access.',
        )
      const org = await fetch(reg.issuer + '/api/v1/org', {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Bearer ' + token.access_token, Accept: 'application/json' },
      })
      if (!org.ok || !((await org.json()) as { id?: string }).id?.trim())
        return fail('Okta organization verification failed.')
      const connection = renewId
        ? await credentialService.updateCredential(renewId, { apiToken }, customerId)
        : await credentialService.createCredential({
            customerId,
            name: data.name,
            type: 'TOKEN',
            password: '',
            username: reg.client,
            apiToken,
            toolId: tool.id,
            endpoint: reg.issuer,
            tagIds: [data.environmentId],
          })
      // The SDK uses connectionId to register or replace a deployment target.
      // A read-only verification must leave the existing deploy credential alone.
      if (!reg.scope.split(' ').some((scope) => scope.endsWith('.manage'))) {
        return finish({
          onboarded: 'ok',
          provider,
          access: 'read-only',
          ...(reg.autoRefresh ? { autoRefresh: 'yes' } : {}),
          ...(renewId ? { renewed: 'yes' } : {}),
        })
      }
      return finish({ onboarded: 'ok', provider, connectionId: connection.id })
    } catch {
      return fail('Could not verify or save the Okta connection. Please retry.')
    }
  })
}
