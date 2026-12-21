import { describe, it, expect } from 'vitest'
import { getComponent, makeReader, makeEnv, byLegacyType } from '../registry.js'
import { checkScene } from '../node.js'
import { edgeList, layoutGraph } from '../components/graph.js'
import { layoutTree, emptyByLeaves } from '../components/tree.js'
import { dataRange, niceStep, toPoints } from '../components/plane.js'
import { initState, applyOp } from '../../trace/state.js'
import { checkComposition, bindLines } from '../compose.js'

const store = (obj) => new Map(Object.entries(obj).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 480, h: 360 }
const byKey = (nodes) => new Map(nodes.map((n) => [n.key, n]))

describe('graph', () => {
  const graph = getComponent('graph')

  it('is registered for the legacy graph type', () => {
    expect(byLegacyType('graph').name).toBe('graph')
  })

  it('builds edges from an edge table or an adjacency list or matrix', () => {
    expect(edgeList(3, { edges: [[0, 1], [1, 2, 7], [2, 9], [1, 0]] }, false)).toEqual([
      { u: 0, v: 1, w: null, tag: null },
      { u: 1, v: 2, w: 7, tag: null },
    ])
    expect(edgeList(3, { edges: [[0, 1], [1, 0]] }, true)).toHaveLength(2)
    expect(edgeList(3, { adj: [[1, 2], [0], [0]] }, false).map((e) => [e.u, e.v])).toEqual([[0, 1], [0, 2]])
    expect(edgeList(3, { adj: [[0, 1, 0], [1, 0, 1], [0, 1, 0]] }, false).map((e) => [e.u, e.v, e.w])).toEqual([[0, 1, null], [1, 2, null]])
    expect(edgeList(3, { adj: [[0, 4, null], [4, 0, 9], [null, 9, 0]] }, false).map((e) => e.w)).toEqual([4, 9])
  })

  it('resolves values, labels, node and edge marks from recorded values', () => {
    const read = makeReader(store({
      dist: ['list', [0, 1, null, 2]], e: ['table', [[0, 1, 5], [1, 3, 2], [0, 2, 1]]], cur: ['scalar', 1],
      seen: ['list', [0]], tree: ['table', [[0, 1]]], name: ['list', ['a', 'b', 'c', 'd']],
    }))
    const p = graph.fromValues('dist', {
      edges: 'e', nodeLabels: 'name',
      marks: [{ tag: 'done', each: 'seen' }, { tag: 'active', at: 'cur' }, { tag: 'path', each: 'tree' }],
    }, read)
    expect(p.error).toBeUndefined()
    expect(p.tags).toEqual(['done', 'active', null, null])
    expect(p.labels).toEqual(['a', 'b', 'c', 'd'])
    expect(p.edges.find((x) => x.u === 0 && x.v === 1).tag).toBe('path')
    expect(p.edges.find((x) => x.u === 1 && x.v === 3).tag).toBe(null)
    const nodes = graph.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const k = byKey(nodes)
    expect(k.get('0:node:1')).toMatchObject({ kind: 'circle', text: '1', tag: 'active', src: { name: 'dist', at: 1 } })
    expect(k.get('0:edge:0-1').src).toEqual({ name: 'e', at: [0, 1] })
    expect(k.get('0:weight:0-1').text).toBe('5')
  })

  it('returns BIND_MISSING and BIND_KIND', () => {
    const read = makeReader(store({ d: ['list', [1, 2]], s: ['scalar', 1], l: ['list', ['x']] }))
    expect(graph.fromValues('nope', {}, read).error.code).toBe('BIND_MISSING')
    expect(graph.fromValues('s', {}, read).error.code).toBe('BIND_KIND')
    expect(graph.fromValues('d', { edges: 'nope' }, read).error.code).toBe('BIND_MISSING')
    expect(graph.fromValues('d', { nodeLabels: 'l' }, read).error.code).toBe('BIND_KIND')
  })

  it('gives the same props shape from a legacy graph view', () => {
    const decl = { id: 'g', type: 'graph', directed: false }
    const st = initState(decl)
    for (const [verb, args] of [['node', { id: 'A', label: null }], ['node', { id: 'B', label: null }], ['edge', { from: 'A', to: 'B', w: 3 }], ['visit', { id: 'A' }], ['relax', { from: 'A', to: 'B', value: 3 }]]) {
      applyOp(decl, st, verb, args)
    }
    const p = graph.fromLegacy(decl, st)
    const fresh = graph.fromValues('d', {}, makeReader(store({ d: ['list', [1]] })))
    expect(Object.keys(p).sort()).toEqual(Object.keys(fresh).sort())
    expect(p.values).toEqual(['A', 'B'])
    expect(p.labels).toEqual([null, 3])
    // relax 가 current 를 B 로 옮겨도 B 는 방문한 노드가 아니라 현재로 그리지 않는다
    expect(p.tags).toEqual(['done', null])
    expect(p.edges).toEqual([{ u: 0, v: 1, w: 3, tag: null }])
    // relax 가 있던 프레임: 출발 노드가 현재, 도착 노드는 compare, 그 간선은 active
    const hot = graph.fromLegacy(decl, st, { k: 5, ops: [{ op: 'graph.relax', args: { v: 'g', from: 'A', to: 'B', value: 3 } }] })
    expect(hot.tags).toEqual(['active', 'compare'])
    expect(hot.edges).toEqual([{ u: 0, v: 1, w: 3, tag: 'active' }])
    expect(checkScene(graph.build(p, BOX, makeEnv(1)))).toEqual([])
  })

  it('keeps node positions from the layout of the last frame', () => {
    const ids = Array.from({ length: 14 }, (_, i) => i)
    const lastEdges = ids.slice(1).map((i) => [i - 1, i])
    const at = (edges) => graph.fromValues('v', { edges: 'e' }, makeReader(store({ v: ['list', ids], e: ['table', edges] })))
    const last = at(lastEdges)
    const early = at([[0, 1], [0, 2]])
    const layout = graph.layout(last)
    expect(layout).toEqual(layoutGraph(last.ids, last.edges))
    const fixed = byKey(graph.build(early, BOX, makeEnv(0, { layout })))
    const final = byKey(graph.build(last, BOX, makeEnv(0, { layout })))
    const own = byKey(graph.build(early, BOX, makeEnv(0)))
    expect(fixed.get('0:node:5').cx).toBe(final.get('0:node:5').cx)
    const xy = (m, k) => [m.get(k).cx, m.get(k).cy]
    expect(xy(own, '0:node:5')).not.toEqual(xy(final, '0:node:5'))
  })
})

describe('tree', () => {
  const tree = getComponent('tree')

  it('reads a parent list with roots at -1 or pointing at themselves, and values below the nodes', () => {
    const read = makeReader(store({ par: ['list', [-1, 0, 0, 3, 1]], sz: ['list', [3, 2, 1, 1, 1]], x: ['scalar', 4] }))
    const p = tree.fromValues('par', { values: 'sz', marks: [{ tag: 'active', at: 'x' }] }, read)
    expect(p.error).toBeUndefined()
    expect(p.parents).toEqual([-1, 0, 0, 3, 1])
    expect(p.values).toEqual([0, 1, 2, 3, 4])
    expect(p.labels).toEqual([3, 2, 1, 1, 1])
    expect(p.tags[4]).toBe('active')
    const nodes = tree.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const k = byKey(nodes)
    expect(k.get('0:edge:4').src).toEqual({ name: 'par', at: 4 })
    expect(k.get('0:edge:3')).toBeUndefined()
    expect(k.get('0:label:0')).toMatchObject({ text: '3', src: { name: 'sz', at: 0 } })
    const lay = layoutTree(p.ids, p.parents)
    expect(lay.depth).toBe(2)
    expect(lay.pos['3']).toMatchObject({ y: 0 })
    expect(Object.values(lay.pos).every((q) => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1)).toBe(true)
  })

  it('places a heap array by index and survives a parent cycle', () => {
    const read = makeReader(store({ h: ['list', [1, 3, 2, 7]], cyc: ['list', [1, 0]] }))
    const p = tree.fromValues('h', { heapArray: true }, read)
    expect(p.parents).toEqual([-1, 0, 0, 1])
    expect(p.values).toEqual([1, 3, 2, 7])
    expect(byKey(tree.build(p, BOX, makeEnv(0))).get('0:node:3').src).toEqual({ name: 'h', at: 3 })
    const c = tree.fromValues('cyc', {}, read)
    expect(checkScene(tree.build(c, BOX, makeEnv(0)))).toEqual([])
  })

  it('reads a tree view through @id and gives the same props shape as a legacy tree view', () => {
    const decl = { id: 'calls', type: 'tree' }
    const st = initState(decl)
    applyOp(decl, st, 'child', { parent: null, id: 'f(3)', label: null })
    applyOp(decl, st, 'enter', { id: 'f(3)' })
    applyOp(decl, st, 'child', { parent: 'f(3)', id: 'f(2)', label: null })
    applyOp(decl, st, 'enter', { id: 'f(2)' })
    applyOp(decl, st, 'exit', { id: 'f(2)', value: 1 })
    const legacy = tree.fromLegacy(decl, st)
    expect(legacy.values).toEqual(['f(3)', 'f(2)'])
    expect(legacy.parents).toEqual([-1, 0])
    expect(legacy.tags).toEqual(['active', 'done'])
    expect(legacy.labels).toEqual([null, 1])
    const read = makeReader(new Map())
    const views = new Map([['calls', st]])
    const viaRef = tree.fromValues('@calls', {}, read, { views })
    expect(viaRef).toEqual({ ...legacy, title: 'calls' })
    const plain = tree.fromValues('p', {}, makeReader(store({ p: ['list', [-1]] })))
    expect(Object.keys(legacy).sort()).toEqual(Object.keys(plain).sort())
    expect(tree.fromValues('@other', {}, read, { views }).error.code).toBe('BIND_MISSING')
    expect(tree.fromValues('@calls', {}, read).error.code).toBe('BIND_MISSING')
    expect(checkScene(tree.build(legacy, BOX, makeEnv(2)))).toEqual([])
  })

  it('returns BIND_MISSING and BIND_KIND', () => {
    const read = makeReader(store({ p: ['list', [-1, 0]], t: ['table', [[1]]], v: ['list', [1]] }))
    expect(tree.fromValues('q', {}, read).error.code).toBe('BIND_MISSING')
    expect(tree.fromValues('t', {}, read).error.code).toBe('BIND_KIND')
    expect(tree.fromValues('p', { values: 'v' }, read).error.code).toBe('BIND_KIND')
  })

  it('keeps node positions from the layout of the last frame', () => {
    const at = (par) => tree.fromValues('p', {}, makeReader(store({ p: ['list', par] })))
    const last = at([-1, 0, 0, 1, 1, 2])
    const early = at([-1, 0, -1, -1, -1, -1])
    const layout = tree.layout(last)
    const fixed = byKey(tree.build(early, BOX, makeEnv(0, { layout })))
    const final = byKey(tree.build(last, BOX, makeEnv(0, { layout })))
    const own = byKey(tree.build(early, BOX, makeEnv(0)))
    for (const i of [0, 3, 5]) {
      expect([fixed.get(`0:node:${i}`).cx, fixed.get(`0:node:${i}`).cy]).toEqual([final.get(`0:node:${i}`).cx, final.get(`0:node:${i}`).cy])
    }
    expect(own.get('0:node:3').cy).not.toBe(final.get('0:node:3').cy)
  })
})

describe('plane', () => {
  const plane = getComponent('plane')

  it('reads points from rows or records and computes a data range and tick step', () => {
    expect(toPoints([[1, 2], [3, null]])).toEqual([[1, 3], [2, null]])
    expect(toPoints([{ x: 1, y: 2 }])).toEqual([[1], [2]])
    expect(toPoints([1, 2])).toBeNull()
    expect(dataRange([1, 4], [2, 2])).toEqual({ xmin: 1, xmax: 4, ymin: 1, ymax: 3 })
    expect(dataRange([], [])).toEqual({ xmin: -1, xmax: 1, ymin: -1, ymax: 1 })
    expect(niceStep(10)).toBe(2)
    expect(niceStep(0.7)).toBe(0.2)
  })

  it('builds points, segments, a polygon and axes with sources', () => {
    const read = makeReader(store({
      pts: ['table', [[0, 0], [4, 0], [4, 3], [0, 3]]], hull: ['list', [0, 1, 2, 3]], seg: ['table', [[0, 2], [1, 9]]], i: ['scalar', 2],
      rec: ['records', [{ x: 1, y: 1 }]],
    }))
    const p = plane.fromValues('pts', { polygon: 'hull', segments: 'seg', marks: [{ tag: 'active', at: 'i' }], markers: [{ at: 'i', text: 'P' }] }, read)
    expect(p.error).toBeUndefined()
    expect(p.segments).toEqual([[0, 2]])
    const nodes = plane.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const k = byKey(nodes)
    expect(k.get('0:polygon:0')).toMatchObject({ kind: 'path', closed: true })
    expect(k.get('0:polygon:0').points).toHaveLength(4)
    expect(k.get('0:point:2')).toMatchObject({ tag: 'active', src: { name: 'pts', at: 2 } })
    // x, y 축척이 같다
    const w = k.get('0:point:1').cx - k.get('0:point:0').cx, h = k.get('0:point:0').cy - k.get('0:point:3').cy
    expect(w / 4).toBeCloseTo(h / 3)
    expect(nodes.some((n) => n.key.startsWith('0:xnum:'))).toBe(true)
    expect(plane.fromValues('rec', {}, read).xs).toEqual([1])
    expect(plane.fromValues('nope', {}, read).error.code).toBe('BIND_MISSING')
    expect(plane.fromValues('i', {}, read).error.code).toBe('BIND_KIND')
  })

  it('keeps the axis range from the layout of the last frame', () => {
    const at = (pts) => plane.fromValues('p', {}, makeReader(store({ p: ['table', pts] })))
    const last = at([[0, 0], [10, 0], [10, 10]])
    const early = at([[0, 0], [1, 1]])
    const layout = plane.layout(last)
    expect(layout).toEqual({ xmin: 0, xmax: 10, ymin: 0, ymax: 10 })
    const fixed = byKey(plane.build(early, BOX, makeEnv(0, { layout })))
    const final = byKey(plane.build(last, BOX, makeEnv(0, { layout })))
    const own = byKey(plane.build(early, BOX, makeEnv(0)))
    expect(fixed.get('0:point:0').cx).toBe(final.get('0:point:0').cx)
    const xy = (m, k) => [m.get(k).cx, m.get(k).cy]
    expect(xy(fixed, '0:point:0')).toEqual(xy(final, '0:point:0'))
    expect(xy(own, '0:point:1')).not.toEqual(xy(fixed, '0:point:1'))
  })
})

describe('composition checker with graph, tree and plane lines', () => {
  it('accepts their options and binds them', () => {
    const scene = [
      "kit.graph('dist', { edges: 'e', directed: true, nodeLabels: 'name', marks: [{ tag: 'path', each: 'used' }, { tag: 'active', at: 'cur' }] })",
      "kit.tree('@calls', { title: 'calls' })",
      "kit.tree('par', { values: 'sz', area: 'side' })",
      "kit.plane('pts', { polygon: 'hull', segments: 'seg', labels: 'name4' })",
    ]
    const recNames = new Set(['dist', 'e', 'name', 'used', 'cur', 'par', 'sz', 'pts', 'hull', 'seg', 'name4'])
    const { lines, violations } = checkComposition(scene, { recNames, treeViews: new Set(['calls']) })
    expect(violations).toEqual([])
    expect(checkComposition(["kit.tree('@nope')"], { recNames, treeViews: new Set() }).violations[0].code).toBe('SCENE_REF')
    expect(checkComposition(["kit.plane('pts', { walls: 'x' })"], { recNames }).violations[0].code).toBe('SCENE_OPTION')

    const decl = { id: 'calls', type: 'tree' }
    const st = initState(decl)
    applyOp(decl, st, 'child', { parent: null, id: 1, label: null })
    const values = store({
      dist: ['list', [0, 2, 5]], e: ['table', [[0, 1, 2], [1, 2, 3]]], name: ['list', ['s', 'a', 'b']], used: ['table', [[0, 1]]], cur: ['scalar', 1],
      par: ['list', [-1, 0]], sz: ['list', [2, 1]], pts: ['table', [[0, 0], [1, 0], [0, 1], [1, 1]]], hull: ['list', [0, 1, 3, 2]], seg: ['table', [[0, 3]]], name4: ['list', ['a', 'b', 'c', 'd']],
    })
    const bound = bindLines(lines, values, new Map([['calls', st]]))
    expect(bound.map((b) => b.error)).toEqual([undefined, undefined, undefined, undefined])
  })
})

describe('graph, tree and plane demos', () => {
  const kindOf = (v) => (Array.isArray(v) ? (v.length && v.every(Array.isArray) ? 'table' : 'list') : 'scalar')
  it('bind and build valid scenes on every frame', async () => {
    const demos = [
      ...(await import('../../../../src/components/dev/demos/graph.js')).default,
      ...(await import('../../../../src/components/dev/demos/tree.js')).default,
      ...(await import('../../../../src/components/dev/demos/plane.js')).default,
    ]
    for (const d of demos) {
      for (const [k, s] of d.states.entries()) {
        const read = makeReader(new Map(Object.entries(s).map(([name, value]) => [name, { kind: kindOf(value), value }])))
        d.scene.forEach((line, i) => {
          const comp = getComponent(line.kit)
          const p = comp.fromValues(line.ref, line.opts, read)
          expect(p.error, `${d.id} frame ${k} line ${i}`).toBeUndefined()
          expect(checkScene(comp.build(p, BOX, makeEnv(i))), `${d.id} frame ${k} line ${i}`).toEqual([])
        })
      }
    }
    const hull = demos.find((d) => d.id === 'plane-hull')
    expect(hull.states[0].pts).toHaveLength(20)
    expect(hull.states.at(-1).hull.length).toBeGreaterThanOrEqual(3)
  })
})

describe('tree empty nodes and plane origin labels', () => {
  it('draws nodes holding the empty value as dashed circles without text', () => {
    const tree = getComponent('tree')
    const read = makeReader(store({ t: ['list', [18, 18, 0, 11, 7, 0, 0]], p: ['list', [-1, 0, 0]], v: ['list', [5, -1, 2]] }))
    const p = tree.fromValues('t', { heapArray: true, empty: 0 }, read)
    expect(p.empties).toEqual([false, false, true, false, false, true, true])
    const k = byKey(tree.build(p, BOX, makeEnv(0)))
    expect(checkScene([...k.values()])).toEqual([])
    expect(k.get('0:node:2')).toMatchObject({ text: '', fill: 'bg', stroke: 'muted', dash: true })
    expect(k.get('0:node:1').text).toBe('18')
    expect(k.get('0:edge:5').dash).toBe(true)
    // 부모 목록이면 values 의 값으로 판정한다
    expect(tree.fromValues('p', { values: 'v', empty: -1 }, read).empties).toEqual([false, true, false])
    expect(tree.fromValues('t', { heapArray: true }, read).empties).toBeNull()
    expect(checkComposition(["kit.tree('t', { heapArray: true, empty: 0 })"], { recNames: new Set(['t']) }).violations).toEqual([])
  })

  it('writes one origin label below the left of the origin instead of a 0 on each axis', () => {
    const plane = getComponent('plane')
    const p = plane.fromValues('p', {}, makeReader(store({ p: ['table', [[0, 0], [4, 0], [4, 4], [2, 2]]] })))
    const nodes = plane.build(p, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const k = byKey(nodes)
    expect(k.get('0:xnum:0')).toBeUndefined()
    expect(k.get('0:ynum:0')).toBeUndefined()
    const o = k.get('0:origin:0'), pt = k.get('0:point:0')
    expect(o.text).toBe('0')
    expect(o.x).toBeLessThan(pt.cx)
    expect(o.y).toBeGreaterThan(pt.cy)
    // 원점이 범위 밖이면 원점 글자는 없고 0 이 아닌 눈금은 그대로다
    const q = plane.fromValues('p', {}, makeReader(store({ p: ['table', [[5, 5], [9, 9]]] })))
    const kq = byKey(plane.build(q, BOX, makeEnv(0)))
    expect(kq.get('0:origin:0')).toBeUndefined()
    expect([...kq.keys()].some((x) => x.startsWith('0:xnum:'))).toBe(true)
  })
})

describe('tree leaves option', () => {
  it('empties padding nodes from the real leaf count and keeps a real 0 leaf', () => {
    const tree = getComponent('tree')
    // p13 모양: 잎 8칸(size 8)에 실제 원소 5개, 다섯째 원소가 0
    const t = [18, 18, 0, 11, 7, 0, 0, 1, 10, 3, 4, 0, 0, 0, 0]
    const read = makeReader(store({ t: ['list', t], n: ['scalar', 5] }))
    const p = tree.fromValues('t', { heapArray: true, leaves: 'n' }, read)
    // 2번 노드는 잎 4..7 을 덮고 잎 4 가 실제 원소라 비지 않는다. 6번(잎 6..7)과 잎 12..14 만 빈 노드다
    expect(p.empties).toEqual([false, false, false, false, false, false, true, false, false, false, false, false, true, true, true])
    const k = byKey(tree.build(p, BOX, makeEnv(0)))
    expect(k.get('0:node:11').text).toBe('0')
    expect(k.get('0:node:12')).toMatchObject({ text: '', dash: true })
    expect(tree.fromValues('t', { heapArray: true, leaves: 8 }, read).empties.every((x) => !x)).toBe(true)
    expect(tree.fromValues('t', { heapArray: true, leaves: 'zz' }, read).error.code).toBe('BIND_MISSING')
    expect(checkComposition(["kit.tree('t', { heapArray: true, leaves: 'n' })", "kit.tree('t', { heapArray: true, leaves: 5 })"], { recNames: new Set(['t', 'n']) }).violations).toEqual([])
  })

  it('uses the middle split on [0, leaves - 1] for an array that is not a padded complete tree', () => {
    // 4n 배열(n = 3, 0-기반으로 11칸): 0[0,2] 1[0,1] 2[2,2] 3[0,0] 4[1,1], 나머지는 재귀가 닿지 않는다
    expect(emptyByLeaves(11, 3)).toEqual([false, false, false, false, false, true, true, true, true, true, true])
    // 길이 7 은 채운 완전 이진 트리(잎 4칸)라 실제 원소가 없는 잎 3(6번 칸)만 빈 노드다
    expect(emptyByLeaves(7, 3)).toEqual([false, false, false, false, false, false, true])
    expect(emptyByLeaves(7, 'x')).toBeNull()
  })
})
