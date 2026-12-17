import { describe, it, expect } from 'vitest'
import { createRecentProblems, RECENT_KEY, RECENT_MAX } from '../recentProblems.js'

/* 쓸 수 있는 글자 수가 정해진 저장소 */
function memory(limit = Infinity) {
  const m = new Map()
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { if (v.length > limit) throw new Error('quota'); m.set(k, v) },
    removeItem: (k) => m.delete(k),
  }
}
const entry = (hash, statement = 's') => ({ hash, statement, samples: [{ input: '1', output: '1' }] })

describe('recentProblems', () => {
  it('keeps the latest entries first, replaces the same hash and survives a reload', () => {
    const box = memory(), a = createRecentProblems({ storage: () => box })
    for (let i = 0; i < RECENT_MAX + 2; i++) a.put(entry(`h${i}`))
    a.put(entry('h5', 'again'))
    a.update('h5', { done: true })
    const b = createRecentProblems({ storage: () => box })
    expect(b.list()).toHaveLength(RECENT_MAX)
    expect([b.list()[0].hash, b.get('h5').statement, b.get('h5').done, b.get('h0')]).toEqual(['h5', 'again', true, null])
    b.remove('h5')
    expect(b.get('h5')).toBeNull()
    b.clear()
    expect([b.list(), box.getItem(RECENT_KEY)]).toEqual([[], null])
  })

  it('drops the oldest entries when the storage is full, and ignores broken or missing storage', () => {
    const box = memory(400), a = createRecentProblems({ storage: () => box })
    for (const h of ['a', 'b', 'c']) a.put(entry(h, 'x'.repeat(100)))
    expect(createRecentProblems({ storage: () => box }).list().map((e) => e.hash)).toEqual(['c', 'b'])
    box.setItem(RECENT_KEY, '{broken')
    expect(createRecentProblems({ storage: () => box }).list()).toEqual([])
    const none = createRecentProblems({ storage: () => { throw new Error('denied') } })
    none.put(entry('a'))
    none.put(entry('b'))
    expect(none.list().map((e) => e.hash)).toEqual(['b', 'a'])
  })
})
