import { describe, it, expect } from 'vitest'
import { getComponent, byLegacyType, makeReader, makeEnv } from '../registry.js'
import { checkScene } from '../core/node.js'
import { hatchSegments, intervalLayout, layoutFor } from '../components/intervals.js'
import { checkComposition, bindLines } from '../compose.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 400, h: 300 }
const keysOf = (o) => Object.keys(o).sort()

describe('registry picks up the second batch', () => {
  it('maps legacy types to components', () => {
    for (const [t, name] of [['scalars', 'vars'], ['stack', 'stack'], ['queue', 'queue'], ['map', 'map'], ['heap', 'heap'], ['intervals', 'intervals'], ['log', 'text']]) {
      expect(byLegacyType(t).name).toBe(name)
    }
  })
})

describe('vars', () => {
  const vars = getComponent('vars')

  it('reads a list of paths and reports missing or wrong kinds', () => {
    const read = makeReader(store({ i: ['scalar', 3], a: ['list', [1, 2]], t: ['table', [[1]]], d: ['dict', [['k', 1]]] }))
    const p = vars.fromValues(['i', 'a', 'd.k'], {}, read)
    expect(p.rows).toEqual([{ name: 'i', value: 3, hot: false }, { name: 'a', value: [1, 2], hot: false }, { name: 'd.k', value: 1, hot: false }])
    expect(vars.fromValues(['i', 'zz'], {}, read).error.code).toBe('BIND_MISSING')
    expect(vars.fromValues(['t'], {}, read).error.code).toBe('BIND_KIND')
    expect(vars.fromValues('i', {}, read).rows).toHaveLength(1)
    const nodes = vars.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.find((n) => n.key === '0:value:a')).toMatchObject({ text: '[1,2]', src: { name: 'a', at: null } })
  })

  it('marks the variable changed in the last frame from legacy state', () => {
    const state = { vars: new Map([['x', { name: 'x', value: 1, at: 0 }], ['y', { name: 'y', value: 2, at: 4 }]]) }
    const p = vars.fromLegacy({ id: 'v', type: 'scalars' }, state, { k: 5, ops: [] })
    expect(p.rows.map((r) => r.hot)).toEqual([false, true])
    expect(keysOf(p)).toEqual(keysOf(vars.fromValues('x', {}, makeReader(store({ x: ['scalar', 1] })))))
    expect(checkScene(vars.build(p, BOX, makeEnv(1)))).toEqual([])
  })

  it('collapses overflowing rows into +N', () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`v${i}`, ['scalar', i]]))
    const p = vars.fromValues(Object.keys(many), {}, makeReader(store(many)))
    const nodes = vars.build(p, { x: 0, y: 0, w: 300, h: 120 }, makeEnv(0))
    expect(nodes.find((n) => n.key === '0:more:0').text).toMatch(/^\+\d+$/)
  })
})

describe('stack and queue', () => {
  const stack = getComponent('stack')
  const queue = getComponent('queue')

  it('read a list with marks and give the legacy props the same shape', () => {
    const read = makeReader(store({ s: ['list', [4, 5, 6]], top: ['scalar', 2], t: ['table', [[[1]]]], m: ['dict', [['a', 1]]] }))
    for (const c of [stack, queue]) {
      const p = c.fromValues('s', { marks: [{ tag: 'active', at: 'top' }] }, read)
      expect(p.values).toEqual([4, 5, 6])
      expect(p.tags).toEqual([null, null, 'active'])
      expect(c.fromValues('nope', {}, read).error.code).toBe('BIND_MISSING')
      expect(c.fromValues('t', {}, read).error.code).toBe('BIND_KIND')
      expect(c.fromValues('m', {}, read).error.code).toBe('BIND_KIND')
      const legacy = c.fromLegacy({ id: 'q', type: c.legacyType }, { items: [1, 2] })
      expect(keysOf(legacy)).toEqual(keysOf(p))
      const nodes = c.build(p, BOX, makeEnv(0))
      expect(checkScene(nodes)).toEqual([])
      expect(nodes.find((n) => n.key === '0:cell:2')).toMatchObject({ text: '6', tag: 'active', src: { name: 's', at: 2 } })
      expect(checkScene(c.build(legacy, BOX, makeEnv(1)))).toEqual([])
    }
  })

  it('keep the top of a stack and the front of a queue when they overflow', () => {
    const items = Array.from({ length: 40 }, (_, i) => i)
    const read = makeReader(store({ s: ['list', items] }))
    const sn = stack.build(stack.fromValues('s', {}, read), { x: 0, y: 0, w: 200, h: 200 }, makeEnv(0))
    expect(sn.some((n) => n.key === '0:cell:39')).toBe(true)
    expect(sn.some((n) => n.key === '0:cell:0')).toBe(false)
    expect(sn.find((n) => n.key === '0:more:0').text).toMatch(/^\+\d+$/)
    const qn = queue.build(queue.fromValues('s', {}, read), { x: 0, y: 0, w: 300, h: 80 }, makeEnv(0))
    expect(qn.some((n) => n.key === '0:cell:0')).toBe(true)
    expect(qn.some((n) => n.key === '0:cell:39')).toBe(false)
    expect(qn.some((n) => n.key === '0:more:0')).toBe(true)
  })
})

describe('stack and queue with scalar rows', () => {
  it('take a table of scalar rows and draw each row as (a, b)', () => {
    const read = makeReader(store({ q: ['table', [[1, 2], [10, 20]]], at: ['scalar', 1] }))
    for (const name of ['stack', 'queue']) {
      const c = getComponent(name)
      const p = c.fromValues('q', { marks: [{ tag: 'active', at: 'at' }] }, read)
      expect(p.values).toEqual([[1, 2], [10, 20]])
      const nodes = c.build(p, BOX, makeEnv(0))
      expect(checkScene(nodes)).toEqual([])
      expect(nodes.find((n) => n.key === '0:cell:1')).toMatchObject({ text: '(10, 20)', tag: 'active', src: { name: 'q', at: 1 } })
    }
    const qn = getComponent('queue').build(getComponent('queue').fromValues('q', {}, read), BOX, makeEnv(0))
    expect(qn.find((n) => n.key === '0:cell:0').w).toBeGreaterThan(44)
    expect(getComponent('heap').fromValues('q', {}, read).error.code).toBe('BIND_KIND')
  })
})

describe('map', () => {
  const map = getComponent('map')

  it('reads dicts and lists, skips empty list cells and shows marks on missing keys', () => {
    const read = makeReader(store({ d: ['dict', [['a', 1], ['b', 2]]], l: ['list', [0, 5, null, -1, 7]], k: ['scalar', 'b'], miss: ['scalar', 'z'], ks: ['list', [1, 3]] }))
    const p = map.fromValues('d', { marks: [{ tag: 'active', at: 'k' }, { tag: 'reject', at: 'miss' }] }, read)
    expect(p.rows).toEqual([
      { key: 'a', value: 1, tag: null, has: true },
      { key: 'b', value: 2, tag: 'active', has: true },
      { key: 'z', value: null, tag: 'reject', has: false },
    ])
    const q = map.fromValues('l', { empty: -1, marks: [{ tag: 'done', each: 'ks' }] }, read)
    expect(q.rows.map((r) => [r.key, r.value, r.tag])).toEqual([[1, 5, 'done'], [4, 7, null], [3, null, 'done']])
    expect(map.fromValues('k', {}, read).error.code).toBe('BIND_KIND')
    const nodes = map.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.find((n) => n.key === '0:value:z').text).toBe('-')
    expect(nodes.find((n) => n.key === '0:value:b').src).toEqual({ name: 'd', at: 'b' })
  })

  it('builds the same shape from legacy state', () => {
    const state = { entries: new Map([['1', { key: 1, value: 'x' }]]), tags: new Map([['1', { key: 1, tag: 'done' }], ['9', { key: 9, tag: 'reject' }]]) }
    const p = map.fromLegacy({ id: 'm', type: 'map' }, state)
    expect(p.rows).toEqual([{ key: 1, value: 'x', tag: 'done', has: true }, { key: 9, value: null, tag: 'reject', has: false }])
    expect(keysOf(p)).toEqual(keysOf(map.fromValues('d', {}, makeReader(store({ d: ['dict', []] })))))
    expect(checkScene(map.build(p, BOX, makeEnv(0)))).toEqual([])
  })
})

describe('heap', () => {
  const heap = getComponent('heap')

  it('draws the array and the tree with the same sources', () => {
    const read = makeReader(store({ h: ['list', [1, 3, 2, 7]], sw: ['list', [0, 1]] }))
    const p = heap.fromValues('h', { marks: [{ tag: 'compare', each: 'sw' }] }, read)
    expect(p.tags).toEqual(['compare', 'compare', null, null])
    const nodes = heap.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.find((n) => n.key === '0:node:3')).toMatchObject({ kind: 'circle', text: '7', src: { name: 'h', at: 3 } })
    expect(nodes.filter((n) => n.key.startsWith('0:edge:'))).toHaveLength(3)
  })

  it('marks cells touched by the last frame in legacy state', () => {
    const p = heap.fromLegacy({ id: 'hp', type: 'heap' }, { values: [1, 2, 3, null], size: 3 }, { k: 4, ops: [{ op: 'heap.swap', args: { v: 'hp', i: 0, j: 2 } }] })
    expect(p.values).toEqual([1, 2, 3])
    expect(p.tags).toEqual(['compare', null, 'compare'])
    expect(keysOf(p)).toEqual(keysOf(heap.fromValues('h', {}, makeReader(store({ h: ['list', []] })))))
  })
})

describe('intervals', () => {
  const iv = getComponent('intervals')

  it('reads tables and records, sweep and marks; rejected bars get hatching', () => {
    const read = makeReader(store({
      t: ['table', [[1, 4], [3, 5], [6, 8]]], r: ['records', [{ a: 0, b: 2 }, { a: 1, b: 3 }]], x: ['scalar', 4], bad: ['list', [1, 2]], dr: ['list', [1]],
    }))
    const p = iv.fromValues('t', { sweep: 'x', marks: [{ tag: 'reject', each: 'dr' }, { tag: 'done', at: 'x' }] }, read)
    expect(p.items.map((it) => [it.id, it.s, it.e, it.tag])).toEqual([[0, 1, 4, null], [1, 3, 5, 'reject'], [2, 6, 8, null]])
    expect([p.sweep, p.sweepLabel]).toEqual([4, 'x'])
    expect(iv.fromValues('r', { s: 'a', e: 'b' }, read).items.map((it) => [it.s, it.e])).toEqual([[0, 2], [1, 3]])
    expect(iv.fromValues('bad', {}, read).error.code).toBe('BIND_KIND')
    expect(iv.fromValues('t', { sweep: 'nope' }, read).error.code).toBe('BIND_MISSING')
    const nodes = iv.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.find((n) => n.key === '0:bar:1')).toMatchObject({ radius: expect.any(Number), tag: 'reject', src: { name: 't', at: 1 } })
    expect(nodes.some((n) => n.key.startsWith('0:hatch1:'))).toBe(true)
    expect(nodes.some((n) => n.key.startsWith('0:hatch0:'))).toBe(false)
    expect(nodes.find((n) => n.key === '0:sweeplabel:0').text).toBe('x')
  })

  it('builds the same shape from legacy state', () => {
    const state = { items: new Map([['a', { id: 'a', s: 0, e: 3, tag: 'done' }]]), sweep: 2 }
    const p = iv.fromLegacy({ id: 'iv', type: 'intervals', min: 0, max: 10 }, state)
    expect(p.items).toEqual([{ id: 'a', s: 0, e: 3, tag: 'done' }])
    expect([p.min, p.max, p.sweep]).toEqual([0, 10, 2])
    expect(keysOf(p)).toEqual(keysOf(iv.fromValues('t', {}, makeReader(store({ t: ['table', [[0, 1]]] })))))
    expect(checkScene(iv.build(p, BOX, makeEnv(0)))).toEqual([])
  })

  it('lays out non-overlapping lanes and clips hatching to the bar', () => {
    const l = intervalLayout([{ id: 0, s: 0, e: 4 }, { id: 1, s: 2, e: 5 }, { id: 2, s: 5, e: 6 }], null, null, null)
    expect([l.lo, l.hi, l.lanes]).toEqual([0, 6, 2])
    expect([l.lane.get('0'), l.lane.get('1'), l.lane.get('2')]).toEqual([0, 1, 0])
    for (const [x1, , x2] of hatchSegments(10, 40, 0, 12)) {
      expect(x1).toBeGreaterThanOrEqual(10)
      expect(x2).toBeLessThanOrEqual(40)
    }
  })
})

describe('composition checker with the second batch', () => {
  it('accepts K2 lines and binds them, and rejects a single path for vars', () => {
    const scene = [
      "kit.vars(['i', 'best'], { title: 'state' })",
      "kit.stack('st', { marks: [{ tag: 'active', at: 'i' }] })",
      "kit.queue('q')",
      "kit.map('seen', { empty: -1 })",
      "kit.heap('h')",
      "kit.intervals('iv', { s: 'a', e: 'b', sweep: 'x', sweepLabel: 'now', min: 0, max: 10 })",
      "kit.text('msg')",
    ]
    const recNames = new Set(['i', 'best', 'st', 'q', 'seen', 'h', 'iv', 'x', 'msg'])
    const { lines, violations } = checkComposition(scene, { recNames })
    expect(violations).toEqual([])
    const values = store({
      i: ['scalar', 0], best: ['scalar', 3], st: ['list', [1]], q: ['list', [2]], seen: ['dict', [[1, 2]]], h: ['list', [1, 2]],
      iv: ['records', [{ a: 0, b: 2 }]], x: ['scalar', 1], msg: ['scalar', 'ok'],
    })
    expect(bindLines(lines, values).filter((r) => r.error)).toEqual([])
    expect(checkComposition(["kit.vars('i')"], { recNames }).violations.map((v) => v.code)).toEqual(['SCENE_OPTION'])
  })
})

describe('intervals fixed layout', () => {
  const iv = getComponent('intervals')

  it('keeps the final range and lanes for earlier frames', () => {
    const read = (rows) => makeReader(store({ t: ['table', rows] }))
    const last = iv.fromValues('t', {}, read([[0, 4], [2, 6], [8, 20]]))
    const fixed = iv.layout(last)
    expect(fixed).toMatchObject({ lo: 0, hi: 20, lanes: 2, lane: { 0: 0, 1: 1, 2: 0 } })
    const early = iv.fromValues('t', {}, read([[0, 4], [2, 6]]))
    expect(layoutFor(early, fixed)).toMatchObject({ lo: 0, hi: 20, lanes: 2 })
    const a = iv.build(early, BOX, makeEnv(0, { layout: fixed })).find((n) => n.key === '0:bar:1')
    const b = iv.build(last, BOX, makeEnv(0, { layout: fixed })).find((n) => n.key === '0:bar:1')
    expect([a.x, a.w, a.y]).toEqual([b.x, b.w, b.y])
  })
})

describe('text', () => {
  const text = getComponent('text')

  it('shows a scalar and the legacy log text', () => {
    const read = makeReader(store({ m: ['scalar', 'pop'], l: ['list', [1]] }))
    const p = text.fromValues('m', {}, read)
    expect(p.text).toBe('pop')
    expect(text.fromValues('l', {}, read).error.code).toBe('BIND_KIND')
    const nodes = text.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.find((n) => n.key === '0:text:0').src).toEqual({ name: 'm', at: null })
    const legacy = text.fromLegacy({ id: 'log', type: 'log' }, { text: 'hello' })
    expect(keysOf(legacy)).toEqual(keysOf(p))
    expect(legacy.text).toBe('hello')
  })
})

describe('grid cell size', () => {
  it('grows cells up to CELL_MAX to fill a large box and enlarges short cell text', async () => {
    const { CELL_MAX } = await import('../components/grid.js')
    const grid = getComponent('grid')
    const read = makeReader(store({ g: ['table', [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 1234567], [0, 0, 0, 0, 0]]] }))
    const p = grid.fromValues('g', {}, read)
    const nodes = grid.build(p, { x: 0, y: 0, w: 600, h: 500 }, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const cell = nodes.find((n) => n.key === '0:cell:0,0')
    expect(cell.w).toBe(CELL_MAX - 1)
    expect(cell.size).toBe(18)
    expect(nodes.find((n) => n.key === '0:cell:2,4').size).toBeUndefined()
    const small = grid.build(p, { x: 0, y: 0, w: 120, h: 120 }, makeEnv(0)).find((n) => n.key === '0:cell:0,0')
    expect(small.w).toBeLessThan(40)
    expect(small.size).toBeUndefined()
  })
})
