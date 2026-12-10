import { describe, it, expect } from 'vitest'
import { checkClaim, prepareClaims, checkClaims, claimInputs, RANDOM_INPUTS } from '../claims.js'
import { createTracer } from '@allgomath/scenekit/trace/runtime.js'
import { instrument } from '@allgomath/scenekit/trace/insert.js'
import { fakeRun } from './fakeSandbox.js'
import { DEMO } from '../../../services/aiFake.js'

const SOLUTION = [
  "const lines = require('fs').readFileSync(0, 'utf8').trim().split('\\n')",
  "const a = lines[1].split(' ').map(Number)",
  'const pre = new Array(a.length).fill(0)',
  'let sum = 0',
  'for (let i = 0; i < a.length; i++) {',
  '  sum += a[i]',
  '  pre[i] = sum',
  '}',
  'console.log(sum)',
].join('\n')
const INSERTIONS = [{ afterLine: 7, call: '__t.rec({ pre, i, sum, a })' }]
const NAMES = new Set(['pre', 'i', 'sum', 'a'])
const examples = [{ input: '3\n1 2 3\n' }, { input: '4\n5 1 2 9\n' }]

describe('checkClaim', () => {
  it('accepts a pure expression over recorded names and returns the names it uses', () => {
    expect(checkClaim('sum === pre[i]', NAMES)).toEqual({ ok: true, names: ['sum', 'pre', 'i'] })
    const r = checkClaim('pre.filter((x) => x > sum).length === 0 && Math.max(...[]) !== 1', NAMES)
    expect(r.ok).toBe(false)
    const cb = checkClaim('pre.filter((x) => x > sum).length === 0', NAMES)
    expect(cb).toEqual({ ok: true, names: ['pre', 'sum'] })
    expect(checkClaim('Math.abs(sum) >= 0', NAMES).ok).toBe(true)
  })

  it('rejects assignment, calls that are not value-reading, and __t', () => {
    expect(checkClaim('sum = 1', NAMES).code).toBe('CLAIM_IMPURE')
    expect(checkClaim('foo(sum)', NAMES).code).toBe('CLAIM_IMPURE')
    expect(checkClaim('pre.push(1)', NAMES).code).toBe('CLAIM_IMPURE')
    expect(checkClaim('i++ > 0', NAMES).code).toBe('CLAIM_IMPURE')
    expect(checkClaim('__t.rec === sum', NAMES).code).toBe('CLAIM_IMPURE')
  })

  it('rejects identifiers that are not recorded names or value-reading globals', () => {
    expect(checkClaim('self.x === sum', NAMES).code).toBe('CLAIM_NAME')
    expect(checkClaim('globalThis === sum', NAMES).code).toBe('CLAIM_NAME')
    expect(checkClaim('postMessage === sum', NAMES).code).toBe('CLAIM_NAME')
    expect(checkClaim('1 + 2 === 3', NAMES).code).toBe('CLAIM_NAME')
  })

  it('rejects bad forms: empty, multi-line, two expressions, trailing code', () => {
    expect(checkClaim('', NAMES).code).toBe('CLAIM_FORM')
    expect(checkClaim('sum >= 0\n&& i >= 0', NAMES).code).toBe('CLAIM_FORM')
    expect(checkClaim('sum >= 0; i', NAMES).code).toBe('CLAIM_FORM')
    expect(checkClaim('sum >= 0) || (1', NAMES).code).toBe('CLAIM_FORM')
    expect(checkClaim('x'.repeat(201), NAMES).code).toBe('CLAIM_FORM')
  })

  it('prepareClaims splits checked and rejected and keeps at most 6', () => {
    const list = [{ expr: 'sum >= 0', text: 'ok' }, { expr: 'sum = 0', text: 'bad' }, { expr: 'sum >= 0', text: '' }]
    const p = prepareClaims([...list, ...list, ...list], NAMES)
    expect(p.checked.map((c) => c.index)).toEqual([0, 3])
    expect(p.rejected.map((c) => [c.index, c.code])).toEqual([[1, 'CLAIM_IMPURE'], [2, 'CLAIM_FORM'], [4, 'CLAIM_IMPURE'], [5, 'CLAIM_FORM']])
  })
})

describe('tracer claims', () => {
  it('evaluates at each rec frame, skips frames before every name is recorded, and keeps recording on false or throw', () => {
    const t = createTracer({ claims: [
      { expr: 'x <= y', names: ['x', 'y'] },
      { expr: 'x < 2', names: ['x'] },
      { expr: 'x.a.b', names: ['x'] },
    ] })
    t.__t.rec({ x: 0 })
    t.__t.rec({ x: 1, y: 5 })
    t.__t.__l(9)
    t.__t.rec({ x: 2 })
    t.__t.begin()
    t.__t.rec({ x: 3 })
    t.__t.rec({ y: 4 })
    t.__t.end()
    const env = t.envelope()
    expect(env.violation).toBeUndefined()
    expect(env.frames).toHaveLength(4)
    expect(env.meta.claims[0]).toEqual({ checked: 3, failed: false, first: null, error: null })
    expect(env.meta.claims[1]).toEqual({ checked: 3, failed: true, first: { frame: 3, line: 9 }, error: null })
    expect(env.meta.claims[2].failed).toBe(true)
    expect(env.meta.claims[2].error).toMatch(/b|undefined/)
  })

  it('records a claim that does not compile as failed without breaking the tracer', () => {
    const t = createTracer({ claims: [{ expr: 'x +', names: ['x'] }] })
    t.__t.rec({ x: 1 })
    const env = t.envelope()
    expect(env.frames).toHaveLength(1)
    expect(env.meta.claims[0].failed).toBe(true)
    expect(env.meta.claims[0].checked).toBe(0)
  })
})

describe('checkClaims', () => {
  const code = instrument(SOLUTION, { insertions: INSERTIONS, views: [], verify: [] }, { mode: 'kit' }).code

  it('keeps a true claim, drops a false one, an invalid one and one that throws', async () => {
    const r = await checkClaims({
      claims: [
        { expr: 'sum === pre[i]', text: '누적합 칸은 지금까지의 합과 같다' },
        { expr: 'sum < 5', text: '합은 5 보다 작다' },
        { expr: 'sum = 0', text: '대입' },
        { expr: 'a.x.y', text: '예외' },
      ],
      recNames: NAMES, code, examples, run: fakeRun,
    })
    expect(r.kept.map((c) => c.expr)).toEqual(['sum === pre[i]'])
    expect(r.kept[0].checked).toBe(7)
    expect(r.dropped.map((c) => [c.index, c.reason])).toEqual([[1, 'false'], [2, 'invalid'], [3, 'false']])
    expect(r.dropped[0].detail.first).toEqual({ run: 0, frame: 3, line: 7 })
    expect(r.inputs).toEqual({ examples: 2, random: 0 })
  })

  it('drops a claim that holds on the examples but fails on a random input', async () => {
    const r = await checkClaims({
      claims: [{ expr: 'sum > 0', text: '합은 양수' }, { expr: 'pre.length === a.length', text: '길이' }],
      recNames: NAMES, code, examples, ir: DEMO.ir, run: fakeRun, seed: 'u3',
    })
    expect(r.inputs).toEqual({ examples: 2, random: RANDOM_INPUTS })
    expect(r.kept.map((c) => c.expr)).toEqual(['pre.length === a.length'])
    expect(r.dropped[0].reason).toBe('false')
    expect(r.dropped[0].detail.first.run).toBeGreaterThanOrEqual(2)
  })

  it('makes deterministic random inputs', () => {
    const one = claimInputs(DEMO.ir, 's')
    expect(one).toHaveLength(RANDOM_INPUTS)
    expect(claimInputs(DEMO.ir, 's')).toEqual(one)
    expect(claimInputs(null, 's')).toEqual([])
  })
})
