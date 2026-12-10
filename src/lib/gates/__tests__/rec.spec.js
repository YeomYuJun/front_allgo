import { describe, it, expect } from 'vitest'
import { createTracer } from '@allgomath/scenekit/trace/runtime.js'
import { validateTrace, LIMITS } from '@allgomath/scenekit/trace/schema.js'
import { instrument } from '@allgomath/scenekit/trace/insert.js'
import { tracerPrelude } from '../traceGate.js'

const codes = (env) => (env.violations || []).map((v) => v.code)

describe('__t.rec values', () => {
  it('normalizes each kind and lists names with their kind', () => {
    const { __t, envelope } = createTracer()
    __t.__l(2)
    __t.rec({
      n: 10n ** 20n,
      xs: new Int32Array([3, 1, 2]),
      seen: new Set(['a', 'b']),
      grid: [[1, 2], [3]],
      m: new Map([[1, 'x'], ['k', null]]),
      o: { a: 1, b: true },
      rs: [{ s: 1, e: 4 }, { s: 2, e: 3 }],
    })
    const env = envelope()
    expect(env.frames).toEqual([{
      op: 'rec',
      args: {
        set: {
          n: '100000000000000000000',
          xs: [3, 1, 2],
          seen: ['a', 'b'],
          grid: [[1, 2], [3]],
          m: [[1, 'x'], ['k', null]],
          o: [['a', 1], ['b', true]],
          rs: [{ s: 1, e: 4 }, { s: 2, e: 3 }],
        },
      },
      line: 2,
    }])
    expect(env.meta.names).toEqual([
      { name: 'n', kind: 'scalar' }, { name: 'xs', kind: 'list' }, { name: 'seen', kind: 'list' },
      { name: 'grid', kind: 'table' }, { name: 'm', kind: 'dict' }, { name: 'o', kind: 'dict' }, { name: 'rs', kind: 'records' },
    ])
    expect(env.violation).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
  })

  it('copies values at call time and records a frame only when a name changed', () => {
    const { __t, envelope } = createTracer()
    const a = [1, 2, 3]
    __t.rec({ a })
    a[0] = 9
    __t.rec({ a: [9, 2, 3] })
    __t.rec({ a: [9, 2, 3] })
    const env = envelope()
    expect(env.frames.length).toBe(2)
    expect(env.frames[0].args.set.a).toEqual([1, 2, 3])
    expect(env.frames[1].args.set.a).toEqual({ p: [[0, 9]] })
  })

  it('accepts length changes as a list patch with n, and table shape changes as a full value', () => {
    const { __t, envelope } = createTracer()
    const st = [1, 2, 3, 4]
    __t.rec({ st, t: [[0, 0], [0, 0]] })
    __t.rec({ st: [1, 2, 3, 4, 5], t: [[0, 0], [0, 7]] })
    __t.rec({ st: [1, 2], t: [[0, 0], [0, 7], [1, 1]] })
    const env = envelope()
    expect(env.frames[1].args.set).toEqual({ st: { p: [[4, 5]], n: 5 }, t: { p: [[1, 1, 7]] } })
    expect(env.frames[2].args.set).toEqual({ st: { p: [], n: 2 }, t: [[0, 0], [0, 7], [1, 1]] })
    expect(validateTrace(env)).toEqual([])
  })

  it('skips only the offending name on unsupported values, kind changes and size limits', () => {
    const { __t, envelope } = createTracer()
    __t.rec({ a: 1, b: [1] })
    __t.rec({ a: [1, 2], b: [2], c: { x: [1] }, d: new Array(LIMITS.maxRecItems + 1).fill(0) })
    const env = envelope()
    expect(codes(env)).toEqual(['REC_KIND', 'REC_VALUE', 'REC_TOO_LARGE'])
    expect(env.frames[1].args.set).toEqual({ b: [2] })
    expect(env.meta.names.map((n) => n.name)).toEqual(['a', 'b'])
  })

  it('limits the number of names', () => {
    const { __t, envelope } = createTracer()
    const obj = {}
    for (let i = 0; i <= LIMITS.maxRecNames; i++) obj[`v${i}`] = i
    __t.rec(obj)
    const env = envelope()
    expect(codes(env)).toEqual(['REC_TOO_LARGE'])
    expect(env.meta.names.length).toBe(LIMITS.maxRecNames)
  })

  it('leaves an empty array undecided until the next record', () => {
    const { __t, envelope } = createTracer()
    __t.rec({ q: [], w: [] })
    __t.rec({ q: [[1]], w: 5 })
    __t.rec({ q: [] })
    const env = envelope()
    expect(codes(env)).toEqual(['REC_KIND'])
    expect(env.meta.names).toEqual([{ name: 'q', kind: 'table' }, { name: 'w', kind: 'list' }])
  })

  it('puts rec into the group between begin and end', () => {
    const { __t, envelope } = createTracer()
    __t.view('t', 'tree')
    __t.__l(4); __t.begin()
    __t.child('t', null, 1)
    __t.rec({ i: 1 })
    __t.end()
    const env = envelope()
    expect(env.frames).toEqual([{ op: 'group', args: { ops: [{ op: 'tree.child', args: { v: 't', parent: null, id: 1 } }, { op: 'rec', args: { set: { i: 1 } } }] }, line: 4 }])
    expect(env.meta.unverifiedViews).toEqual(['t'])
    expect(validateTrace(env)).toEqual([])
  })

  it('keeps a 40x40 table updated cell by cell under the byte limit', () => {
    const { __t, envelope } = createTracer()
    const dp = Array.from({ length: 40 }, () => new Array(40).fill(0))
    for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) { dp[r][c] = r + c; __t.rec({ dp }) }
    const env = envelope()
    expect(env.violation).toBeUndefined()
    expect(env.frames.length).toBe(1600)
    expect(JSON.stringify(env).length).toBeLessThan(LIMITS.maxBytes / 20)
  })

  it('charges compared cells to the sync budget', () => {
    const { __t } = createTracer()
    const dp = Array.from({ length: 50 }, () => new Array(50).fill(0))
    let code = null
    try { for (let k = 0; k < 2500; k++) { dp[k % 50][Math.floor(k / 50)] = k + 1; __t.rec({ dp }) } } catch (e) { code = e.code }
    expect(code).toBe('SYNC_BUDGET')
  })

  it('does not add meta.names to traces without rec', () => {
    const { __t, envelope } = createTracer()
    __t.view('a', 'array1d', { size: 1 })
    __t.set('a', 0, 1)
    expect('names' in envelope().meta).toBe(false)
  })

  it('rejects malformed rec frames in validateTrace', () => {
    const meta = { views: [], names: [{ name: 'a', kind: 'list' }] }
    expect(validateTrace({ meta, frames: [{ op: 'rec', args: { set: { b: 1 } } }] })[0].code).toBe('BAD_FRAME')
    expect(validateTrace({ meta, frames: [{ op: 'rec', args: { set: { a: { p: [[0]] } } } }] })[0].code).toBe('BAD_FRAME')
    expect(validateTrace({ meta, frames: [{ op: 'rec', args: { set: {} } }] })[0].code).toBe('BAD_FRAME')
  })

  it('runs rec inside the sandbox prelude body', () => {
    const { globals, collect } = new Function(tracerPrelude({}))()
    globals.__t.rec({ a: [1] })
    expect(collect().frames).toEqual([{ op: 'rec', args: { set: { a: [1] } } }])
  })
})

describe('instrument with rec', () => {
  const src = 'let dp = [0, 0]\nfor (let i = 0; i < 2; i++) {\n  dp[i] = i\n}\n'
  const run = (calls, opts) => instrument(src, { insertions: calls.map((call) => ({ afterLine: 3, call })), views: [], verify: [] }, opts)
  const vcodes = (r) => r.violations.map((v) => v.code)

  it('rejects rec without kit mode', () => {
    expect(vcodes(run(['__t.rec({ dp })']))).toEqual(['BAD_CALL'])
  })

  it('accepts rec, shorthand and string keys in kit mode', () => {
    const r = run(['__t.rec({ dp, "i": i, sum: dp[0] + dp[1] })'], { mode: 'kit' })
    expect(r.violations).toEqual([])
    expect(r.code).toContain('__t.__l(3); __t.rec({ dp, "i": i, sum: dp[0] + dp[1] });')
  })

  it('rejects computed keys, spread, bad names and duplicates with REC_FORM', () => {
    const r = run(['__t.rec({ [i]: dp })', '__t.rec({ ...dp })', '__t.rec({ "a-b": 1 })', '__t.rec({ a: 1, a: 2 })', '__t.rec(dp)', '__t.rec({})'], { mode: 'kit' })
    expect(vcodes(r)).toEqual(['REC_FORM', 'REC_FORM', 'REC_FORM', 'REC_FORM', 'REC_FORM', 'REC_FORM', 'REC_NONE'])
  })

  it('keeps value purity rules for rec values', () => {
    expect(vcodes(run(['__t.rec({ x: dp.push(1) })'], { mode: 'kit' }))).toEqual(['IMPURE_ARG', 'REC_NONE'])
  })

  it('accepts a pure conditional expression as a rec value', () => {
    expect(run(['__t.rec({ best: i > 0 ? Math.max(dp[i], dp[i - 1]) : dp[0] })'], { mode: 'kit' }).violations).toEqual([])
    expect(vcodes(run(['__t.rec({ x: i ? dp.push(1) : 0 })'], { mode: 'kit' }))).toEqual(['IMPURE_ARG', 'REC_NONE'])
  })

  it('allows only tree views and their child, enter, exit in kit mode', () => {
    const ok = run(["__t.view('t', 'tree')", "__t.child('t', null, i)", "__t.enter('t', i)", "__t.exit('t', i)", '__t.begin()', '__t.rec({ i })', '__t.end()'], { mode: 'kit' })
    expect(ok.violations).toEqual([])
    const bad = run(["__t.view('a', 'array1d')", "__t.mark('t', i, 'done')", "__t.sync('a', dp)", '__t.rec({ i })'], { mode: 'kit' })
    expect(vcodes(bad)).toEqual(['BAD_CALL', 'BAD_CALL', 'BAD_CALL'])
  })

  it('reports REC_NONE when kit mode has no rec call', () => {
    expect(vcodes(run(["__t.view('t', 'tree')", "__t.child('t', null, i)"], { mode: 'kit' }))).toEqual(['REC_NONE'])
  })
})
