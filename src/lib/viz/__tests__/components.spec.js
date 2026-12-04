import { describe, it, expect } from 'vitest'
import { getComponent, componentNames, byLegacyType, makeReader, makeEnv, parsePath } from '../registry.js'
import { checkScene } from '../core/node.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 400, h: 300 }

describe('registry', () => {
  it('collects components from the folder', () => {
    expect(componentNames()).toEqual(expect.arrayContaining(['array', 'grid']))
    expect(byLegacyType('array2d').name).toBe('grid')
  })

  it('reads nested paths', () => {
    const read = makeReader(store({ t: ['table', [[1, 2], [3, 4]]], d: ['dict', [['a', 5]]], r: ['records', [{ s: 1, e: 2 }]] }))
    expect(parsePath('a.b[2]')).toEqual(['a', '.b', 2])
    expect(parsePath('a[x]')).toBeNull()
    expect(read('t[1]')).toEqual({ kind: 'list', value: [3, 4] })
    expect(read('t[1][0]')).toEqual({ kind: 'scalar', value: 3 })
    expect(read('d.a')).toEqual({ kind: 'scalar', value: 5 })
    expect(read('r[0].e')).toEqual({ kind: 'scalar', value: 2 })
    expect(read('t[5]')).toBeUndefined()
    expect(read('nope')).toBeUndefined()
  })
})

describe('array', () => {
  const array = getComponent('array')

  it('resolves options from recorded values', () => {
    const read = makeReader(store({ a: ['list', [5, 3, 8]], i: ['scalar', 1], js: ['list', [0, 2]], w: ['list', [1, 2, 3]] }))
    const p = array.fromValues('a', {
      marks: [{ tag: 'compare', each: 'js' }, { tag: 'active', at: 'i' }],
      pointers: [{ name: 'i', at: 'i' }], ramp: 'w', labels: 'w', links: [{ from: 'i', to: 'js[1]' }], markers: [{ at: 'i', text: 'MID' }],
    }, read)
    expect(p.error).toBeUndefined()
    expect(p.tags).toEqual(['compare', 'active', 'compare'])
    expect(p.pointers).toEqual([{ name: 'i', at: 1, src: { name: 'i' } }])
    expect(p.ramp).toEqual([0, 0.5, 1])
    expect(p.links).toEqual([{ from: 1, to: 2 }])
    expect(p.markers).toEqual([{ at: 1, text: 'MID' }])
    expect(p.src.values).toEqual({ name: 'a' })
  })

  it('returns BIND_MISSING and BIND_KIND', () => {
    const read = makeReader(store({ a: ['list', [1]], s: ['scalar', 3], t: ['table', [[1]]] }))
    expect(array.fromValues('zz', {}, read).error.code).toBe('BIND_MISSING')
    expect(array.fromValues('s', {}, read).error.code).toBe('BIND_KIND')
    expect(array.fromValues('a', { marks: [{ tag: 'active', at: 'missing' }] }, read).error.code).toBe('BIND_MISSING')
    expect(array.fromValues('a', { labels: 't' }, read).error.code).toBe('BIND_KIND')
  })

  it('builds valid nodes with sources and the same props from legacy state', () => {
    const read = makeReader(store({ a: ['list', [1, 2, 3, 4]], p: ['scalar', 2] }))
    const p = array.fromValues('a', { pointers: [{ name: 'lo', at: 'p' }], links: [{ from: 'p', to: 'p' }] }, read)
    const nodes = array.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const cell = nodes.find((n) => n.key === '0:cell:2')
    expect(cell.src).toEqual({ name: 'a', at: 2 })
    expect(cell.text).toBe('3')
    expect(nodes.find((n) => n.key === '0:ptr:lo').src).toEqual({ name: 'p', at: 2 })

    const legacy = array.fromLegacy({ id: 'arr', type: 'array1d', size: 3 }, { values: [7, 8, 9], tags: [null, 'done', null], pointers: { lo: 0 } })
    expect(Object.keys(legacy).sort()).toEqual(Object.keys(p).sort())
    expect(checkScene(array.build(legacy, BOX, makeEnv(1)))).toEqual([])
  })
})

describe('grid', () => {
  const grid = getComponent('grid')

  it('accepts ragged tables and string rows, resolves [r, c] indices and walls', () => {
    const read = makeReader(store({
      g: ['table', [[1, 2, 3], [4]]], m: ['list', ['.#.', '#..']], cur: ['list', [1, 0]], path: ['table', [[0, 0], [0, 2]]],
    }))
    const p = grid.fromValues('g', { walls: 'm', marks: [{ tag: 'path', each: 'path' }, { tag: 'active', at: 'cur' }] }, read)
    expect(p.error).toBeUndefined()
    expect([p.rows, p.cols]).toEqual([2, 3])
    expect(p.values).toEqual([1, 2, 3, 4, null, null])
    expect(p.walls).toEqual([false, true, false, true, false, false])
    expect(p.tags).toEqual(['path', null, 'path', 'active', null, null])
    const nodes = grid.build(p, BOX, makeEnv(2))
    expect(checkScene(nodes)).toEqual([])
    expect(nodes.find((n) => n.key === '2:cell:0,1').fill).toBe('wall')
    expect(nodes.find((n) => n.key === '2:cell:1,0').src).toEqual({ name: 'g', at: [1, 0] })
  })

  it('rejects a mask of another shape', () => {
    const read = makeReader(store({ g: ['table', [[1, 2], [3, 4]]], bad: ['table', [[true]]] }))
    expect(grid.fromValues('g', { marks: [{ tag: 'done', mask: 'bad' }] }, read).error.code).toBe('BIND_KIND')
    expect(grid.fromValues('g', {}, makeReader(store({ g: ['list', [1, 2]] }))).error.code).toBe('BIND_KIND')
  })

  it('maps legacy array2d state with wall value', () => {
    const p = grid.fromLegacy({ id: 'b', type: 'array2d', rows: 2, cols: 2, wall: -1 }, { values: [0, -1, 2, 3], tags: [null, null, 'active', null] })
    expect(p.walls).toEqual([false, true, false, false])
    expect(checkScene(grid.build(p, BOX, makeEnv(0)))).toEqual([])
  })
})
