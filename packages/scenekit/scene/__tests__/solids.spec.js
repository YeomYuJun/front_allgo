import { describe, it, expect } from 'vitest'
import { getComponent, makeReader, makeEnv } from '../registry.js'
import { checkScene, flatShape } from '../node.js'
import { liftOf } from '../depth.js'
import { SPACE_SPAN } from '../components/graph.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 480, h: 360 }
const codes = (nodes) => checkScene(nodes).map((v) => v.code)

describe('box and ball nodes', () => {
  it('checkScene accepts box and ball', () => {
    expect(checkScene([
      { key: '0:box:0', kind: 'box', x: 10, y: 10, w: 20, h: 20, d: 30, lift: 5, fill: 'cell', text: '3' },
      { key: '0:ball:0', kind: 'ball', cx: 50, cy: 40, r: 12, lift: 40, fill: 'st:active' },
      { key: '0:box:1', kind: 'box', x: 0, y: 0, w: 4, h: 4, d: 0 },
    ])).toEqual([])
  })

  it('checkScene rejects missing or bad solid fields', () => {
    expect(codes([{ key: 'a', kind: 'box', x: 0, y: 0, w: 4, h: 4 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'box', x: 0, y: 0, w: 4, h: 4, d: -1 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0, r: 3, lift: -2 }])).toEqual(['NODE_FIELD'])
    expect(codes([{ key: 'a', kind: 'ball', cx: 0, cy: 0, r: 3, lift1: 2 }])).toEqual(['NODE_FIELD'])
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

describe('space option', () => {
  const read = makeReader(store({
    dist: ['list', [0, 4, 2, 8]], e: ['table', [[0, 1, 4], [0, 2, 2], [1, 3, 4]]],
    par: ['list', [-1, 0, 0, 1]],
  }))

  it('graph without space is unchanged: circles and no space prop', () => {
    const p = getComponent('graph').fromValues('dist', { edges: 'e', height: 'dist' }, read)
    expect(p.space).toBeUndefined()
    const nodes = getComponent('graph').build(p, BOX, makeEnv(0))
    expect(nodes.filter((n) => n.kind === 'ball')).toHaveLength(0)
    expect(Math.max(...nodes.map((n) => n.lift || 0))).toBe(72)
  })

  it('graph with space puts balls at height as the third coordinate', () => {
    const graph = getComponent('graph')
    const p = graph.fromValues('dist', { edges: 'e', height: 'dist', space: true }, read)
    expect(p.space).toBe(true)
    const nodes = graph.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const balls = nodes.filter((n) => n.kind === 'ball')
    expect(balls).toHaveLength(4)
    const top = Math.min(BOX.w, BOX.h - 20) * SPACE_SPAN
    expect(Math.max(...balls.map((n) => n.lift || 0))).toBeGreaterThan(top * 0.9)
    // 간선의 두 끝이 두 노드의 높이를 따른다
    const e = nodes.find((n) => n.kind === 'line' && n.key.includes('edge') && n.key.endsWith('1-3'))
    expect(e.lift1).toBeCloseTo(balls[1].lift)
    expect(e.lift2).toBeCloseTo(balls[3].lift)
  })

  it('tree with space puts balls at height', () => {
    const tree = getComponent('tree')
    const flat = tree.fromValues('par', { height: 'dist' }, read)
    expect(flat.space).toBeUndefined()
    expect(tree.build(flat, BOX, makeEnv(0)).some((n) => n.kind === 'ball')).toBe(false)
    const p = tree.fromValues('par', { height: 'dist', space: true }, read)
    const nodes = tree.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.filter((n) => n.kind === 'ball').map((n) => n.lift > 0)).toEqual([false, true, true, true])
  })
})
