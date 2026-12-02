import { describe, it, expect } from 'vitest'
import { buildViewDecl, buildArgs, mergeViewDecl, validateTrace, LIMITS } from '../schema.js'

const grid = { id: 'dp', type: 'array2d', rows: 3, cols: 4 }
const codeOf = (fn) => { try { fn() } catch (e) { return e.code } return null }

describe('tracer schema', () => {
  it('accepts a well-formed trace', () => {
    const env = {
      meta: { views: [grid, { id: 'q', type: 'queue' }, { id: 'g', type: 'graph' }] },
      frames: [
        { op: 'array2d.set', args: { v: 'dp', at: [2, 3], value: 7 } },
        { op: 'group', args: { ops: [{ op: 'queue.pushBack', args: { v: 'q', value: '12345678901234567890' } }, { op: 'array2d.mark', args: { v: 'dp', at: [0, 0], tag: 'path' } }] } },
        { op: 'graph.mark', args: { v: 'g', target: ['a', 'b'], tag: 'done' } },
      ],
    }
    expect(validateTrace(env)).toEqual([])
  })

  it('rejects an unknown view type', () => {
    expect(codeOf(() => buildViewDecl('x', 'matrix', {}))).toBe('UNKNOWN_TYPE')
  })

  it('rejects a missing or unknown shape key and lets array sizes be omitted', () => {
    expect(codeOf(() => buildViewDecl('x', 'heap', {}))).toBe('BAD_SHAPE')
    expect(buildViewDecl('x', 'array1d', {})).toEqual({ id: 'x', type: 'array1d' })
    expect(codeOf(() => buildArgs({ id: 'x', type: 'array1d' }, 'set', [0, 1]))).toBe('BAD_SHAPE')
    expect(codeOf(() => buildArgs({ id: 'x', type: 'array2d' }, 'mark', [[0, 0], 'done']))).toBe('BAD_SHAPE')
    expect(codeOf(() => buildViewDecl('x', 'array1d', { size: 3, colour: 'red' }))).toBe('BAD_SHAPE')
  })

  it('rejects a shape that is too large', () => {
    expect(codeOf(() => buildViewDecl('x', 'array2d', { rows: 512, cols: 512 }))).toBe('SHAPE_TOO_LARGE')
  })

  it('rejects redeclaring a view with a different shape and too many views', () => {
    const m = new Map()
    mergeViewDecl(m, buildViewDecl('a', 'array1d', { size: 3 }))
    expect(mergeViewDecl(m, buildViewDecl('a', 'array1d', { size: 3 }))).toBe(false)
    expect(codeOf(() => mergeViewDecl(m, buildViewDecl('a', 'array1d', { size: 4 })))).toBe('VIEW_REDECLARED')
    for (let i = 1; i < LIMITS.maxViews; i++) mergeViewDecl(m, buildViewDecl(`v${i}`, 'log', {}))
    expect(codeOf(() => mergeViewDecl(m, buildViewDecl('extra', 'log', {})))).toBe('TOO_MANY_VIEWS')
  })

  it('rejects a verb that the view type does not have', () => {
    expect(codeOf(() => buildArgs(grid, 'swap', [0, 1]))).toBe('BAD_VERB')
  })

  it('rejects a wrong argument count', () => {
    expect(codeOf(() => buildArgs(grid, 'set', [[0, 0]]))).toBe('BAD_ARGS')
  })

  it('rejects a tag outside the fixed set', () => {
    expect(codeOf(() => buildArgs(grid, 'mark', [[0, 0], 'visited']))).toBe('BAD_TAG')
  })

  it('rejects whole arrays longer than 64 and objects as values', () => {
    expect(codeOf(() => buildArgs(grid, 'set', [[0, 0], new Array(65).fill(0)]))).toBe('BAD_VALUE')
    expect(codeOf(() => buildArgs(grid, 'set', [[0, 0], { a: 1 }]))).toBe('BAD_VALUE')
  })

  it('rejects an index outside the declared size and a non-integer index', () => {
    expect(codeOf(() => buildArgs(grid, 'set', [[3, 0], 1]))).toBe('OUT_OF_RANGE')
    expect(codeOf(() => buildArgs(grid, 'set', [[0.5, 0], 1]))).toBe('BAD_INDEX')
  })

  it('reports frames on undeclared views and malformed frames with their index', () => {
    const out = validateTrace({ meta: { views: [grid] }, frames: [{ op: 'array1d.set', args: { v: 'nope', at: 0, value: 1 } }, { op: 'x' }] })
    expect(out.map((v) => [v.code, v.frame])).toEqual([['UNKNOWN_VIEW', 0], ['BAD_FRAME', 1]])
  })
})
