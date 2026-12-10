import { describe, it, expect } from 'vitest'
import { getComponent, makeReader, makeEnv } from '../registry.js'
import { checkScene, flatShape } from '../node.js'
import { liftOf, emphasisLift } from '../depth.js'
import { coordFrame } from '../components/graph.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 480, h: 360 }
const codes = (nodes) => checkScene(nodes).map((v) => v.code)

describe('box and ball nodes', () => {
  it('checkScene accepts box and ball', () => {
    expect(checkScene([
      { key: '0:box:0', kind: 'box', x: 10, y: 10, w: 20, h: 20, d: 30, lift: 5, fill: 'cell', text: '3' },
      { key: '0:ball:0', kind: 'ball', cx: 50, cy: 40, r: 12, lift: 40, fill: 'st:active' },
      { key: '0:box:1', kind: 'box', x: 0, y: 0, w: 4, h: 4, d: 0 },
      { key: '0:t:0', kind: 'text', x: 1, y: 1, text: 'a', lift: 20, billboard: true },
    ])).toEqual([])
  })

  it('checkScene rejects missing or bad solid fields', () => {
    expect(codes([{ key: 'a', kind: 'box', x: 0, y: 0, w: 4, h: 4 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'box', x: 0, y: 0, w: 4, h: 4, d: -1 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0, r: 3, lift: -2 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0, r: 3, lift1: 2 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0, r: 3, billboard: true }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'text', x: 0, y: 0, text: 'a', billboard: 1 }])).toEqual(['NODE_FIELD'])
  })

  it('flat renderers see box as rect and ball as circle', () => {
    expect(flatShape({ kind: 'box', x: 1 }).kind).toBe('rect')
    expect(flatShape({ kind: 'ball', cx: 1 }).kind).toBe('circle')
    const c = { kind: 'circle' }
    expect(flatShape(c)).toBe(c)
  })

  it('liftOf a box is its top', () => {
    expect(liftOf({ kind: 'box', lift: 5, d: 30 })).toBe(35)
    expect(liftOf({ kind: 'ball', lift: 7 })).toBe(7)
  })
})

describe('graph value rings and coords', () => {
  const read = makeReader(store({
    dist: ['list', [0, 4, null, 8]], e: ['table', [[0, 1, 4], [0, 2, 2], [1, 3, 4]]],
    p3: ['table', [[0, 0, 0], [4, 0, 1], [0, 3, 1.5], [4, 3, 0.5]]], p2: ['table', [[0, 0], [4, 0], [0, 3], [4, 3]]],
  }))
  const graph = getComponent('graph')

  it('height keeps nodes on the plate and draws a ring only for nodes with a value', () => {
    const p = graph.fromValues('dist', { edges: 'e', height: 'dist' }, read)
    expect(p.rings).toEqual([0, 0.5, null, 1])
    const nodes = graph.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.every((n) => !(n.lift > 0) && !(n.lift1 > 0) && !(n.lift2 > 0))).toBe(true)
    expect(nodes.filter((n) => n.kind === 'ball')).toHaveLength(0)
    const keys = nodes.map((n) => n.key)
    // 거리 0 인 출발점은 바탕 고리만, 값이 없는 노드는 고리가 없다
    expect(keys.filter((k) => k.includes(':ring:'))).toHaveLength(3)
    expect(keys.filter((k) => k.includes(':ringv:'))).toHaveLength(2)
    expect(graph.build(graph.fromValues('dist', { edges: 'e', height: 'dist', flat: true }, read), BOX, makeEnv(0)).some((n) => n.kind === 'path')).toBe(false)
  })

  it('a ring around an emphasized node rises with it as a whole', () => {
    const p = graph.fromValues('dist', { edges: 'e', height: 'dist', marks: [{ tag: 'active', at: 'cur' }] }, makeReader(store({
      dist: ['list', [0, 4, null, 8]], e: ['table', [[0, 1, 4]]], cur: ['scalar', 1],
    })))
    const out = emphasisLift(graph.build(p, BOX, makeEnv(0)))
    const ring = out.find((n) => n.key.includes(':ring:') && n.key.endsWith(':1'))
    expect(new Set(ring.lifts).size).toBe(1)
    expect(ring.lifts[0]).toBeGreaterThan(0)
  })

  it('without height there are no rings and no rings prop', () => {
    const p = graph.fromValues('dist', { edges: 'e' }, read)
    expect(p.rings).toBeUndefined()
    expect(p.coords).toBeUndefined()
  })

  it('coords with three columns puts balls at z and billboard labels in space', () => {
    const p = graph.fromValues('dist', { edges: 'e', coords: 'p3' }, read)
    const nodes = graph.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const balls = nodes.filter((n) => n.kind === 'ball')
    expect(balls.map((n) => n.lift > 0)).toEqual([false, true, true, true])
    // z 는 x, y 와 같은 축척이다: z 1.5 는 x 4 의 0.375 배
    const sx = balls[1].cx - balls[0].cx
    expect(balls[2].lift / sx).toBeCloseTo(0.375)
    // y 는 위쪽이 큰 값이다
    expect(balls[2].cy).toBeLessThan(balls[0].cy)
    const w = nodes.find((n) => n.key.includes(':weight:') && n.key.endsWith('1-3'))
    expect(w.billboard).toBe(true)
    expect(w.lift).toBeCloseTo((balls[1].lift + balls[3].lift) / 2)
    const e = nodes.find((n) => n.key.includes(':edge:') && n.key.endsWith('1-3'))
    expect([e.lift1, e.lift2]).toEqual([balls[1].lift, balls[3].lift])
  })

  it('coords with two columns places nodes flat at those points', () => {
    const p = graph.fromValues('dist', { edges: 'e', coords: 'p2', height: 'dist' }, read)
    const nodes = graph.build(p, BOX, makeEnv(0))
    expect(nodes.some((n) => n.kind === 'ball' || n.billboard)).toBe(false)
    const c = nodes.filter((n) => n.kind === 'circle')
    expect(c[1].cy).toBeCloseTo(c[0].cy)
    expect(c[1].cx).toBeGreaterThan(c[0].cx)
    expect(nodes.some((n) => n.key.includes(':ring:'))).toBe(true)
  })

  it('rejects coords of the wrong length', () => {
    const bad = makeReader(store({ dist: ['list', [1, 2]], c: ['table', [[0, 0, 0]]] }))
    expect(graph.fromValues('dist', { coords: 'c' }, bad).error.code).toBe('BIND_KIND')
  })

  it('coordFrame caps the z range at 0.8 of the short side', () => {
    const f = coordFrame({ xs: [0, 1], ys: [0, 1], zs: [0, 100] }, { x: 0, y: 0, w: 200, h: 100 }, 0)
    expect(f.lift(1)).toBeCloseTo(80)
    expect(f.deep).toBe(true)
  })
})
