interface SearchableConfig {
  name: string
  description?: string | null
  version: number
  tags?: { tagId: string; tag?: { name: string } }[]
}

export function matchesConfiguration(config: SearchableConfig, query: string) {
  if (!query) return true
  return [config.name, config.description, 'v' + config.version, ...(config.tags ?? []).map(t => t.tag?.name)]
    .some(value => value?.toLowerCase().includes(query))
}
