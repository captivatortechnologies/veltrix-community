import { describe, expect, it } from 'vitest'
import type { ConfigurationCanvasListItem as Canvas } from '@/components/shared/ConfigurationCanvas'
import { buildDirectory, matchesIdentity, supportsDirectory } from '../directoryModel'
import { buildRowActions } from '../configList/rowActions'

function row(id: string, entityType = 'users', user = 'auth0|1', env = 'test'): Canvas {
  const values = { user_id: user, name: 'Alex Smith', email: 'alex@example.invalid',
    state: 'present', permission_name: 'read:sample', metadata_value: 'ignored' }
  return {
    id, name: id, toolType: 'auth0', entityType, version: 2, status: 'ROLLED_BACK',
    tags: env ? [{ id, tagId: env, canvasId: id, tag: { id: env, name: env } }] : [],
    sections: [{ name: 'Profile', order: 0, fields: Object.entries(values).map(([key, value], order) =>
      ({ key, label: key, fieldType: 'text', value, order })) }],
    createdAt: '2026-01-01', updatedAt: '2026-01-02', sectionsCount: 1,
  }
}

describe('managed user directory', () => {
  it('appears only for Auth0 users', () => {
    expect(supportsDirectory('auth0','users')).toBe(true)
    expect(supportsDirectory('auth0','roles')).toBe(false)
    expect(supportsDirectory('okta-identity','users')).toBe(false)
  })
  it('groups retries by exact ID and scope, retaining every status and the latest profile', () => {
    const older = { ...row('failed'), updatedAt: '2026-01-01', status: 'DEPLOYMENT_FAILED' as const }
    const result = buildDirectory([older, row('retry'), row('stage','users','auth0|1','stage')],
      [row('a','user-permissions'), row('b','user-roles','auth0|2'), row('c','roles'),
        { ...row('d','user-roles'), toolType:'other' }])
    expect(result).toHaveLength(2)
    const test = result.find(p => p.environments.includes('test'))!
    const stage = result.find(p => p.environments.includes('stage'))!
    expect(test.profiles.map(c => c.id)).toEqual(['retry','failed'])
    expect(test.changes.map(c => c.canvas.id)).toEqual(['a'])
    expect(stage.changes).toHaveLength(0)
    expect(matchesIdentity(test, ' READ:Sample ')).toBe(true)
    expect(matchesIdentity(test, 'alex@')).toBe(true)
    expect(matchesIdentity(test, 'ignored')).toBe(false)
  })
  it('never groups by name or email, or mixes targets', () => {
    const first = { ...row('a'), targetComponentIds: ['A'] }
    const second = { ...row('b'), targetComponentIds: ['B'] }
    expect(buildDirectory([first, second, row('c','users',''),row('d','users',''),
      row('e','users','auth0|x',''),row('f','users','auth0|x','')],[])).toHaveLength(6)
  })
  it('keeps deployment prerequisites and distinguishes retries from first deploys', () => {
    const ready = buildRowActions({config:row('a'),blockedReason:null,available:new Set(['deploy','edit'])})
    expect(ready.primary).toMatchObject({label:'Redeploy',disabled:false})
    const blocked = buildRowActions({config:row('a'),blockedReason:'No connection',available:new Set(['deploy','edit'])})
    expect(blocked.primary?.id).toBe('edit')
    expect(blocked.groups.flat().find(a => a.id === 'deploy')?.disabled).toBe(true)
  })
})
