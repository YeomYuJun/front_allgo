import { describe, it, expect } from 'vitest'
import { createSprings, WAVE_SPAN } from '../spring.js'
import { emphasisLift, splitPlates, hasDepth, liftOf } from '../../scene/depth.js'
import { partition, buildTops, buildWalls, buildLines, signature, lookKey, LOOK_KEYS } from '../stage3d/plateGeometry.js'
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

  it('moves swapped cells from each other and lifts one over the other', () => {
    const s = createSprings()
    const id = {}
    const row = (a, b) => [cell(0, { text: a }), cell(1, { text: b })]
    for (let t = 0; t <= 2000; t += 16) s.frame({ id, head: 0, scene: row('5', '2'), now: t })
    let crossed = false, out, peak = [0, 0]
    for (let t = 2016; t <= 4000; t += 16) {
      out = s.frame({ id, head: 1, scene: row('2', '5'), now: t })
      if (out[0].x > out[1].x) crossed = true
      peak = [Math.max(peak[0], out[0].lift), Math.max(peak[1], out[1].lift)]
    }
    expect(crossed).toBe(true)
    expect(out[0].x).toBeCloseTo(0, 1)
    expect(out[0].flash || 0).toBe(0)
    // 오른쪽으로 가는 칸(1번 자리로 간 5)이 더 높이 뜬다
    expect(peak[1]).toBeGreaterThan(peak[0])
  })

  it('replaces numeric text without intermediate values and delays changes by distance from the active cell', () => {
    const s = createSprings()
    const id = {}
    const scene = (a, b, c) => [cell(0, { text: a, tag: 'active' }), cell(1, { text: b }), cell(5, { text: c })]
    for (let t = 0; t <= 2000; t += 16) s.frame({ id, head: 0, scene: scene('0', '10', '10'), now: t })
    let out = s.frame({ id, head: 1, scene: scene('0', '20', '30'), now: 2016 })
    // 가까운 칸이 먼저 바뀌고 먼 칸은 아직 옛 값이다. 어느 때든 글자는 옛 값이나 새 값 중 하나다
    for (let t = 2032; t <= 2160; t += 16) {
      out = s.frame({ id, head: 1, scene: scene('0', '20', '30'), now: t })
      expect(['10', '20']).toContain(out[1].text)
      expect(['10', '30']).toContain(out[2].text)
    }
    expect(out[1].text).toBe('20')
    expect(out[2].text).toBe('10')
    for (let t = 2176; t <= 3500; t += 16) out = s.frame({ id, head: 1, scene: scene('0', '20', '30'), now: t })
    expect(out[1].text).toBe('20')
    expect(out[2].text).toBe('30')
  })

  it('returns the same output when nothing moves and wakes only changed nodes', () => {
    const s = createSprings()
    const id = {}
    let scene = [cell(0), cell(1)]
    let out
    for (let t = 0; t <= 3000; t += 16) out = s.frame({ id, head: 0, scene, now: t })
    expect(s.moving()).toBe(false)
    expect(s.frame({ id, head: 0, scene, now: 3016 })).toBe(out)
    // 같은 값의 새 노드 배열이면 출력 노드를 다시 쓴다
    scene = [cell(0), cell(1)]
    const again = s.frame({ id, head: 0, scene, now: 3032 })
    expect(again[0]).toBe(out[0])
    scene = [cell(0), cell(1, { lift: 30 })]
    const next = s.frame({ id, head: 0, scene, now: 3048 })
    expect(next[0]).toBe(out[0])
    expect(next[1]).not.toBe(out[1])
    expect(s.moving()).toBe(true)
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
  it('builds a rounded block per raised rect, a quad per raised label and segments for raised lines', () => {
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
    // 원은 평면 사각형 하나, rect 는 둥근 상자 윗면
    expect(t.labels.index).toHaveLength(6)
    expect(Math.max(...t.labels.position.filter((_, i) => i % 3 === 2))).toBeCloseTo(0.3)
    expect(Math.max(...t.caps.position.filter((_, i) => i % 3 === 2))).toBeCloseTo(0.2)
    expect(t.caps.normal).toHaveLength(t.caps.position.length)
    expect(t.caps.groups).toEqual([{ start: 0, count: t.caps.index.length, materialIndex: 0 }])
    // 윗면 텍스처 좌표는 rect 의 범위 안에 있다
    const us = t.caps.uv.filter((_, i) => i % 2 === 0)
    expect(Math.min(...us)).toBeGreaterThanOrEqual(0 - 1e-9)
    expect(Math.max(...us)).toBeLessThanOrEqual(38 / 200 + 1e-9)
    const w = buildWalls(tops, box, 0.01, 1)
    expect(w.index.length).toBeGreaterThan(0)
    expect(w.normal).toHaveLength(w.position.length)
    expect(w.normal.filter((_, i) => i % 3 === 2).every((v) => v === 0)).toBe(true)
    const l = buildLines(lines, tops, box, 0.01, 1)
    // 화살 몸통 1 + 화살촉 2 + 원의 기둥 1
    expect(l.position).toHaveLength(4 * 6)
    expect(l.glow).toHaveLength(8)
    // 높이 배수 0 이면 모서리가 둥글지 않은 평면이다
    expect(buildTops(tops, box, 0.01, 0).caps.position.every((v, i) => i % 3 !== 2 || v === 0)).toBe(true)
  })

  it('picks a material slot from the tag and adds rims to path and glass blocks', () => {
    expect(lookKey(cell(0))).toBe('base')
    expect(lookKey(cell(0, { fill: 'st:active' }))).toBe('active')
    expect(lookKey(cell(0, { tag: 'compare' }))).toBe('glass')
    const box = { x: 0, y: 0, w: 200, h: 100 }
    const tops = [cell(0, { lift: 20, fill: 'st:active' }), cell(1, { lift: 20, fill: 'st:candidate' }), cell(2, { lift: 20, fill: 'st:path' })]
    const t = buildTops(tops, box, 0.01, 1)
    expect(t.caps.groups.map((g) => LOOK_KEYS[g.materialIndex])).toEqual(['active', 'path', 'glass'])
    const l = buildLines([], tops, box, 0.01, 1)
    expect(Math.max(...l.glow)).toBeGreaterThan(1)
    expect(l.position.length).toBeGreaterThan(0)
  })

  it('changes the signature when a node changes', () => {
    expect(signature([cell(0)])).toBe(signature([cell(0)]))
    expect(signature([cell(0)])).not.toBe(signature([cell(0, { text: '9' })]))
    expect(signature([cell(0)])).not.toBe(signature([cell(0, { lift: 4 })]))
  })
})
