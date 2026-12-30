import type { FastifyInstance } from 'fastify'
import { hasPermission, verifyToken } from '../../middlewares/authMiddleware'
import { hasAppPermission } from '../../core/app-engine/app-route-registrar'
import { loadRelationships } from '../../core/pipeline-engine/relationships'
import { resolveAppCredential } from './renewal'
import prisma from '../../db'

const appId = 'okta-identity'
const paths: Record<string, string> = {
  groups: 'groups',
  users: 'users',
  apps: 'apps',
  'group-rules': 'groups/rules',
  'user-types': 'meta/types/user',
  'authorization-servers': 'authorizationServers',
  'network-zones': 'zones',
  'trusted-origins': 'trustedOrigins',
  'app-user-assignments': 'apps/:id/users',
  'app-group-assignments': 'apps/:id/groups',
  'app-policies': 'policies?type=ACCESS_POLICY',
  'routing-rules': 'policies/:id/rules',
  'routing-policies': 'policies?type=IDP_DISCOVERY',
  enrollment: 'policies?type=PROFILE_ENROLLMENT',
  grants: 'apps/:id/grants',
  secrets: 'apps/:id/credentials/secrets',
  'group-push': 'apps/:id/group-push/mappings',
  provisioning: 'apps/:id/connections/default',
  'email-templates': 'brands/:id/templates/email',
  brands: 'brands',
  organization: 'org',
  devices: 'devices',
  'api-tokens': 'api-tokens',
  'admin-roles': 'users/:id/roles',
  realms: 'realms',
  campaigns: '/governance/api/v1/campaigns',
  requests: '/governance/api/v2/requests',
  entitlements:
    '/governance/api/v1/entitlements?filter=parent.externalId%20eq%20%22:id%22%20AND%20parent.type%20eq%20%22APPLICATION%22',
}
type Obj = Record<string, unknown>
const object = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const str = (v: unknown) => (typeof v === 'string' ? v : '')
// Only allowlisted fields can leave the server. Do not forward vendor payloads,
// credential values, device serials, signed URLs, error bodies or token previews.
export function inventoryRow(kind: string, row: Obj) {
  const profile = object(row.profile),
    id = str(row.id) || str(row.name) || str(row.kid)
  const label =
    [
      row.label,
      row.name,
      profile.name,
      profile.login,
      profile.displayName,
      row.scopeId,
      row.orgName,
      row.type,
      row.kid,
      id,
    ]
      .map(str)
      .find(Boolean) || 'Default'
  const status = str(row.status) || str(row.lifecycleStatus) || str(row.scope) || str(row.type)
  let seed: Obj | undefined
  if (kind === 'groups' && row.type === 'OKTA_GROUP' && str(profile.name) && id)
    seed = {
      name: str(profile.name),
      description: str(profile.description),
      manageMembership: false,
      memberUserIds: [],
    }
  if (
    kind === 'users' &&
    ['STAGED', 'ACTIVE', 'SUSPENDED'].includes(status) &&
    id &&
    str(profile.login) &&
    str(profile.email)
  )
    seed = {
      login: str(profile.login),
      email: str(profile.email),
      firstName: str(profile.firstName),
      lastName: str(profile.lastName),
      status,
      sendActivationEmail: false,
    }
  if (kind === 'user-types' && str(row.name) && row.default === false && id)
    seed = { name: str(row.name), displayName: str(row.displayName), description: str(row.description) }
  if (kind === 'group-push' && status === 'INACTIVE' && str(row.sourceGroupId) && str(row.targetGroupId))
    seed = { sourceGroupId: str(row.sourceGroupId), targetGroupId: str(row.targetGroupId) }
  if (kind === 'app-group-assignments' && /^00g[\w-]+$/.test(id) && !Object.keys(profile).length)
    seed = { groupId: id, priority: typeof row.priority === 'number' ? row.priority : undefined }
  if (kind === 'grants' && /^okta\.[\w.]+\.read$/.test(str(row.scopeId)) && id)
    seed = { scopeId: row.scopeId }
  if (
    kind === 'authorization-servers' &&
    id &&
    id !== 'default' &&
    str(row.name).toLowerCase() !== 'default' &&
    Array.isArray(row.audiences) &&
    row.audiences.every((v) => typeof v === 'string') &&
    status === 'INACTIVE'
  )
    seed = {
      name: str(row.name),
      description: str(row.description),
      issuerMode: str(row.issuerMode),
      audiences: row.audiences,
      status,
    }
  if (kind === 'group-rules' && status === 'INACTIVE' && row.type === 'group_rule' && id) {
    const condition = object(row.conditions)
    const expression = str(object(condition.expression).value)
    const groups = object(object(row.actions).assignUserToGroups).groupIds
    const exclusions = Object.values(object(condition.people)).some((entry) =>
      Object.values(object(entry)).some((a) => !Array.isArray(a) || a.length),
    )
    if (
      !exclusions &&
      expression &&
      Array.isArray(groups) &&
      groups.length &&
      groups.every((g) => typeof g === 'string')
    )
      seed = { name: str(row.name), expression, groupIds: groups, status }
  }
  if (kind === 'app-user-assignments' && row.scope === 'USER' && id) seed = { userId: id }
  return { id, label, status, seed }
}
export function registerInventory(server: FastifyInstance) {
  server.get<{ Querystring: { environmentId: string; kind: string; parentId?: string } }>(
    '/okta-identity/inventory',
    {
      preHandler: [verifyToken, hasPermission('apps', 'write'), hasPermission('credential', 'read')],
      handler: async (req, reply) => {
        const { environmentId, kind, parentId } = req.query
        const customerId = req.user?.customerId
        if (!customerId) return reply.code(401).send({ error: 'Sign in first.' })
        if (
          !environmentId ||
          typeof environmentId !== 'string' ||
          typeof kind !== 'string' ||
          !Object.prototype.hasOwnProperty.call(paths, kind)
        )
          return reply.code(400).send({ error: 'Select an environment and inventory type.' })
        let path = paths[kind]
        if (path.includes(':id')) {
          if (typeof parentId !== 'string' || !/^[-_a-zA-Z0-9]{3,100}$/.test(parentId))
            return reply.code(400).send({ error: 'Choose a valid parent ID.' })
          path = path.replace(':id', parentId)
        }
        const install = await prisma.appInstallation.findFirst({
          where: { customerId, enabled: true, app: { appId } },
          select: { appId: true, app: { select: { name: true } } },
        })
        if (!install) return reply.code(404).send({ error: 'Okta is unavailable.' })
        await hasAppPermission(install.appId, 'configuration-canvas', 'write')(req, reply)
        if (reply.sent) return
        const targets = await prisma.component.findMany({
          where: {
            customerId,
            type: { has: 'okta-org' },
            tags: { some: { tagId: environmentId, tag: { customerId } } },
            tool: { name: install.app.name },
          },
          take: 2,
        })
        const component = targets[0]
        if (targets.length !== 1 || !component.credentialId)
          return reply
            .code(409)
            .send({ error: 'Select an environment with exactly one connected Okta organization.' })
        const issuer = 'https://' + component.hostname
        if (!/^https:\/\/[a-z0-9-]+\.(okta|oktapreview|okta-emea)\.com$/.test(issuer))
          return reply.code(400).send({ error: 'Use the canonical Okta org domain.' })
        const raw = await prisma.credential.findFirst({
          where: {
            id: component.credentialId,
            customerId,
            toolId: component.toolId,
            tags: { some: { tagId: environmentId } },
          },
        })
        if (!raw || raw.endpoint?.replace(/\/$/, '') !== issuer)
          return reply
            .code(409)
            .send({ error: 'The connection must match the selected environment and org.' })
        try {
          const c = await resolveAppCredential(raw)
          const token = c.apiToken || c.password
          let authorization = 'SSWS ' + token
          if (token.startsWith('okta-oauth:')) {
            const [, host, expiry, access] = token.split(':')
            if (host !== component.hostname || !(Number(expiry) > Date.now()) || !access) throw Error()
            authorization = 'Bearer ' + access
          } else if (!token || /\s/.test(token)) throw Error()
          const url = new URL((path.startsWith('/') ? '' : '/api/v1/') + path, issuer)
          const records: Obj[] = []
          let next: URL | undefined = url
          const signal = AbortSignal.timeout(20000)
          for (let page = 0; next && page < 10; page++) {
            const response: Response = await fetch(next, {
              redirect: 'error',
              signal,
              headers: { Authorization: authorization, Accept: 'application/json' },
            })
            if (!response.ok)
              return reply
                .code(502)
                .send({
                  error:
                    'Okta returned ' + response.status + '. Check licensing, parent ID and read permissions.',
                })
            const body = (await response.json()) as unknown
            const list = Array.isArray(body) ? body : (object(body).data ?? object(body).secrets ?? [body])
            if (!Array.isArray(list)) throw Error()
            records.push(...list.map(object))
            const href = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/i)?.[1]
            next = href ? new URL(href, issuer) : undefined
            if (
              next &&
              (next.origin !== issuer || next.pathname !== url.pathname || next.username || next.password)
            )
              throw Error()
          }
          const { bindings, graph } = await loadRelationships(prisma, customerId, appId, environmentId)
          const ids = new Set(
            graph.nodes.filter((n) => n.type === kind).flatMap((n) => [...(bindings.get(n.id) ?? [])]),
          )
          const entityType = kind === 'grants' ? 'app-scope-grants' : kind
          const identity: Record<string, string> = {
            'group-push': 'sourceGroupId',
            'app-group-assignments': 'groupId',
            'group-rules': 'name',
            'authorization-servers': 'name',
            grants: 'scopeId',
            groups: 'name',
            users: 'login',
            'user-types': 'name',
            'app-user-assignments': 'userId',
          }
          const saved = await prisma.configurationCanvas.findMany({
            where: { customerId, toolType: appId, entityType, tags: { some: { tagId: environmentId } } },
            select: { sections: { select: { fields: { select: { key: true, value: true } } } } },
          })
          const keys = new Set(
            saved.flatMap((r) =>
              r.sections.map((s) => {
                const f = Object.fromEntries(s.fields.map((v) => [v.key, v.value]))
                return parentId && f.appId !== parentId ? '' : str(f[identity[kind]]).toLowerCase()
              }),
            ),
          )
          const items = records.map((r) => {
            const item = inventoryRow(kind, r)
            const saved =
              ids.has(item.id) || !!(item.seed && keys.has(str(item.seed[identity[kind]]).toLowerCase()))
            if (kind === 'grants' && r.issuer !== issuer) item.seed = undefined
            if (item.seed && parentId) item.seed.appId = parentId
            return { ...item, saved, seed: saved ? undefined : item.seed }
          })
          reply.header('Cache-Control', 'no-store')
          return { items, partial: !!next, componentId: component.id }
        } catch {
          return reply
            .code(502)
            .send({ error: 'Could not verify Okta inventory. Check the connection and retry.' })
        }
      },
    },
  )
}
