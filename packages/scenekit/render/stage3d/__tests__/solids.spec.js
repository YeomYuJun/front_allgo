import { describe, it, expect } from 'vitest'
import { solidSpecs, createSolids, fadeLevel, FADE_LEVELS, instanceCapacity } from '../solids.js'

const BOX = { x: 0, y: 0, w: 200, h: 100 }

describe('solidSpecs', () => {
  it('places a ball center at its lift and a box from lift up by d', () => {
    const specs = solidSpecs([
      { key: 'a', kind: 'ball', cx: 100, cy: 50, r: 10, lift: 40 },
      { key: 'b', kind: 'box', x: 0, y: 0, w: 20, h: 10, d: 30, lift: 10 },
      { key: 'c', kind: 'circle', cx: 1, cy: 1, r: 1 },
      { key: 'd', kind: 'ball', cx: 1, cy: 1, r: 1, opacity: 0 },
    ], BOX, 0.01, 1)
    expect(specs.map((s) => s.node.key)).toEqual(['a', 'b'])
    expect(specs[0].center.map((v) => +v.toFixed(4))).toEqual([0, 0, 0.4])
    expect(specs[0].size[0]).toBeCloseTo(0.1)
    expect(specs[1].center.map((v) => +v.toFixed(4))).toEqual([-0.9, 0.45, 0.25])
    expect(specs[1].size.map((v) => +v.toFixed(4))).toEqual([0.2, 0.1, 0.3])
  })

  it('turns billboard text into a label spec anchored at its point and height', () => {
    const specs = solidSpecs([
      { key: 'w', kind: 'text', x: 100, y: 50, text: '7', align: 'center', lift: 30, billboard: true, fill: 'muted' },
      { key: 'p', kind: 'text', x: 100, y: 50, text: '7', lift: 30 },
    ], BOX, 0.01, 1)
    expect(specs.map((s) => s.kind)).toEqual(['text'])
    expect(specs[0].center.map((v) => +v.toFixed(4))).toEqual([0, 0, 0.3])
  })

  it('depth 0 flattens heights', () => {
    const [s] = solidSpecs([{ key: 'a', kind: 'ball', cx: 100, cy: 50, r: 10, lift: 40 }], BOX, 0.01, 0)
    expect(s.center[2]).toBe(0)
  })
})

describe('createSolids.take', () => {
  it('splits solids off and keeps the same array when there are none', () => {
    const s = createSolids()
    const plain = [{ key: '0:a', kind: 'circle' }]
    expect(s.take(plain)).toBe(plain)
    const mixed = [{ key: '0:a', kind: 'circle' }, { key: '0:b', kind: 'ball' }, { key: '0:c', kind: 'text', billboard: true }]
    const rest = s.take(mixed)
    expect(rest.map((n) => n.key)).toEqual(['0:a'])
    expect(s.take(mixed)).toBe(rest)
  })
})

describe('fadeLevel', () => {
  it('rounds opacity to a level and gives 0 for nearly invisible balls', () => {
    expect(FADE_LEVELS).toBe(8)
    expect(fadeLevel(0.03)).toBe(0)
    expect(fadeLevel(0.5)).toBe(4)
    expect(fadeLevel(0.98)).toBe(7)
  })
})

describe('instanceCapacity', () => {
  it('is a power of two at least twice the count and at least 64', () => {
    expect(instanceCapacity(0)).toBe(64)
    expect(instanceCapacity(32)).toBe(64)
    expect(instanceCapacity(33)).toBe(128)
    expect(instanceCapacity(300)).toBe(1024)
  })
})
