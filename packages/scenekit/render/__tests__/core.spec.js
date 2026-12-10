import { describe, it, expect } from 'vitest'
import { checkNode, checkScene, isColorName } from '../../scene/node.js'
import { pairScenes, blendScenes, durationFor, createTransition } from '../transition.js'
import { hitSrc } from '../hit.js'
import { layoutBoxes, PAD, GAP } from '../../scene/layout.js'

const rect = (key, x, extra = {}) => ({ key, kind: 'rect', x, y: 0, w: 10, h: 10, fill: 'cell', ...extra })

describe('node check', () => {
  it('accepts color names and rejects raw colors', () => {
    expect(isColorName('st:active')).toBe(true)
    expect(isColorName({ ramp: 0.4 })).toBe(true)
    expect(isColorName({ series: 2 })).toBe(true)
    expect(isColorName('#ff0000')).toBe(false)
    expect(isColorName('st:nope')).toBe(false)
    expect(isColorName({ ramp: 2 })).toBe(false)
  })

  it('reports missing shape fields and bad colors', () => {
    const codes = checkNode({ key: 'a', kind: 'circle', cx: 1, cy: 2, fill: 'rgba(0,0,0,1)' }).map((e) => e.code)
    expect(codes).toContain('NODE_FIELD')
    expect(codes).toContain('NODE_COLOR')
    expect(checkNode({ key: 'b', kind: 'blob' })[0].code).toBe('NODE_KIND')
    expect(checkNode({ key: 't', kind: 'text', x: 0, y: 0, text: 'hi', src: { name: 'a', at: 0 } })).toEqual([])
  })

  it('finds duplicate keys', () => {
    const errs = checkScene([rect('a', 0), rect('a', 5)])
    expect(errs.map((e) => e.code)).toEqual(['NODE_DUP'])
  })
})

describe('transition', () => {
  it('pairs by key and kind', () => {
    const prev = [rect('a', 0), rect('b', 0), { key: 'c', kind: 'text', x: 0, y: 0, text: 'x' }]
    const next = [rect('a', 10), rect('c', 0), rect('d', 0)]
    const { matched, entered, left } = pairScenes(prev, next)
    expect(matched.map(([a]) => a.key)).toEqual(['a'])
    expect(entered.map((n) => n.key)).toEqual(['c', 'd'])
    expect(left.map((n) => n.key).sort()).toEqual(['b', 'c'])
  })

  it('interpolates fields, fades entering and leaving nodes, flashes changed text', () => {
    const prev = [rect('a', 0, { text: '1' }), rect('gone', 0)]
    const next = [rect('a', 10, { text: '2' }), rect('new', 0)]
    const mid = blendScenes(prev, next, 0.5)
    const by = new Map(mid.map((n) => [n.key, n]))
    expect(by.get('a').x).toBe(5)
    expect(by.get('a').flash).toBe(0.5)
    expect(by.get('new').opacity).toBe(0.5)
    expect(by.get('gone').opacity).toBe(0.5)
    expect(blendScenes(prev, next, 1).find((n) => n.key === 'gone')).toBeUndefined()
  })

  it('picks duration from play state, speed, jump size and reduced motion', () => {
    expect(durationFor({ playing: false, speed: 4, step: 1 })).toBe(300)
    expect(durationFor({ playing: true, speed: 4, step: 1 })).toBe(200)
    expect(durationFor({ playing: true, speed: 2, step: 1 })).toBe(300)
    expect(durationFor({ playing: true, speed: 20, step: 1 })).toBe(0)
    expect(durationFor({ playing: false, speed: 4, step: 3 })).toBe(0)
    expect(durationFor({ playing: false, speed: 4, step: 1, reduced: true })).toBe(0)
  })

  it('starts on head change only and resets on a new trace', () => {
    const tr = createTransition()
    const id = {}
    const s0 = [rect('a', 0)], s1 = [rect('a', 100)]
    expect(tr.frame({ id, head: 0, scene: s0, now: 0 })).toBe(s0)
    // 같은 head 에서 장면이 바뀌면 보간 없이 목표만 바뀐다
    expect(tr.frame({ id, head: 0, scene: s1, now: 10 })).toBe(s1)
    const mid = tr.frame({ id, head: 1, scene: s0, now: 20 })
    expect(mid[0].x).toBe(100)
    const later = tr.frame({ id, head: 1, scene: s0, now: 170 })
    expect(later[0].x).toBeGreaterThan(0)
    expect(later[0].x).toBeLessThan(100)
    expect(tr.frame({ id, head: 1, scene: s0, now: 400 })).toBe(s0)
    expect(tr.frame({ id: {}, head: 5, scene: s1, now: 410 })).toBe(s1)
  })
})

describe('hit', () => {
  it('returns src of the topmost node with a src', () => {
    const nodes = [
      rect('a', 0, { src: { name: 'arr', at: 0 } }),
      rect('b', 0, { src: { name: 'top', at: 1 }, z: 2 }),
      rect('c', 0, { z: 5 }),
    ]
    expect(hitSrc(nodes, 5, 5)).toEqual({ name: 'top', at: 1 })
    expect(hitSrc(nodes, 50, 50)).toBeNull()
  })
})

describe('layout', () => {
  it('uses two columns on wide canvases in line order', () => {
    const boxes = layoutBoxes([{ area: 'side', weight: 1 }, { area: 'main', weight: 3 }, { area: 'side', weight: 1 }], 800, 400)
    const iw = 800 - 2 * PAD
    const mw = Math.round((iw - GAP) * 0.66)
    expect(boxes[1]).toEqual({ x: PAD, y: PAD, w: mw, h: 400 - 2 * PAD })
    expect(boxes[0].x).toBe(PAD + mw + GAP)
    expect(boxes[0].y).toBe(PAD)
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y)
  })

  it('stacks main then side in one column on narrow canvases', () => {
    const boxes = layoutBoxes([{ area: 'side', weight: 1 }, { area: 'main', weight: 1 }], 400, 300)
    expect(boxes[1].y).toBe(PAD)
    expect(boxes[0].y).toBeGreaterThan(boxes[1].y)
    expect(boxes[0].w).toBe(400 - 2 * PAD)
  })
})
