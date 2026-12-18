import { describe, it, expect } from 'vitest'
import { hasSpace } from '../../../scene/depth.js'
import { viewOf, VIEW_FLAT, VIEW_DEEP, VIEW_FLOOR } from '../motion.js'

describe('first view direction', () => {
  it('faces front unless the depth is a spatial axis', () => {
    const bars = [{ key: '0:cell:0', kind: 'rect', x: 0, y: 0, w: 10, h: 10, lift: 30 }]
    expect(hasSpace(bars)).toBe(false)
    expect(VIEW_FLAT).toEqual({ yaw: 0, pitch: 0 })
    expect(viewOf({ floor: false, space: false })).toBe(VIEW_FLAT)
  })

  it('turns for layers, balls with a third coordinate and a z axis', () => {
    expect(hasSpace([{ key: '0:cell:0', kind: 'rect', sheet: 1 }])).toBe(true)
    expect(hasSpace([{ key: '1:node:0', kind: 'ball', cx: 0, cy: 0, r: 4, lift: 10 }])).toBe(true)
    expect(hasSpace([{ key: '2:axis:z', kind: 'line', x1: 0, y1: 0, x2: 0, y2: 0, lift2: 40 }])).toBe(true)
    expect(viewOf({ floor: false, space: true })).toBe(VIEW_DEEP)
    expect(viewOf({ floor: true, space: false })).toBe(VIEW_FLOOR)
  })
})
