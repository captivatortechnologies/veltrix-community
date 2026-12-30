import prisma from '../../db'
import { resolveAppCredential } from '../../module/okta-connector/renewal'
import type { ComponentRef, CredentialRef } from './types'

export interface ResolvedConnection {
  component: ComponentRef | null
  credential: CredentialRef | null
}

/**
 * Resolve the deploy target (component) + decrypted credential for a config
 * type, mirroring the deploy path (DeploymentOrchestrator.getTargetComponents +
 * getComponentAccess) so the Validate step and the /config-options endpoint see
 * the same connection the deploy will use. Environment-independent, exactly like
 * deploy (which filters components only by customer + the config type's
 * componentTypes). Best-effort: returns nulls when nothing is registered, so
 * callers degrade gracefully (validate stays static; the picker reports "save a
 * connection first").
 */
export async function resolveConnectionForConfigType(
  customerId: string,
  appId: string,
  configTypeId: string,
  opts: { environmentId?:string } = {},
): Promise<ResolvedConnection> {
  const app = await prisma.app.findUnique({ where: { appId } })
  const ct = app
    ? await prisma.appConfigurationType.findFirst({ where: { appId: app.id, configTypeId } })
    : null

  const components = await prisma.component.findMany({
    take: 2,
    where: {
      customerId,
      ...(appId==='okta-identity'?{AND:[{type:{has:'okta-org'}}],...(opts.environmentId?{tags:{some:{tagId:opts.environmentId}}}:{})}:{}),
      ...(ct?.componentTypes?.length ? { type: { hasSome: ct.componentTypes } } : {}),
    },
  })
  if (appId === 'okta-identity' && components.length>1) throw Error('Choose a single Okta organization.')
  const component=components[0]
  if (!component) return { component: null, credential: null }

  const raw = component.credentialId
    ? await prisma.credential.findFirst({ where: { id: component.credentialId, customerId } })
    : await prisma.credential.findFirst({ where: { toolId: component.toolId, customerId } })
  const decrypted = raw ? await resolveAppCredential(raw) : null

  const componentRef: ComponentRef = {
    id: component.id,
    hostname: component.hostname,
    port: component.port,
    type: component.type,
    toolId: component.toolId,
  }
  const credential: CredentialRef | null = decrypted
    ? {
        id: decrypted.id,
        name: decrypted.name,
        username: decrypted.username ?? '',
        password: decrypted.password ?? '',
        apiToken: decrypted.apiToken ?? null,
        certificate: decrypted.certificate ?? null,
      }
    : null

  return { component: componentRef, credential }
}
