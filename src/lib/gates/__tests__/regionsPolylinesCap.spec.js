import { describe, it, expect } from 'vitest'
import { getComponent, makeReader, makeEnv } from '@allgomath/scenekit/scene/registry.js'
import { checkComposition } from '@allgomath/scenekit/scene/compose.js'
import { layoutBoxes, PAD, GAP } from '@allgomath/scenekit/scene/layout.js'
import { toRects } from '@allgomath/scenekit/scene/components/grid.js'
import { validate } from '../../irGen.js'
import { createTracer } from '@allgomath/scenekit/trace/runtime.js'
import { instrument } from '@allgomath/scenekit/trace/insert.js'
import { createReplay } from '@allgomath/scenekit/trace/replay.js'

const reader = (obj) => makeReader(new Map(Object.entries(obj)))
const table = (value) => ({ kind: 'table', value })
const list = (value) => ({ kind: 'list', value })

describe('grid regions', () => {
  it('clips rectangles to the grid and reads one rectangle or a table of them', () => {
    expect(toRects([1, 1, 2], 4, 4)).toEqual([{ r: 1, c: 1, h: 2, w: 2 }])
    expect(toRects([[0, 0, 1, 3], [3, 3, 5, 5], [9, 9, 1]], 4, 4)).toEqual([{ r: 0, c: 0, h: 1, w: 3 }, { r: 3, c: 3, h: 1, w: 1 }])
    expect(toRects([0, 0], 4, 4)).toEqual([])
  })

  it('tags the cells inside a region, keeps marks on top and draws an outline', () => {
    const grid = getComponent('grid')
    const read = reader({ g: table([[0, 0, 0], [0, 0, 0], [0, 0, 0]]), box: list([0, 0, 2]), cur: list([0, 0]) })
    const props = grid.fromValues('g', { regions: [{ tag: 'candidate', rect: 'box' }], marks: [{ tag: 'active', at: 'cur' }] }, read)
    expect(props.tags).toEqual(['active', 'candidate', null, 'candidate', 'candidate', null, null, null, null])
    const nodes = grid.build(props, { x: 0, y: 0, w: 300, h: 300 }, makeEnv(0))
    expect(nodes.filter((n) => n.kind === 'path' && n.closed)).toHaveLength(1)
  })

  it('passes the composition check and rejects an unknown region key', () => {
    const recNames = new Set(['g', 'box'])
    expect(checkComposition(["kit.grid('g', { regions: [{ tag: 'active', rect: 'box' }] })"], { recNames }).violations).toEqual([])
    const bad = checkComposition(["kit.grid('g', { regions: [{ tag: 'active', at: 'box' }] })"], { recNames }).violations
    expect(bad[0].code).toBe('SCENE_OPTION')
  })
})

describe('plane polylines', () => {
  it('draws each index list as an open path', () => {
    const plane = getComponent('plane')
    const read = reader({ pts: table([[0, 0], [1, 0], [1, 1], [0, 1]]), lower: list([0, 1, 2]), upper: list([2, 3]) })
    const props = plane.fromValues('pts', { polylines: ['lower', 'upper'] }, read)
    expect(props.polylines.map((p) => p.points)).toEqual([[0, 1, 2], [2, 3]])
    const paths = plane.build(props, { x: 0, y: 0, w: 300, h: 300 }, makeEnv(0)).filter((n) => n.kind === 'path')
    expect(paths.map((n) => [n.closed, n.points.length])).toEqual([[false, 3], [false, 2]])
  })
})

describe('layout caps', () => {
  it('gives a capped line its cap and the rest of the column to the other lines', () => {
    const H = 400
    const boxes = layoutBoxes([{ area: 'main', weight: 1, cap: 60 }, { area: 'main', weight: 3 }], 400, H)
    expect(boxes[0].h).toBe(60)
    expect(boxes[1].h).toBe(H - 2 * PAD - GAP - 60)
  })

  it('centers the stack in the column when every line is capped', () => {
    const boxes = layoutBoxes([{ area: 'main', weight: 1, cap: 50 }, { area: 'main', weight: 1, cap: 60 }], 400, 400)
    const top = PAD + (400 - 2 * PAD - (50 + GAP + 60)) / 2
    expect(boxes.map((b) => [b.y, b.h])).toEqual([[top, 50], [top + 50 + GAP, 60]])
  })

  it('array, vars and text give a cap', () => {
    expect(getComponent('array').cap()).toBeGreaterThan(0)
    expect(getComponent('vars').cap({ arg: ['a', 'b', 'c'] })).toBeGreaterThan(getComponent('vars').cap({ arg: ['a'] }))
    expect(getComponent('grid').cap({ props: { rows: 3 } })).toBeGreaterThan(getComponent('grid').cap({ props: { rows: 2 } }))
    expect(getComponent('tree').cap).toBeUndefined()
  })
})

describe('tree call and ret', () => {
  it('builds the call tree from the call stack without ids from the caller', () => {
    const { __t, envelope } = createTracer()
    __t.view('calls', 'tree')
    __t.call('calls', 'f(2)')
    __t.call('calls', 'f(1)')
    __t.ret('calls', 1)
    __t.call('calls', 'f(1)')
    __t.ret('calls', 1)
    __t.ret('calls', 2)
    const env = envelope()
    expect(env.violations).toBeUndefined()
    const st = createReplay(env).at(env.frames.length).views.get('calls')
    const nodes = st.order.map((k) => st.nodes.get(k))
    expect(nodes.map((n) => [n.label, n.parent === null ? null : st.nodes.get(n.parent).label, n.value, n.exited])).toEqual([
      ['f(2)', null, 2, true], ['f(1)', 'f(2)', 1, true], ['f(1)', 'f(2)', 1, true],
    ])
    expect(st.callStack).toEqual([])
  })
})

describe('call insertion at the start of a function body', () => {
  const SRC = [
    'const out = []',
    'function quad(size) {',
    '  if (size === 1) {',
    "    return 'x'",
    '  }',
    "  return '(' + quad(size / 2) + quad(size / 2) + ')'",
    '}',
    'out.push(quad(4))',
  ].join('\n')

  it('closes every call when the function returns through a line that holds the recursive calls', () => {
    const res = instrument(SRC, { insertions: [
      { afterLine: 1, call: "__t.view('calls', 'tree')" },
      { afterLine: 1, call: '__t.rec({ out })' },
      { afterLine: 2, call: "__t.call('calls', 'size ' + size)" },
    ] }, { mode: 'kit' })
    expect(res.violations).toEqual([])
    const { __t, envelope } = createTracer()
    new Function('__t', res.code)(__t)
    const env = envelope()
    expect(env.violations).toBeUndefined()
    const st = createReplay(env).at(env.frames.length).views.get('calls')
    const nodes = st.order.map((k) => st.nodes.get(k))
    expect(nodes.map((n) => n.label)).toEqual(['size 4', 'size 2', 'size 1', 'size 1', 'size 2', 'size 1', 'size 1'])
    expect(nodes.map((n) => n.children.length)).toEqual([2, 2, 0, 0, 2, 0, 0])
    expect(nodes.every((n) => n.exited)).toBe(true)
    expect(st.callStack).toEqual([])
  })
})

describe('input reader repeat that reads no line', () => {
  it('stops after one repetition instead of running the whole count', () => {
    const ir = {
      vars: [{ name: 'n', type: 'int', min: 1, max: '1000000000000' }],
      input: [{ line: ['n'] }, { repeat: 'n', body: [] }],
    }
    const t0 = Date.now()
    expect(validate(ir, '1000000000000\n').ok).toBe(true)
    expect(Date.now() - t0).toBeLessThan(1000)
  })
})
