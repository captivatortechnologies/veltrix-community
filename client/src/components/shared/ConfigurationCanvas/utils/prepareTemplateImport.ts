import type { ConfigField, ConfigSection } from '../types'

interface ImportRules {
  createItem: (seed?: Record<string, unknown>) => ConfigSection
  minItems: number
  maxItems?: number
  repeatable: boolean
}

function compatible(field: ConfigField): boolean {
  const value = field.value
  if (value == null || value === '') return true
  switch (field.type) {
    case 'checkbox': return typeof value === 'boolean'
    case 'number': return typeof value === 'number' || typeof value === 'string'
    case 'tags':
    case 'multiselect':
    case 'remote-multiselect':
      return Array.isArray(value) && value.every(item => typeof item === 'string')
    case 'keyvalue':
      return Array.isArray(value) && value.every(row => typeof row?.key === 'string' && typeof row.value === 'string')
    case 'files':
      return Array.isArray(value) && value.every(row => typeof row?.path === 'string' && typeof row.content === 'string')
    case 'select': return typeof value === 'string' || typeof value === 'number'
    default: return typeof value === 'string'
  }
}

/** Read values from the upload, but use the active template for all controls and rules. */
export function prepareTemplateImport(
  incoming: ConfigSection[],
  existing: ConfigSection[],
  { createItem, minItems, maxItems, repeatable }: ImportRules,
): ConfigSection[] {
  const limit = repeatable ? maxItems : 1
  if (incoming.length < minItems || (limit !== undefined && incoming.length > limit)) {
    throw new Error('The number of items in this file is outside the limits for this configuration type.')
  }
  const availableIds = new Set(existing.map(section => section.id))
  return incoming.map((section, order) => {
    if (!Array.isArray(section?.fields) || !section.fields.length) {
      throw new Error(`Item ${order + 1} has no fields. Check the file format.`)
    }
    const seed = Object.create(null) as Record<string, unknown>
    for (const field of section.fields) {
      if (typeof field?.key !== 'string' || !field.key.trim() || field.key in seed) {
        throw new Error(`Item ${order + 1} has a missing or duplicate field key.`)
      }
      seed[field.key] = field.value
    }
    const item = createItem(seed)
    const known = new Set(item.fields.map(field => field.key))
    if (Object.keys(seed).some(key => !known.has(key))) {
      throw new Error(`Item ${order + 1} contains fields outside this template. Check the app and configuration type.`)
    }
    for (const field of item.fields) {
      if (!compatible(field)) throw new Error(`Item ${order + 1} has an incompatible value for ${field.label}.`)
    }
    // Keep a stable id only for the same item on this canvas, never for a copy
    // from another configuration or a repeated id in a single upload.
    const id = availableIds.delete(section.id) ? section.id : item.id
    return { ...item, id, order }
  })
}
