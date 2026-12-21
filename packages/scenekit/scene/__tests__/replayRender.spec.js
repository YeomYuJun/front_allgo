import { describe, it, expect } from 'vitest'
import { getComponent, makeReader, makeEnv } from '../registry.js'
import { checkScene } from '../node.js'
import { checkComposition } from '../compose.js'
import { rowPlan, WRAP_CW } from '../components/array.js'
import { treeParents, layoutGraph } from '../components/graph.js'
import { shownFloor, sentinelText, sentinelOver } from '../common.js'
import { VOID_TEXT, EMPTY_TEXT, INF } from '../text.js'
import { layoutBoxes } from '../layout.js'
import { changedKeys, decorate } from '../emphasis.js'
import { blendScenes } from '../../render/transition.js'

const store = (o) => new Map(Object.entries(o).map(([k, [kind, value]]) => [k, { kind, value }]))
const BOX = { x: 0, y: 0, w: 700, h: 400 }

describe('array wrapping', () => {
  it('keeps one row while cells stay readable and folds a long array', () => {
    expect(rowPlan(10, 700)).toMatchObject({ rows: 1, per: 10 })
    const plan = rowPlan(64, 700)
    expect(plan.rows).toBe(4)
    expect(plan.per).toBe(20)
    expect(plan.cw).toBeGreaterThanOrEqual(WRAP_CW)
    // 접은 줄이 상자 높이에 들어가지 않거나 줄 수가 상한을 넘으면 한 줄로 둔다
    expect(rowPlan(64, 700, 100)).toMatchObject({ rows: 1, per: 64 })
    expect(rowPlan(1024, 600)).toMatchObject({ rows: 1, per: 1024 })
  })

  it('moves cells, indexes, pointers and cuts to the folded row', () => {
    const array = getComponent('array')
    const values = Array.from({ length: 64 }, (_, i) => i)
    const read = makeReader(store({ a: ['list', values], p: ['scalar', 45], k: ['scalar', 40] }))
    const props = array.fromValues('a', { pointers: [{ name: 'p', at: 'p' }], cuts: [{ name: 'k', at: 'k' }] }, read)
    const nodes = array.build(props, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const cell = (i) => nodes.find((n) => n.key === `0:cell:${i}`)
    expect(cell(20).y).toBeGreaterThan(cell(19).y)
    expect(cell(20).x).toBe(cell(0).x)
    expect(cell(45).text).toBe('45')
    const ptr = nodes.find((n) => n.key === '0:ptrname:p')
    expect(ptr.y).toBeGreaterThan(cell(45).y)
    expect(ptr.y).toBeLessThan(cell(60).y)
    expect(Math.abs(ptr.x - (cell(45).x + cell(45).w / 2))).toBeLessThan(1)
    const cut = nodes.find((n) => n.key === '0:cut:k')
    expect(Math.abs(cut.x1 - cell(40).x)).toBeLessThan(1)
    expect(cut.y1).toBeLessThan(cell(40).y)
    expect(cut.y2).toBeGreaterThan(cell(40).y)
    // 높이 상한은 열의 폭에서 접힌 줄 수만큼 커진다
    expect(array.cap({ props, width: 700 })).toBeGreaterThan(array.cap({ props }))
    const boxes = layoutBoxes([{ area: 'main', weight: 1, cap: (w) => array.cap({ props, width: w }) }], 724, 900)
    expect(boxes[0].h).toBe(array.cap({ props, width: 700 }))
  })
})

describe('sentinel values', () => {
  it('shows only far larger sentinel values as infinity', () => {
    expect(shownFloor([1e18, 3, 7, 1e18])).toBe(1e18)
    expect(shownFloor([3, 500000])).toBeNull()
    expect(shownFloor([1, 3e9, 7e9, 9e9])).toBeNull()
    const text = sentinelText([0, 5, 1e9, -1e9])
    expect(text(1e9)).toBe(INF)
    expect(text(-1e9)).toBe(`-${INF}`)
    expect(text(5)).toBe('5')
  })

  it('uses the floor found in other frames when every cell is a sentinel', () => {
    const array = getComponent('array')
    const floor = sentinelOver([{ values: [1e18, 1e18] }, { values: [0, 4, 1e18] }])
    expect(floor).toBe(1e18)
    const props = array.fromValues('d', {}, makeReader(store({ d: ['list', [1e18, 1e18, 1e18]] })))
    const nodes = array.build(props, BOX, makeEnv(0, { sentinel: floor }))
    expect(nodes.find((n) => n.key === '0:cell:1').text).toBe(INF)
    expect(nodes.find((n) => n.key === '0:cell:1').src).toEqual({ name: 'd', at: 1 })
  })

  it('marks a variable only when it starts at the sentinel', () => {
    const vars = getComponent('vars')
    const rows = (best, ans) => ({ rows: [{ name: 'best', value: best }, { name: 'ans', value: ans }] })
    const floors = vars.sentinel([rows(1e18, 0), rows(12, 5), rows(7, 2e9)])
    expect(floors.get('best')).toBe(1e18)
    expect(floors.has('ans')).toBe(false)
  })
})

describe('recorded empty values', () => {
  it('draws an empty frame, not the not-recorded hint', () => {
    for (const name of ['queue', 'stack', 'array', 'heap']) {
      const comp = getComponent(name)
      const props = comp.fromValues('q', {}, makeReader(store({ q: ['list', []] })))
      const nodes = comp.build(props, { x: 0, y: 0, w: 300, h: 120 }, makeEnv(0))
      expect(checkScene(nodes)).toEqual([])
      expect(nodes.some((n) => n.text === VOID_TEXT && n.dash)).toBe(true)
      expect(nodes.some((n) => n.text === EMPTY_TEXT)).toBe(false)
    }
  })

  it('drops hints at once while the new content fades in', () => {
    const hint = { key: '0:empty:0', kind: 'text', x: 0, y: 0, text: EMPTY_TEXT, flow: 'hint' }
    const cell = { key: '0:cell:0', kind: 'rect', x: 0, y: 0, w: 10, h: 10, text: '1' }
    expect(blendScenes([hint], [cell], 0.3).map((n) => n.key)).toEqual(['0:cell:0'])
  })
})

describe('grid rows', () => {
  const grid = getComponent('grid')
  const table = [[0, 1, 2], [3, 4, 5], [6, 7, 8]]

  it('reads a scalar mark or pointer as a whole row', () => {
    const read = makeReader(store({ g: ['table', table], u: ['scalar', 2], j: ['scalar', 1] }))
    const props = grid.fromValues('g', { marks: [{ tag: 'active', at: 'u' }, { tag: 'compare', col: 'j' }], pointers: [{ name: 'u', at: 'u' }] }, read)
    expect(props.tags.every((t) => t === null)).toBe(true)
    expect(props.lineMarks.map(({ tag, row, col }) => ({ tag, row, col }))).toEqual([{ tag: 'active', row: 2, col: undefined }, { tag: 'compare', row: undefined, col: 1 }])
    expect(props.rowPointers.map((p) => p.row)).toEqual([2])
    const nodes = grid.build(props, BOX, makeEnv(0))
    expect(checkScene(nodes)).toEqual([])
    const band = nodes.find((n) => n.key === '0:linemark:r0')
    const first = nodes.find((n) => n.key === '0:cell:2,0'), lastCell = nodes.find((n) => n.key === '0:cell:2,2')
    expect(band.y).toBe(first.y)
    expect(band.x + band.w).toBeCloseTo(lastCell.x + lastCell.w)
  })

  it('keeps a scalar as a cell index on a list folded by shape', () => {
    const read = makeReader(store({ f: ['list', [0, 1, 2, 3, 4, 5]], i: ['scalar', 4] }))
    const props = grid.fromValues('f', { shape: [2, 3], marks: [{ tag: 'active', at: 'i' }] }, read)
    expect(props.tags[4]).toBe('active')
    expect(props.lineMarks).toEqual([])
  })

  it('accepts row and col marks on a grid line only', () => {
    const names = new Set(['g', 'u'])
    expect(checkComposition(["kit.grid('g', { marks: [{ tag: 'active', row: 'u' }] })"], { recNames: names }).violations).toEqual([])
    expect(checkComposition(["kit.array('g', { marks: [{ tag: 'active', row: 'u' }] })"], { recNames: names }).violations).toHaveLength(1)
  })

  it('keeps thinned headers on small cells', () => {
    const big = Array.from({ length: 9 }, () => Array.from({ length: 26 }, () => 0))
    const props = grid.fromValues('g', {}, makeReader(store({ g: ['table', big] })))
    const nodes = grid.build(props, { x: 0, y: 0, w: 300, h: 200 }, makeEnv(0))
    const cols = nodes.filter((n) => n.key.startsWith('0:col:'))
    expect(cols.length).toBeGreaterThan(5)
    expect(cols.length).toBeLessThan(26)
    expect(grid.fitSize(props, { x: 0, y: 0, w: 600, h: 400 })).toBeGreaterThan(grid.fitSize(props, { x: 0, y: 0, w: 300, h: 400 }))
  })
})

describe('graph', () => {
  it('lays a branching tree-shaped graph out as a tree', () => {
    const edges = [[0, 6], [0, 1], [1, 4], [1, 2], [2, 3], [4, 5], [6, 7], [7, 8]].map(([u, v]) => ({ u, v }))
    expect(treeParents(9, edges)).toEqual([-1, 0, 1, 2, 1, 4, 0, 6, 7])
    const ids = Array.from({ length: 9 }, (_, i) => String(i))
    const { pos } = layoutGraph(ids, edges)
    expect(pos['0'].y).toBe(0)
    expect(pos['1'].y).toBeGreaterThan(0)
    expect(pos['3'].y).toBeGreaterThan(pos['2'].y)
    // 순환이 있거나 한 줄로 이어진 그래프는 트리 배치를 쓰지 않는다
    expect(treeParents(3, [{ u: 0, v: 1 }, { u: 1, v: 2 }, { u: 2, v: 0 }])).toBeNull()
    expect(treeParents(4, [{ u: 0, v: 1 }, { u: 1, v: 2 }, { u: 2, v: 3 }])).toBeNull()
  })

  it('highlights the edge between the active node and a node whose value changed', () => {
    const node = (id, text, tag) => ({ key: `0:node:${id}`, kind: 'circle', cx: 0, cy: 0, r: 5, text, tag, src: { name: 'd', at: id } })
    const edge = { key: '0:edge:1-2', kind: 'line', x1: 0, y1: 0, x2: 1, y2: 1, stroke: 'muted', size: 1.5 }
    const prev = [edge, node(1, '0', 'active'), node(2, '9')]
    const cur = [edge, node(1, '0', 'active'), node(2, '4')]
    const out = decorate(cur, changedKeys(prev, cur))
    expect(out[0]).toMatchObject({ recent: true, stroke: 'accent' })
  })
})
