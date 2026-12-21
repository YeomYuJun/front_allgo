import { describe, it, expect } from 'vitest'
import { createTracer } from '../runtime.js'
import { validateTrace } from '../schema.js'
import { initState, applyOp, isNoOp } from '../state.js'

const codeOf = (fn) => { try { fn() } catch (e) { return e.code } return null }

describe('tracer runtime', () => {
  it('records frames with lines, groups calls and converts BigInt to decimal strings', () => {
    const { __t, envelope } = createTracer({ sample: 0 })
    __t.__l(3); __t.view('a', 'array1d', { size: 3, fill: 0 })
    __t.__l(5); __t.set('a', 1, 10n ** 20n)
    __t.__l(6); __t.begin()
    __t.__l(7); __t.mark('a', 1, 'active')
    __t.__l(8); __t.swap('a', 0, 1)
    __t.__l(9); __t.end()
    __t.__verify('a', [10n ** 20n, 0, 0])
    const env = envelope()
    expect(env.frames).toEqual([
      { op: 'array1d.set', args: { v: 'a', at: 1, value: '100000000000000000000' }, line: 5 },
      { op: 'group', args: { ops: [{ op: 'array1d.mark', args: { v: 'a', at: 1, tag: 'active' } }, { op: 'array1d.swap', args: { v: 'a', i: 0, j: 1 } }] }, line: 6 },
    ])
    expect(env.meta).toMatchObject({ schema: 'agm-trace/1', frameCount: 2, sample: 0, unverifiedViews: [], verify: [{ id: 'a', ok: true }] })
    expect(env.violation).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
  })

  it('keeps the view id when graph verbs take two endpoints', () => {
    const { __t, envelope } = createTracer()
    __t.view('g', 'graph')
    __t.edge('g', 1, 2, 7)
    __t.relax('g', 1, 2, 3)
    const env = envelope()
    expect(env.frames.map((f) => f.args)).toEqual([{ v: 'g', from: 1, to: 2, w: 7 }, { v: 'g', from: 1, to: 2, value: 3 }])
    expect(validateTrace(env)).toEqual([])
  })

  it('throws past the frame limit and keeps throwing after user code swallows it', () => {
    const { __t, envelope, error } = createTracer({ maxFrames: 2 })
    __t.view('s', 'stack')
    __t.push('s', 1); __t.push('s', 2)
    expect(codeOf(() => __t.push('s', 3))).toBe('FRAME_LIMIT')
    expect(codeOf(() => __t.pop('s'))).toBe('FRAME_LIMIT')
    expect(error().code).toBe('FRAME_LIMIT')
    expect(envelope().violation.code).toBe('FRAME_LIMIT')
  })

  it('throws past the byte limit', () => {
    const { __t } = createTracer({ maxBytes: 200 })
    __t.view('l', 'log')
    __t.write('l', 'x'.repeat(100))
    expect(codeOf(() => __t.write('l', 'y'.repeat(100)))).toBe('TRACE_TOO_LARGE')
  })

  // 규모 한도가 아닌 위반은 던지지 않고 그 호출만 건너뛴 뒤 envelope 의 violations 에 모인다
  const codesOf = (t) => (t.envelope().violations || []).map((v) => v.code)

  it('skips calls on undeclared views and keeps running', () => {
    const t = createTracer()
    expect(codeOf(() => t.__t.set('dp', [0, 0], 1))).toBeNull()
    t.__t.view('l', 'log'); t.__t.write('l', 'after')
    expect(codesOf(t)).toEqual(['UNKNOWN_VIEW'])
    expect(t.envelope().frames).toHaveLength(1)
    expect(t.envelope().violations[0].view).toBe('dp')
  })

  it('skips verbs of another view type', () => {
    const t = createTracer()
    t.__t.view('q', 'queue')
    t.__t.push('q', 1)
    expect(codesOf(t)).toEqual(['BAD_VERB'])
  })

  it('collects nested or unbalanced begin and end', () => {
    const a = createTracer()
    a.__t.end()
    expect(codesOf(a)).toEqual(['BAD_GROUP'])
    const c = createTracer()
    c.__t.view('l', 'log'); c.__t.begin(); c.__t.write('l', 'x')
    expect(c.envelope().violation.code).toBe('BAD_GROUP')
  })

  it('skips calls past the group limit', () => {
    const t = createTracer()
    t.__t.view('l', 'log'); t.__t.begin()
    for (let i = 0; i < 257; i++) t.__t.write('l', 'x')
    t.__t.end()
    expect(codesOf(t)).toEqual(['GROUP_TOO_LARGE'])
    expect(t.envelope().frames[0].args.ops).toHaveLength(256)
  })

  it('records each code and line once with a count, at most 20 lines per code', () => {
    const t = createTracer()
    t.__t.view('a', 'array1d', { size: 2 })
    for (let k = 0; k < 5; k++) { t.__t.__l(3); t.__t.set('a', 9, 1) }
    for (let line = 10; line < 40; line++) { t.__t.__l(line); t.__t.set('nope', 0, 1) }
    const vs = t.envelope().violations
    expect(vs[0]).toMatchObject({ code: 'OUT_OF_RANGE', line: 3, count: 5 })
    expect(vs.filter((v) => v.code === 'UNKNOWN_VIEW')).toHaveLength(20)
  })

  it('records a verify mismatch and leaves views without a verify call unverified', () => {
    const { __t, envelope } = createTracer()
    __t.view('dp', 'array2d', { rows: 2, cols: 2, fill: 0 })
    __t.view('g', 'graph')
    __t.set('dp', [1, 1], 5)
    __t.__verify('dp', [[0, 0], [0, 6]])
    const meta = envelope().meta
    expect(meta.verify).toEqual([{ id: 'dp', ok: false, reason: 'dp[1][1]: actual 6, view has 5' }])
    expect(meta.unverifiedViews).toEqual(['g'])
  })
})

describe('records that do not change the view state', () => {
  const lines = (env) => env.frames.map((f) => `${f.line}:${f.op}`)

  it('emits no frame for a repeated scalar value, a pointer at the same place or a redeclared node and edge', () => {
    const { __t, envelope } = createTracer()
    __t.view('vars', 'scalars'); __t.view('a', 'array1d', { size: 4, fill: 0 }); __t.view('g', 'graph')
    for (let k = 0; k < 3; k++) {
      __t.__l(10); __t.set('vars', 'pos', 0)
      __t.__l(11); __t.pointer('a', 'i', 2)
      __t.__l(12); __t.node('g', 1, '1')
      __t.__l(13); __t.edge('g', 1, 2)
    }
    __t.__l(10); __t.set('vars', 'pos', 5)
    __t.__l(11); __t.pointer('a', 'i', 3)
    const env = envelope()
    expect(lines(env)).toEqual(['10:scalars.set', '11:array1d.pointer', '12:graph.node', '13:graph.edge', '10:scalars.set', '11:array1d.pointer'])
    expect(env.violation).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
  })

  it('keeps the first frame of each record site and of each view, so a site that ran and a recorded view still show in the frames', () => {
    const { __t, envelope } = createTracer()
    __t.view('vars', 'scalars'); __t.view('a', 'array1d', { size: 3, fill: 0 }); __t.view('b', 'array1d', { size: 3, fill: 0 })
    __t.__l(4); __t.set('vars', 'x', 1)
    // 다른 기록 자리가 같은 값을 쓴다: 그 자리의 첫 프레임이라 남는다
    __t.__l(8); __t.set('vars', 'x', 1)
    __t.__l(8); __t.set('vars', 'x', 1)
    // 없는 표시를 지우는 기록만 있는 뷰: 그 뷰의 첫 프레임이라 남는다
    __t.__l(9); __t.unmark('a', 0)
    __t.__l(9); __t.unmark('b', 0)
    __t.__l(9); __t.unmark('b', 0)
    expect(lines(envelope())).toEqual(['4:scalars.set', '8:scalars.set', '9:array1d.unmark', '9:array1d.unmark'])
  })

  it('keeps every call between begin and end, and keeps records that change a tag or a value', () => {
    const { __t, envelope } = createTracer()
    __t.view('a', 'array1d', { size: 3, fill: 0 })
    __t.__l(2); __t.set('a', 0, 7)
    __t.__l(3); __t.begin(); __t.pointer('a', 'i', 0); __t.mark('a', 0, 'active'); __t.end()
    __t.__l(3); __t.begin(); __t.pointer('a', 'i', 0); __t.mark('a', 0, 'active'); __t.end()
    // 배열 칸에 같은 값을 다시 쓰는 기록은 그 칸을 계산한 단계라 남는다
    __t.__l(2); __t.set('a', 0, 7)
    __t.__l(5); __t.mark('a', 0, 'active')
    __t.__l(5); __t.mark('a', 0, 'active')
    __t.__l(5); __t.mark('a', 0, 'done')
    const env = envelope()
    expect(lines(env)).toEqual(['2:array1d.set', '3:group', '3:group', '2:array1d.set', '5:array1d.mark', '5:array1d.mark'])
    expect(env.frames[2].args.ops).toHaveLength(2)
    expect(env.frames[5].args.tag).toBe('done')
  })

  it('tells NaN, Infinity and null apart inside a repeated object value', () => {
    const decl = { id: 'vars', type: 'scalars' }
    const st = initState(decl)
    applyOp(decl, st, 'set', { v: 'vars', name: 'xs', value: [null, 1] }, 0)
    expect(isNoOp(decl, st, 'set', { v: 'vars', name: 'xs', value: [null, 1] })).toBe(true)
    expect(isNoOp(decl, st, 'set', { v: 'vars', name: 'xs', value: [NaN, 1] })).toBe(false)
    expect(isNoOp(decl, st, 'set', { v: 'vars', name: 'xs', value: [Infinity, 1] })).toBe(false)
  })

  it('reaches the same final state as the calls it skipped', () => {
    const { __t, envelope } = createTracer()
    __t.view('a', 'array1d', { size: 3 })
    __t.__l(1); __t.sync('a', [1, 2, 3])
    for (let k = 0; k < 4; k++) { __t.__l(2); __t.set('a', 1, 9); __t.pointer('a', 'i', 1) }
    __t.__verify('a', [1, 9, 3])
    const env = envelope()
    expect(env.meta.verify).toEqual([{ id: 'a', ok: true }])
    // set 4번과 첫 pointer 1번, sync 1번
    expect(env.frames).toHaveLength(6)
  })
})

