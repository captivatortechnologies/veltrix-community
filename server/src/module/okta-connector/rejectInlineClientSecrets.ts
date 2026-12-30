export class InlineCredentialError extends Error {}
// Okta app credentials belong to connection storage, never versioned canvas/history JSON.
export function rejectInlineClientSecrets(tool: string, entity: string, sections: unknown) {
  if (tool !== 'okta-identity' || entity !== 'apps' || !Array.isArray(sections)) return
  const check = (value: unknown, depth = 0): void => {
    if (depth > 64) throw new InlineCredentialError('Application settings are nested too deeply.')
    if (typeof value === 'string') {
      if (
        /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(value) ||
        /["']client[_-]?secret["']\s*:/i.test(value)
      )
        throw new InlineCredentialError(
          'Do not save client secrets in application fields. Use a secure connection.',
        )
      if (/^[\s]*[\[{]/.test(value)) {
        let parsed: unknown
        try {
          parsed = JSON.parse(value)
        } catch {
          return
        }
        check(parsed, depth + 1)
      }
    } else if (value && typeof value === 'object') {
      for (const [key, v] of Object.entries(value)) {
        if (/^(client[_-]?secret|private[_-]?key)$/i.test(key))
          throw new InlineCredentialError('Store application secrets outside the configuration canvas.')
        check(v, depth + 1)
      }
    }
  }
  for (const section of sections)
    for (const f of section.fields ?? []) {
      check(f.value)
      check(f.defaultValue)
    }
}
