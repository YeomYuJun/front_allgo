import { describe, it, expect } from 'vitest'
import { stepChanges } from '../stepChanges.js'

const store = (o) => new Map(Object.entries(o).map(([k, value]) => [k, { kind: null, value }]))

describe('stepChanges', () => {
  it('lists patched cells with the value before', () => {
    const prev = store({ dp: [[0, 0], [0, 0]], i: 1 })
    const frame = { op: 'rec', args: { set: { dp: { p: [[1, 0, 5]] }, i: 2 } }, line: 3 }
    expect(stepChanges(frame, prev)).toEqual([
      { name: 'dp', at: [1, 0], from: 0, to: 5 },
      { name: 'i', at: null, from: 1, to: 2 },
    ])
  })

  it('finds changed cells of an array recorded whole and marks a first record as whole', () => {
    const prev = store({ a: [1, 2, 3] })
    expect(stepChanges({ op: 'rec', args: { set: { a: [1, 9, 3], b: [[0], [0]] } } }, prev)).toEqual([
      { name: 'a', at: [1], from: 2, to: 9 },
      { name: 'b', at: null, whole: true, size: 2 },
    ])
  })

  it('reads group frames and ignores frames that are not rec', () => {
    const g = { op: 'group', args: { ops: [{ op: 'rec', args: { set: { x: 1 } } }, { op: 'array1d.set', args: { v: 'a', at: 0, value: 1 } }] } }
    expect(stepChanges(g, new Map())).toEqual([{ name: 'x', at: null, from: undefined, to: 1 }])
    expect(stepChanges(null, new Map())).toEqual([])
  })
})
