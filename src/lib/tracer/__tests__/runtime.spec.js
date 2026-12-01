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

  it('rejects calls on undeclared views', () => {
    const { __t } = createTracer()
    expect(codeOf(() => __t.set('dp', [0, 0], 1))).toBe('UNKNOWN_VIEW')
  })

  it('rejects verbs of another view type', () => {
    const { __t } = createTracer()
    __t.view('q', 'queue')
    expect(codeOf(() => __t.push('q', 1))).toBe('BAD_VERB')
  })

  it('rejects nested or unbalanced begin and end', () => {
    const a = createTracer()
    expect(codeOf(() => a.__t.end())).toBe('BAD_GROUP')
    const b = createTracer()
    b.__t.begin()
    expect(codeOf(() => b.__t.begin())).toBe('BAD_GROUP')
    const c = createTracer()
    c.__t.view('l', 'log'); c.__t.begin(); c.__t.write('l', 'x')
    expect(c.envelope().violation.code).toBe('BAD_GROUP')
  })

  it('rejects too many calls inside one group', () => {
    const { __t } = createTracer()
    __t.view('l', 'log'); __t.begin()
    for (let i = 0; i < 256; i++) __t.write('l', 'x')
    expect(codeOf(() => __t.write('l', 'x'))).toBe('GROUP_TOO_LARGE')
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
