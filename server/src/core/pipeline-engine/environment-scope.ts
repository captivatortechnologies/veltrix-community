export function narrowToEnvironment<T extends { tags?: Array<{ tagId: string }> }>(components: T[], environmentId: string): T[] {
  const inEnv = components.filter((c) => c.tags?.some((t) => t.tagId === environmentId))
  // Retain legacy untagged targets without crossing into another environment.
  return inEnv.length ? inEnv : components.filter(c => !c.tags?.length)
}
