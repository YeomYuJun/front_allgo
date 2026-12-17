import { describe, it, expect } from 'vitest'
import { countCode, countPrelude, fitExponent, primaryVar, measureGrowth } from '../growth.js'
import { DEMO } from '../../../services/aiFake.js'
import { fakeRun } from './fakeSandbox.js'

/* 넣은 사본을 prelude 와 함께 돌려 { out, loops, calls } 를 얻는다 */
async function runCounted(src, stdin = '') {
  const c = countCode(src)
  const r = await fakeRun('js', { code: c.code, stdin, prelude: countPrelude() })
  return { out: r.stdout, ...r.extra, status: r.status }
}

describe('countCode', () => {
  it('counts loop bodies and function calls, wrapping bodies that are not blocks', async () => {
    const src = [
      'function f(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s }',
      'const g = (x) => x * 2',
      'let k = 0',
      'while (k < 3) k++',
      'do { k-- } while (k > 0)',
      'for (const v of [1, 2]) for (let j = 0; j < v; j++) k++',
      'console.log(f(4), g(5), k)',
    ].join('\n')
    const c = countCode(src)
    expect([c.loops, c.funcs]).toEqual([5, 2])
    const r = await runCounted(src)
    expect(r.out).toBe('6 10 3\n')
    // for 본문 4 + while 3 + do 3 + for-of 2 + 안쪽 for 1+2
    expect(r.loops).toBe(4 + 3 + 3 + 2 + 3)
    expect(r.calls).toBe(2)
  })

  it('keeps arrow functions that return object literals and recursion working', async () => {
    const src = [
      'const mk = (v) => ({ v })',
      'function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2) }',
      'console.log(mk(3).v, fib(6))',
    ].join('\n')
    const r = await runCounted(src)
    expect(r.out).toBe('3 8\n')
    expect(r.calls).toBe(1 + 25)
  })

  it('returns null for unparsable code or a name collision', () => {
    expect(countCode('for (')).toBeNull()
    expect(countCode('const __agmC = 1')).toBeNull()
  })
})

describe('growth fit', () => {
  it('fits the log-log slope and picks the largest count variable', () => {
    expect(fitExponent([{ n: 10, total: 100 }, { n: 100, total: 10000 }, { n: 1000, total: 1e6 }])).toBeCloseTo(2, 6)
    expect(fitExponent([{ n: 10, total: 5 }])).toBeNull()
    expect(primaryVar([{ sizes: { N: 10, M: 3 } }, { sizes: { N: 100, M: 400 } }])).toBe('M')
  })
})

describe('measureGrowth', () => {
  const scales = [0.0001, 0.001, 0.01]

  it('measures a linear solution and a quadratic brute force on the same generated inputs', async () => {
    const lin = await measureGrowth({ ir: DEMO.ir, code: DEMO.solution.code, run: fakeRun, scales })
    expect(lin.ok).toBe(true)
    expect(lin.name).toBe('N')
    expect(lin.points.map((p) => p.n)).toEqual([10, 100, 1000])
    expect(lin.points.map((p) => p.loops)).toEqual([9, 99, 999])
    expect(lin.exponent).toBeCloseTo(1, 1)

    const quad = await measureGrowth({ ir: DEMO.ir, code: DEMO.brute.code, run: fakeRun, scales })
    expect(quad.points.map((p) => p.loops)).toEqual([10 + 55, 100 + 5050, 1000 + 500500])
    expect(quad.exponent).toBeGreaterThan(1.7)
  })

  it('stops at a timeout and reports an output mismatch', async () => {
    let calls = 0
    const slow = async (lang, req) => (++calls > 2 ? { status: 'timeout', stdout: '', extra: null } : fakeRun(lang, req))
    const t = await measureGrowth({ ir: DEMO.ir, code: DEMO.solution.code, run: slow, scales })
    expect([t.ok, t.stopped, t.points.length]).toEqual([true, 'timeout', 1])

    const differ = async (lang, req) => {
      const r = await fakeRun(lang, req)
      return req.prelude ? { ...r, stdout: 'x' } : r
    }
    const d = await measureGrowth({ ir: DEMO.ir, code: DEMO.solution.code, run: differ, scales })
    expect([d.ok, d.error.kind]).toEqual([false, 'output'])
  })

  it('keeps the measured points with their sizes when a larger input fails', async () => {
    let calls = 0
    const breaks = async (lang, req) => (++calls > 4 ? { status: 'error', stdout: '', extra: null } : fakeRun(lang, req))
    const r = await measureGrowth({ ir: DEMO.ir, code: DEMO.solution.code, run: breaks, scales })
    expect([r.ok, r.stopped, r.error]).toEqual([true, 'run', null])
    expect(r.points.map((p) => p.n)).toEqual([10, 100])
    expect(r.exponent).toBeCloseTo(1, 1)
  })

  it('stops once six points agree on the slope', async () => {
    const r = await measureGrowth({ ir: DEMO.ir, code: DEMO.solution.code, run: fakeRun, scales: [0.0001, 0.0003, 0.001, 0.002, 0.004, 0.008, 0.016, 0.03] })
    expect([r.stopped, r.points.length]).toEqual(['enough', 6])
  })
})
