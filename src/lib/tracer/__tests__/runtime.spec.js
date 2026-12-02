import { describe, it, expect } from 'vitest'
import { createTracer } from '../runtime.js'
import { validateTrace } from '../schema.js'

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
