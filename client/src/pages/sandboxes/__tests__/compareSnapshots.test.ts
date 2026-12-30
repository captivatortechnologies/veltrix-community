import { describe, expect, it } from 'vitest'
import { comparisons, compareSnapshots } from '../compareSnapshots'

describe('Manual drift evidence', () => {
  for (const [id, rule] of Object.entries(comparisons)) {
    it('compares declared fields and rejects incomplete evidence for ' + id, () => {
      const want = JSON.stringify([rule.example])
      const key = rule.fields[0]
      const observed = {
        ...rule.example,
        [key]: rule.choices?.find((value) => value !== rule.example[key]) ?? false,
      }
      expect(compareSnapshots(id, want, want)).toMatchObject({ matched: 1, changes: [] })
      expect(compareSnapshots(id, want, JSON.stringify([observed]))).toMatchObject({ changed: 1, matched: 0 })
      expect(() => compareSnapshots(id, want, '[]')).toThrow()
      expect(() => compareSnapshots(id, want, '{}')).toThrow()
      expect(() => compareSnapshots(id, want, JSON.stringify([observed, observed]))).toThrow(/duplicates/)
    })
  }
  it('keeps firewall group and host pairs distinct', () => {
    const rule = 'security-onion/firewall-access'
    const input = comparisons[rule].example
    expect(
      compareSnapshots(rule, JSON.stringify(input), JSON.stringify({ ...input, group: 'other' })),
    ).toMatchObject({ matched: 0, changed: 0, missing: 1, extra: 1 })
  })
})
