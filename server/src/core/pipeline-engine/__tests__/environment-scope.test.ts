import { narrowToEnvironment } from '../environment-scope'

const comp = (id: string, ...tagIds: string[]) => ({ id, tags: tagIds.map((tagId) => ({ tagId })) })

describe('narrowToEnvironment', () => {
  it('keeps only components tagged with the environment', () => {
    const result = narrowToEnvironment([comp('a', 'prod'), comp('b', 'staging'), comp('c', 'prod', 'staging')], 'prod')
    expect(result.map((c) => c.id)).toEqual(['a', 'c'])
  })

  it('falls back only to untagged components when no environment matches', () => {
    const all = [comp('a', 'staging'), comp('b')]
    expect(narrowToEnvironment(all, 'prod')).toEqual([comp('b')])
    expect(narrowToEnvironment([comp('a', 'staging')], 'prod')).toEqual([])
  })
})
