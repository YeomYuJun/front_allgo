import { describe, it, expect } from 'vitest'
import { heightsOf, rampOf, sentinelFloor } from '../common.js'
import { getComponent, makeReader, makeEnv } from '../registry.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const minMax = (vs) => { const lo = Math.min(...vs), hi = Math.max(...vs); return vs.map((v) => (v - lo) / (hi - lo)) }

describe('value heights', () => {
  it('scales a spread of values between the smallest and the largest as before', () => {
    const perm = [5, 2, 8, 1, 9, 3, 7, 4, 6]
    expect(heightsOf(perm)).toEqual(minMax(perm))
    expect(heightsOf([41, 0, 0, 0, 0, 0, 0, 0])).toEqual([1, 0, 0, 0, 0, 0, 0, 0])
    expect(heightsOf([0, 0, 1, 200])).toEqual([0, 0, 0.005, 1])
  })

  it('treats far larger values as sentinels and scales the rest', () => {
    expect(sentinelFloor([1e18, 40, 30, 30, 50, 1e18])).toBe(1e18)
    expect(heightsOf([1e18, 40, 30, 30, 50, 1e18])).toEqual([0, 0.5, 0, 0, 1, 0])
    expect(heightsOf([-1e9, 2, 4])).toEqual([0, 0, 1])
    expect(rampOf([1e9, 0, 3, 1e9])).toEqual([null, 0, 1, null])
  })

  it('has no heights when sentinels leave fewer than two different values', () => {
    expect(heightsOf([0, 1e9, 1e9, 1e9])).toBeNull()
    expect(sentinelFloor([0, 5, 99999])).toBeNull()
  })
})

describe('array lift', () => {
  it('raises the tallest cell to at most 0.7 of the cell width', () => {
    const array = getComponent('array')
    const read = makeReader(store({ a: ['list', [1, 1, 2]] }))
    const p = array.fromValues('a', {}, read)
    const nodes = array.build(p, { x: 0, y: 0, w: 400, h: 200 }, makeEnv(0))
    const cells = nodes.filter((n) => n.kind === 'rect' && n.text !== undefined)
    const cw = cells[1].x - cells[0].x
    const top = Math.max(...cells.map((n) => n.lift || 0))
    expect(top).toBeGreaterThan(0)
    expect(top).toBeLessThanOrEqual(0.7 * cw + 1e-9)
  })
})
