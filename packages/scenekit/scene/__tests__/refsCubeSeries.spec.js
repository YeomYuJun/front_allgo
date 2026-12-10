import { describe, it, expect } from 'vitest'
import { createTracer } from '../../trace/runtime.js'
import { createReplay } from '../../trace/replay.js'
import { validateTrace } from '../../trace/schema.js'
import { normalizeRecValue } from '../../trace/state.js'
import { getComponent, makeReader, makeEnv } from '../registry.js'
import { checkComposition } from '../compose.js'
import { historyOf } from '../../render/kitRenderer.js'

const box = { x: 0, y: 0, w: 400, h: 300 }
const lastValues = (env) => createReplay(env).at(env.frames.length).values

describe('linked objects recorded as refs', () => {
  it('flattens a linked list into nodes and edges and keeps object numbers across frames and names', () => {
    const { __t, envelope } = createTracer()
    const c = { val: 3, next: null }, b = { val: 2, next: c }, a = { val: 1, next: b }
    __t.rec({ head: null })
    __t.rec({ head: a, cur: b })
    a.next = c
    __t.rec({ head: a, cur: c })
    const env = envelope()
    expect(env.violations).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
    expect(env.meta.names).toEqual([{ name: 'head', kind: 'refs' }, { name: 'cur', kind: 'refs' }])
    const values = lastValues(env)
    const head = values.get('head').value
    expect(head.nodes).toEqual([1, 3])
    expect(head.edges).toEqual([[0, 1, 'next']])
    expect(head.parent).toEqual([-1, 0])
    // c 는 두 번째 기록에서 세 번째로 닿은 객체다. 번호가 그대로 남는다
    expect(head.ids).toEqual([0, 2])
    expect(values.get('cur').value.ids[0]).toBe(2)
  })

  it('follows arrays, Maps and child dictionaries, and reads a class instance', () => {
    class Trie { constructor(ch) { this.ch = ch; this.end = false; this.children = new Map() } }
    const root = new Trie('')
    root.children.set('a', new Trie('a'))
    root.children.get('a').children.set('b', new Trie('b'))
    const r = normalizeRecValue(root, 'trie')
    expect(r.kind).toBe('refs')
    expect(r.value.nodes).toEqual(['', 'a', 'b'])
    expect(r.value.edges).toEqual([[0, 1, 'a'], [1, 2, 'b']])
    const t = normalizeRecValue({ key: 5, left: { key: 2, left: null, right: null }, right: { key: 9, left: null, right: null } }, 't')
    expect(t.value.nodes).toEqual([5, 2, 9])
    expect(t.value.edges).toEqual([[0, 1, 'left'], [0, 2, 'right']])
    // 스칼라 값만 가진 일반 객체는 dict 그대로다
    expect(normalizeRecValue({ a: 1, b: 2 }, 'd').kind).toBe('dict')
  })

  it('takes a node recorded before it links to anything, and the same name once it links', () => {
    const { __t, envelope } = createTracer()
    const head = { val: 1, next: null }
    __t.rec({ head })
    head.next = { val: 2, next: null }
    __t.rec({ head })
    const env = envelope()
    expect(env.violations).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
    const replay = createReplay(env)
    expect(replay.at(1).values.get('head').value.nodes).toEqual([1])
    expect(replay.at(2).values.get('head').value.nodes).toEqual([1, 2])
  })

  it('draws refs with graph and tree and marks the node another name points at', () => {
    const c = { val: 3, next: null }, a = { val: 1, next: c }
    const { __t, envelope } = createTracer()
    __t.rec({ head: a, cur: c })
    const read = makeReader(lastValues(envelope()))
    const g = getComponent('graph').fromValues('head', { marks: [{ tag: 'active', at: 'cur' }] }, read)
    expect([g.values, g.tags, g.directed, g.edges.map((e) => [e.u, e.v, e.w])]).toEqual([[1, 3], [null, 'active'], true, [[0, 1, 'next']]])
    const t = getComponent('tree').fromValues('head', { marks: [{ tag: 'active', at: 'cur' }] }, read)
    expect([t.parents, t.values, t.tags]).toEqual([[-1, 0], [1, 3], [null, 'active']])
    expect(getComponent('tree').build(t, box, makeEnv(0)).length).toBeGreaterThan(0)
  })
})

describe('three-level arrays recorded as cube', () => {
  it('records a patch for one changed cell and replays it', () => {
    const { __t, envelope } = createTracer()
    const dp = [[[0, 0], [0, 0]], [[0, 0], [0, 0]], [[0, 0], [0, 0]]]
    __t.rec({ dp })
    dp[2][1][0] = 7
    __t.rec({ dp, k: 2 })
    const env = envelope()
    expect(env.violations).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
    expect(env.frames[1].args.set.dp).toEqual({ p: [[2, 1, 0, 7]] })
    const read = makeReader(lastValues(env))
    const grid = getComponent('grid')
    const g = grid.fromValues('dp', { layer: 'k' }, read)
    expect([g.rows, g.cols, g.values, g.title]).toEqual([2, 2, [0, 0, 7, 0], 'dp [2]'])
    expect(grid.fromValues('dp', {}, read).values).toEqual([0, 0, 0, 0])
    expect(grid.fromValues('dp[2]', {}, read).values).toEqual([0, 0, 7, 0])
    expect(checkComposition(["kit.grid('dp', { layer: 'k' })", "kit.grid('dp', { layer: 1 })"], { recNames: new Set(['dp', 'k']) }).violations).toEqual([])
  })
})

describe('grid shape for a flat array', () => {
  it('folds a flat list into rows, and a three-axis one into the slice at the fixed index', () => {
    // dist[(r * 3 + c) * 2 + k]: 2행 3열, 층 2개
    const flat = [0, 10, 1, 11, 2, 12, 3, 13, 4, 14, 5, 15]
    const read = makeReader(new Map([['d', { kind: 'list', value: flat }], ['R', { kind: 'scalar', value: 2 }], ['k', { kind: 'scalar', value: 1 }]]))
    const grid = getComponent('grid')
    const g = grid.fromValues('d', { shape: ['R', 3, 2], layerAxis: 2, layer: 'k' }, read)
    expect([g.rows, g.cols, g.values, g.title]).toEqual([2, 3, [10, 11, 12, 13, 14, 15], 'd [1]'])
    expect(grid.fromValues('d', { shape: [3, 4] }, read).values).toEqual(flat)
    expect(grid.fromValues('d', { shape: [3, 4] }, read).rows).toBe(3)
    expect(grid.fromValues('d', { shape: [5, 5] }, read).error.code).toBe('BIND_KIND')
    expect(checkComposition(["kit.grid('d', { shape: ['R', 3, 2], layerAxis: 2, layer: 'k' })"], { recNames: new Set(['d', 'R', 'k']) }).violations).toEqual([])
  })
})

describe('series', () => {
  it('reads the history of scalars up to the frame and draws one stepped line per name', () => {
    const { __t, envelope } = createTracer()
    __t.rec({ lo: 0, hi: 8 })
    __t.rec({ lo: 4 })
    __t.rec({ hi: 6 })
    __t.rec({ lo: 5 })
    const env = envelope()
    const history = historyOf(env)
    expect(history('lo', 4)).toEqual([[1, 0], [2, 4], [4, 5]])
    expect(history('lo', 2)).toEqual([[1, 0], [2, 4]])
    const series = getComponent('series')
    const read = makeReader(createReplay(env).at(3).values)
    const p = series.fromValues(['lo', 'hi'], {}, read, { k: 3, history: (path) => history(path, 3) })
    expect(p.lines.map((l) => [l.name, l.now, l.points])).toEqual([['lo', 4, [[1, 0], [2, 4]]], ['hi', 6, [[1, 8], [3, 6]]]])
    const nodes = series.build(p, box, makeEnv(0, { layout: series.layout(p) }))
    expect(nodes.filter((n) => n.kind === 'path')).toHaveLength(2)
    // 이력을 받지 못하면(게이트의 바인딩 검사) 지금 값만 갖는다
    expect(series.fromValues('lo', {}, read).lines[0].points).toEqual([[0, 4]])
    expect(checkComposition(["kit.series(['lo', 'hi'], { title: 'range' })"], { recNames: new Set(['lo', 'hi']) }).violations).toEqual([])
  })
})
