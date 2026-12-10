import { describe, it, expect } from 'vitest'
import { createSprings, WAVE_SPAN } from '../spring.js'
import { emphasisLift, splitPlates, hasDepth, liftOf } from '../../scene/depth.js'
import { partition, buildTops, buildWalls, buildLines, signature } from '../stage3d/plateGeometry.js'
import { checkScene } from '../../scene/node.js'

const cell = (i, over = {}) => ({ key: `0:cell:${i}`, kind: 'rect', x: i * 40, y: 0, w: 38, h: 38, fill: 'cell', text: String(i), ...over })

describe('springs', () => {
  it('settles on the target and overshoots the lift on the way', () => {
    const s = createSprings()
    const id = {}
    s.frame({ id, scene: [cell(0)], now: 0 })
    let peak = 0, out
    for (let t = 16; t <= 3000; t += 16) {
      out = s.frame({ id, scene: [cell(0, { lift: 50 })], now: t + WAVE_SPAN * 1000 })
      peak = Math.max(peak, out[0].lift)
    }
    expect(out[0].lift).toBeCloseTo(50, 1)
    expect(peak).toBeGreaterThan(50.5)
    expect(s.moving()).toBe(false)
  })

  it('raises a node while it travels across the plate and fades out removed nodes', () => {
    const s = createSprings()
    const id = {}
    for (let t = 0; t <= 2000; t += 16) s.frame({ id, scene: [cell(0), cell(1)], now: t })
    let hop = 0, out
    for (let t = 2016; t <= 2400; t += 16) {
      out = s.frame({ id, scene: [cell(0, { x: 400 })], now: t })
      hop = Math.max(hop, out[0].lift)
    }
    expect(hop).toBeGreaterThan(5)
    expect(out.some((n) => n.key.endsWith(':gone'))).toBe(true)
    for (let t = 2416; t <= 5000; t += 16) out = s.frame({ id, scene: [cell(0, { x: 400 })], now: t })
    expect(out).toHaveLength(1)
    expect(out[0].x).toBeCloseTo(400, 1)
    expect(out[0].lift).toBeCloseTo(0, 1)
  })

  it('snaps when motion is reduced', () => {
    const s = createSprings()
    const out = s.frame({ id: {}, scene: [cell(0, { lift: 30 })], now: 0, reduced: true })
    expect(out[0].lift).toBe(30)
    expect(out[0].opacity).toBe(1)
  })
})

describe('depth', () => {
  it('lifts tagged cells and what sits on them, and leaves ghosts alone', () => {
    const scene = [
      cell(0, { tag: 'active' }),
      { key: '0:label:0', kind: 'text', x: 10, y: 10, text: 'a', z: 1 },
      cell(1),
      cell(2, { tag: 'active', ghost: true, sheet: 1 }),
    ]
    const out = emphasisLift(scene)
    expect(out[0].lift).toBeGreaterThan(0)
    expect(out[1].lift).toBeGreaterThan(out[0].lift)
    expect(out[2].lift).toBeUndefined()
    expect(out[3].lift).toBeUndefined()
    expect(checkScene(out)).toEqual([])
  })

  it('splits nodes into plates by line and sheet', () => {
    const plates = splitPlates([cell(0, { sheet: 2 }), cell(1, { sheet: 3, ghost: true }), { key: '1:title:0', kind: 'text', x: 0, y: 0, text: 't', face: 'up' }])
    expect([...plates.keys()]).toEqual(['0/2', '0/3', '1'])
    expect(plates.get('0/2').focus).toBe(true)
    expect(plates.get('0/3').focus).toBe(false)
    expect(plates.get('1').face).toBe('up')
    expect(hasDepth([cell(0)])).toBe(false)
    expect(hasDepth([cell(0, { lift: 20 })])).toBe(true)
    expect(liftOf({ kind: 'line', lift1: 3, lift2: 9 })).toBe(9)
  })
})

describe('plate geometry', () => {
  const box = { x: 0, y: 0, w: 200, h: 100 }
  it('builds one quad per raised node, four walls per raised rect and segments for raised lines', () => {
    const nodes = [
      cell(0, { lift: 20 }),
      cell(1),
      { key: '0:node:0', kind: 'circle', cx: 150, cy: 50, r: 10, fill: 'cell', lift: 30 },
      { key: '0:edge:0', kind: 'arrow', x1: 0, y1: 0, x2: 100, y2: 0, lift1: 0, lift2: 30, stroke: 'muted' },
    ]
    const { floor, tops, lines } = partition(nodes)
    expect(tops).toHaveLength(2)
    expect(lines).toHaveLength(1)
    // 떠오른 원은 판에 자리 표시를 남긴다
    expect(floor.map((n) => n.key)).toEqual(['0:cell:1', '0:node:0:foot'])
    const t = buildTops(tops, box, 0.01, 1)
    expect(t.index).toHaveLength(12)
    expect(Math.max(...t.position.filter((_, i) => i % 3 === 2))).toBeCloseTo(0.3)
    const w = buildWalls(tops, box, 0.01, 1)
    expect(w.index).toHaveLength(24)
    const l = buildLines(lines, tops, box, 0.01, 1)
    // 화살 몸통 1 + 화살촉 2 + 원의 기둥 1
    expect(l.position).toHaveLength(4 * 6)
    expect(buildWalls(tops, box, 0.01, 0).position.every((v, i) => i % 3 !== 2 || v === 0)).toBe(true)
  })

  it('changes the signature when a node changes', () => {
    expect(signature([cell(0)])).toBe(signature([cell(0)]))
    expect(signature([cell(0)])).not.toBe(signature([cell(0, { text: '9' })]))
    expect(signature([cell(0)])).not.toBe(signature([cell(0, { lift: 4 })]))
  })
})
