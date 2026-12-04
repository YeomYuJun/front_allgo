import { describe, it, expect } from 'vitest'
import { parseLine, checkComposition, checkFormat, recNamesOf, treeViewsOf, bindLines } from '../compose.js'

const REC = new Set(['board', 'wall', 'dist', 'cur', 'start', 'goal', 'q'])
const codes = (scene, opts = {}) => checkComposition(scene, { recNames: REC, ...opts }).violations.map((v) => v.code)

describe('compose parse', () => {
  it('reads a call with literal arguments', () => {
    expect(parseLine("kit.grid('board', { title: 'maze', ramp: 'dist', marks: [{ tag: 'active', at: 'cur' }], n: -1 })")).toEqual({
      name: 'grid', arg: 'board', opts: { title: 'maze', ramp: 'dist', marks: [{ tag: 'active', at: 'cur' }], n: -1 },
    })
    expect(parseLine("kit.array('q')").opts).toEqual({})
  })

  it('passes the contract example', () => {
    const scene = ["kit.grid('board', { title: 'maze', walls: 'wall', ramp: 'dist', marks: [{ tag: 'active', at: 'cur' }], markers: [{ at: 'start', text: 'S' }, { at: 'goal', text: 'G' }] })"]
    const r = checkComposition(scene, { recNames: REC })
    expect(r.violations).toEqual([])
    expect(r.lines[0].names.sort()).toEqual(['board', 'cur', 'dist', 'goal', 'start', 'wall'])
  })
})

describe('compose static codes', () => {
  it('SCENE_EMPTY', () => {
    expect(codes([])).toEqual(['SCENE_EMPTY'])
    expect(codes(null)).toEqual(['SCENE_EMPTY'])
  })

  it('SCENE_PARSE', () => {
    expect(codes(['kit.grid(']))
      .toEqual(['SCENE_PARSE'])
    expect(codes(["grid('board')"])).toEqual(['SCENE_PARSE'])
    expect(codes(["kit.grid('board'); kit.array('q')"])).toEqual(['SCENE_PARSE'])
    expect(codes(Array(9).fill("kit.array('q')"))[0]).toBe('SCENE_PARSE')
  })

  it('SCENE_CALL', () => {
    expect(codes(["kit.sparkle('q')"])).toEqual(['SCENE_CALL'])
  })

  it('SCENE_ARG', () => {
    expect(codes(['kit.array(q)'])).toEqual(['SCENE_ARG'])
    expect(codes(["kit.array('q', { title: 'a' + 'b' })"])).toEqual(['SCENE_ARG'])
    expect(codes(["kit.array('q', { [x]: 1 })"])).toEqual(['SCENE_ARG'])
  })

  it('SCENE_OPTION', () => {
    expect(codes(["kit.array('q', { colour: 'red' })"])).toEqual(['SCENE_OPTION'])
    expect(codes(["kit.array('q', { marks: [{ tag: 'shiny', at: 'cur' }] })"])).toEqual(['SCENE_OPTION'])
    expect(codes(["kit.grid('board', { markers: [{ at: 'start', text: 'START' }] })"])).toEqual(['SCENE_OPTION'])
    expect(codes(["kit.array('q', { area: 'left' })"])).toEqual(['SCENE_OPTION'])
    expect(codes(["kit.array('q.slice(1)')"])).toEqual(['SCENE_OPTION'])
  })

  it('SCENE_REF', () => {
    expect(codes(["kit.array('missing')"])).toEqual(['SCENE_REF'])
    expect(codes(["kit.grid('board', { marks: [{ tag: 'active', at: 'nope[0]' }] })"])).toEqual(['SCENE_REF'])
  })
})

describe('compose helpers', () => {
  it('collects rec names and tree views from insertions', () => {
    const ins = [{ afterLine: 1, call: "__t.rec({ dp, 'i': i, best: Math.max(a, b) })" }, { afterLine: 2, call: "__t.view('calls', 'tree')" }, { afterLine: 3, call: '__t.begin()' }]
    expect([...recNamesOf(ins)].sort()).toEqual(['best', 'dp', 'i'])
    expect([...treeViewsOf(ins)]).toEqual(['calls'])
  })

  it('accepts oneOf and viewRef formats', () => {
    const paths = []
    expect(checkFormat('@calls', { oneOf: ['path', 'viewRef'] }, paths)).toBeNull()
    expect(checkFormat(['a', 'b.c'], { list: 'path' }, paths)).toBeNull()
    expect(paths).toEqual(['a', 'b.c'])
    expect(checkFormat(3, { oneOf: ['path', 'viewRef'] }, [])).toMatch(/one of/)
  })

  it('binds checked lines against a value store', () => {
    const { lines } = checkComposition(["kit.array('q', { marks: [{ tag: 'active', at: 'cur' }] })", "kit.grid('q')"], { recNames: REC })
    const values = new Map([['q', { kind: 'list', value: [1, 2] }], ['cur', { kind: 'scalar', value: 1 }]])
    const out = bindLines(lines, values)
    expect(out[0].props.tags).toEqual([null, 'active'])
    expect(out[1].error.code).toBe('BIND_KIND')
  })
})
