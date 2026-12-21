import { describe, it, expect } from 'vitest'
import { runFormatGate, checkIrSchema, DEFAULT_LIMITS, runConstraintCheck } from '../gates/formatGate.js'
import { runSolutionGate, checkInstrumentable, compareOutput, needsGateD, maxRunTimeout } from '../gates/solutionGate.js'
import { runTranslationGate } from '../gates/translationGate.js'
import { generate, STRESS_LADDER } from '../irGen.js'

// node 안에서 JS 를 실행하는 가짜 sandbox. 코드에 /*SLOW*/ 가 있으면 시간 초과로 돌려준다.
// Python 은 코드 문자열을 이름으로 보고 미리 정한 함수로 출력을 만든다.
function fakeRun(py = {}) {
  return async (lang, { code, stdin }) => {
    if (lang === 'py') return { status: 'ok', stdout: py[code](stdin), stderr: '', error: null, timeMs: 1 }
    if (code.includes('/*SLOW*/')) return { status: 'timeout', stdout: '', stderr: '', error: null, timeMs: 1000 }
    let out = ''
    const con = { log: (...a) => { out += a.join(' ') + '\n' } }
    const req = () => ({ readFileSync: () => stdin })
    try {
      new Function('require', 'module', 'console', code)(req, { exports: {} }, con)
      return { status: 'ok', stdout: out, stderr: '', error: null, timeMs: 1 }
    } catch (e) {
      return { status: e instanceof RangeError ? 'recursion' : 'error', stdout: out, stderr: '', error: { name: e.name, message: e.message }, timeMs: 1 }
    }
  }
}

const ir = {
  schema: 'agm-ir/1',
  screen: { isProblem: true, interactive: false, missingContent: false, reason: '' },
  limits: { timeMs: 1000, memoryMb: 256 },
  judge: { type: 'exact', floatAbs: 1e-6, floatRel: 1e-6, specialRule: null },
  vars: [{ name: 'N', type: 'int', min: 1, max: 1000, charset: null }, { name: 'A', type: 'int', min: 1, max: 1000, charset: null }],
  input: [{ line: ['N'] }, { line: [{ array: 'A', len: 'N' }] }],
  multiTest: null,
  structure: { kind: 'none', notes: '' },
  unmodeledConstraints: [],
  output: { summary: 'sum', lines: '1', maxAbs: '1000000' },
  restatement: 'sum of A',
  ambiguities: [],
  difficulty: { tier: 'bronze', confidence: 0.9 },
  tags: ['implementation'],
}
const examples = [{ input: '3\n1 2 3\n', output: '6\n' }, { input: '1\n5\n', output: '5' }]

const SOLUTION = [
  "const data = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number)",
  'const n = data[0]',
  'let s = 0',
  'for (let i = 1; i <= n; i++) {',
  '  s += data[i]',
  '}',
  'console.log(s)',
].join('\n')
const BRUTE = "const d = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number); console.log(d.slice(1).reduce((a, b) => a + b, 0))"
const SUM_CHECK = 'function check(input) { const d = input.trim().split(/\\s+/).map(Number); return d.slice(1).reduce((a, b) => a + b, 0) <= 1500 }'
const WRONG = SOLUTION.replace('console.log(s)', 'if (s > 1500) {\n  s = s - 1\n}\nconsole.log(s)')

describe('formatGate', () => {
  it('passes a consistent IR', () => {
    const r = runFormatGate(ir, examples)
    expect(r.ok).toBe(true)
    expect(r.checks.map((c) => c.check)).toEqual(['schema', 'examples', 'generate', 'outputLines'])
  })
  it('rejects schema errors, bad examples, and line count mismatch', () => {
    expect(checkIrSchema({ ...ir, judge: { type: 'fuzzy' } }).length).toBeGreaterThan(0)
    const bad = runFormatGate(ir, [{ input: '2\n1\n', output: '1' }])
    expect(bad.failed).toBe('examples')
    expect(bad.repair.error.line).toBe(2)
    expect(runFormatGate(ir, [{ input: '1\n5\n', output: '5\n6\n' }]).failed).toBe('outputLines')
  })
  it('accepts null limits for a statement without limits and rejects non-positive ones', () => {
    expect(checkIrSchema({ ...ir, limits: { timeMs: null, memoryMb: null } })).toEqual([])
    expect(maxRunTimeout({ ...ir, limits: { timeMs: null, memoryMb: null } })).toBe(DEFAULT_LIMITS.timeMs * 10)
    expect(checkIrSchema({ ...ir, limits: { timeMs: 0, memoryMb: null } }).length).toBe(1)
  })
})

describe('solutionGate', () => {
  it('checks instrumentable form', () => {
    expect(checkInstrumentable(SOLUTION)).toEqual([])
    const rules = (c) => checkInstrumentable(c).map((v) => v.rule)
    expect(rules('if (a) b()')).toContain('block-body')
    expect(rules('let a = 1; let b = 2')).toContain('one-statement-per-line')
    expect(rules('const o = {\n  get x() {\n    return 1\n  }\n}')).toContain('accessor')
    expect(rules('const p = new Proxy({}, {})')).toContain('proxy')
  })

  it('compares outputs by judge type', () => {
    expect(compareOutput({ type: 'exact' }, '1 2\n', '1 2  \n\n')).toBe(true)
    expect(compareOutput({ type: 'token' }, '1  2', '1\n2')).toBe(true)
    expect(compareOutput({ type: 'float', floatAbs: 1e-6 }, '0.3333333', '0.33333334')).toBe(true)
    expect(compareOutput({ type: 'float', floatAbs: 1e-6 }, '0.3', '0.31')).toBe(false)
  })

  it('flags the integer range condition', () => {
    expect(needsGateD(ir, false)).toBe(false)
    expect(needsGateD(ir, true)).toBe(true)
    expect(needsGateD({ ...ir, output: { ...ir.output, maxAbs: 'unknown' } }, false)).toBe(true)
  })

  it('passes a correct solution', async () => {
    const r = await runSolutionGate({ ir, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.ok).toBe(true)
    expect(r.stats.stressExecuted).toBe(200)
    expect(r.stats.maxRuns).toBe(3)
  })

  it('finds a stress mismatch and returns the shortest counterexample', async () => {
    const r = await runSolutionGate({ ir, solution: { code: WRONG }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.failed).toBe('stress')
    expect(r.counterexample.input).toMatch(/^\d+\n/)
  })

  it('fails when the brute force times out on a small example', async () => {
    const r = await runSolutionGate({ ir, solution: { code: SOLUTION }, brute: { code: '/*SLOW*/' + BRUTE }, examples: [examples[1]], run: fakeRun() })
    expect(r.failed).toBe('bruteExamples')
    expect(r.who).toBe('brute')
  })

  it('rejects a top-level return in the solution and keeps comparing sizes above 1 when the bound is small', async () => {
    const r = await runSolutionGate({ ir, solution: { code: 'return;\n' + SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.failed).toBe('syntax')
    expect(r.who).toBe('solution')
    const small = { ...ir, vars: ir.vars.map((v) => (v.name === 'N' ? { ...v, max: 15 } : v)) }
    const sizes = new Set()
    for (let k = 0; k < 30; k++) sizes.add(generate(small, `t:${k}`, STRESS_LADDER[0]).split('\n')[0])
    expect([...sizes].some((n) => Number(n) > 1)).toBe(true)
  })

  it('runs examples only when constraints are unmodeled', async () => {
    const r = await runSolutionGate({ ir: { ...ir, unmodeledConstraints: ['sum of N is at most 1000'] }, solution: { code: WRONG }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.ok).toBe(true)
    expect(r.examplesOnly).toBe(true)
  })

  it('compares only random inputs that pass constraintCheck', async () => {
    const withCheck = { ...ir, unmodeledConstraints: ['sum of A is at most 1500'], constraintCheck: SUM_CHECK }
    const r = await runSolutionGate({ ir: withCheck, solution: { code: WRONG }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.ok).toBe(true)
    expect(r.examplesOnly).toBe(false)
    expect(r.stats.constraint.passed).toBeGreaterThanOrEqual(30)
    expect(r.stats.stressExecuted).toBeGreaterThan(0)
  })

  it('retries stress with scaled value ranges when the brute force times out on large values', async () => {
    // 값 변수 V 가 크면 완전탐색이 시간 초과로 끝나는 sandbox
    const base = fakeRun()
    const slowOnBigValues = async (lang, req) => {
      if (req.code === BRUTE && Number(String(req.stdin).trim().split(/\s+/)[1]) > 5000) return { status: 'timeout', stdout: '', stderr: '', error: null, timeMs: 1000 }
      return base(lang, req)
    }
    const big = { ...ir, vars: [{ ...ir.vars[0], max: 1 }, { ...ir.vars[1], max: 1000000000 }] }
    const r = await runSolutionGate({ ir: big, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples: [examples[1]], run: slowOnBigValues })
    expect(r.failed).toBe(null)
    expect(r.stats.stressScaledValues).toBeGreaterThanOrEqual(50)
  })

  it('retries stress with counts near the floor when an exponential brute force times out', async () => {
    const base = fakeRun()
    const slowOnLongArrays = async (lang, req) => {
      if (req.code === BRUTE && Number(String(req.stdin).trim().split(/\s+/)[0]) > 10) return { status: 'timeout', stdout: '', stderr: '', error: null, timeMs: 1000 }
      return base(lang, req)
    }
    const wide = { ...ir, vars: [{ ...ir.vars[0], min: 1, max: 1000000 }, ir.vars[1]] }
    const r = await runSolutionGate({ ir: wide, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples: [examples[1]], run: slowOnLongArrays })
    expect(r.failed).toBe(null)
    expect(r.stats.stressExecuted).toBeGreaterThanOrEqual(50)
  })

  it('passes as examples only when the brute force times out on every random input', async () => {
    const base = fakeRun()
    const known = examples.map((e) => e.input)
    const slowOffExamples = async (lang, req) => {
      if (req.code === BRUTE && !known.includes(req.stdin)) return { status: 'timeout', stdout: '', stderr: '', error: null, timeMs: 1000 }
      return base(lang, req)
    }
    const r = await runSolutionGate({ ir, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: slowOffExamples })
    expect([r.ok, r.failed, r.examplesOnly, r.stressBlocked, r.counterexample]).toEqual([true, null, true, 'brute', null])
    expect(r.checks.find((c) => c.check === 'stress')).toMatchObject({ ok: false, detail: { reason: 'too-few-executed', executed: 0 } })
    expect(r.checks.map((c) => c.check)).toEqual(['syntax', 'instrumentable', 'examples', 'stress', 'determinism', 'integerRange'])
    expect(r.warnings.map((w) => w.kind)).toEqual(['stress-rung-skipped', 'brute-too-slow'])
    expect(r.stats.maxRuns).toBe(0)
  })

  it('passes as examples only when random inputs cannot be generated, and still fails on a wrong example', async () => {
    // A 의 범위가 뒤집혀 있어 무작위 입력을 만들 수 없다
    const broken = { ...ir, vars: [ir.vars[0], { ...ir.vars[1], min: 10, max: 1 }] }
    const r = await runSolutionGate({ ir: broken, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect([r.ok, r.examplesOnly, r.stressBlocked]).toEqual([true, true, 'generator'])
    expect(r.checks.find((c) => c.check === 'stress').ok).toBe(false)
    expect(r.warnings.map((w) => w.kind)).toEqual(['generator-failed'])
    const bad = await runSolutionGate({ ir: broken, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples: [{ input: '2\n1 2\n', output: '4\n' }], run: fakeRun() })
    expect([bad.ok, bad.failed, bad.stressBlocked]).toEqual([false, 'examples', null])
  })

  it('skips random inputs whose expected output exceeds the sandbox output limit', async () => {
    const base = fakeRun()
    // 첫 수가 짝수인 입력은 출력이 상한을 넘는 것으로 친다
    const bigOutput = async (lang, req) => {
      if (Number(String(req.stdin).trim().split(/\s+/)[0]) % 2 === 0) return { status: 'output-limit', stdout: '', stderr: '', error: null, timeMs: 1 }
      return base(lang, req)
    }
    const r = await runSolutionGate({ ir, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples: [examples[1]], run: bigOutput })
    expect(r.failed).toBe(null)
    expect(r.stats.stressOutputLimited).toBeGreaterThan(0)
  })

  it('falls back to examples only when fewer than 30 random inputs pass constraintCheck', async () => {
    const never = { ...ir, unmodeledConstraints: ['impossible'], constraintCheck: 'function check(input) { return input.length < 0 }' }
    const r = await runSolutionGate({ ir: never, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.ok).toBe(true)
    expect(r.examplesOnly).toBe(true)
    expect(r.warnings.map((w) => w.kind)).toContain('constraint-check-few')
    expect(r.stats.constraint.small.passed).toBe(0)
    expect(r.stats.stressExecuted).toBe(0)
  })

  // 첫 수(N)에 대한 조건. 'N <= 1' 은 보통 후보 300개 중 29개, 작은 후보까지 합쳐 35개가 통과한다(씨앗 gateB 고정)
  const checkOn = (body) => ({ ...ir, unmodeledConstraints: ['condition'], constraintCheck: `function check(input) { const d = input.trim().split(/\\s+/).map(Number); return ${body} }` })
  const FEW_BUT_ENOUGH = checkOn('d[0] <= 1')
  const TOO_FEW = checkOn('d[0] === 1 && d[1] <= 100')

  it('compares as usual when the small candidates bring the passed inputs to 30', async () => {
    const r = await runSolutionGate({ ir: FEW_BUT_ENOUGH, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.stats.constraint.passed).toBeLessThan(30)
    expect(r.stats.constraint.small.passed).toBeGreaterThan(0)
    expect(r.stats.constraint.pooled).toBeGreaterThanOrEqual(30)
    expect([r.ok, r.examplesOnly, r.stressBlocked]).toEqual([true, false, null])
    expect(r.stats.stressExecuted).toBe(r.stats.constraint.pooled)
    expect(r.checks.find((c) => c.check === 'stress').ok).toBe(true)
  })

  it('compares all merged inputs even with the cached stress count of 50', async () => {
    const r = await runSolutionGate({ ir: FEW_BUT_ENOUGH, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun(), stressCount: 50 })
    expect([r.ok, r.examplesOnly, r.stressBlocked]).toEqual([true, false, null])
    expect(r.stats.stressExecuted).toBeGreaterThanOrEqual(30)
    expect(r.warnings.map((w) => w.kind)).not.toContain('brute-too-slow')
  })

  it('compares short merged inputs first so a brute timeout on a long one does not stop them', async () => {
    const base = fakeRun()
    const slowOnLong = async (lang, req) => {
      if (req.code === BRUTE && req.stdin.length > 6) return { status: 'timeout', stdout: '', stderr: '', error: null, timeMs: 1000 }
      return base(lang, req)
    }
    const r = await runSolutionGate({ ir: FEW_BUT_ENOUGH, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples: [examples[1]], run: slowOnLong })
    expect([r.ok, r.examplesOnly, r.stressBlocked]).toEqual([true, false, null])
    expect(r.stats.stressExecuted).toBeGreaterThanOrEqual(30)
    // 줄인 값 범위로 다시 대조하지 않고 합친 입력만으로 기준을 채웠다
    expect(r.stats.stressScaledValues).toBeUndefined()
  })

  it('fails on a mismatch among fewer than 30 passed inputs', async () => {
    // N=1 이고 값이 50 보다 크면 1 을 더하는 틀린 풀이. 예제(1 5, 3 1 2 3)는 맞힌다
    const wrongOnBig = SOLUTION.replace('console.log(s)', 'if (n === 1 && s > 50) {\n  s = s + 1\n}\nconsole.log(s)')
    const r = await runSolutionGate({ ir: TOO_FEW, solution: { code: wrongOnBig }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.stats.constraint.pooled).toBeUndefined()
    expect([r.ok, r.failed, r.who, r.examplesOnly]).toEqual([false, 'stress', 'either', false])
    expect(r.stats.stressExecuted).toBeGreaterThan(0)
    expect(r.stats.stressExecuted).toBeLessThan(30)
    expect(r.counterexample.input.startsWith('1\n')).toBe(true)
  })

  it('stays examples only when fewer than 30 passed inputs all match', async () => {
    const r = await runSolutionGate({ ir: TOO_FEW, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.stats.constraint.pooled).toBeUndefined()
    expect([r.ok, r.examplesOnly, r.stressBlocked]).toEqual([true, true, null])
    expect(r.stats.stressExecuted).toBeGreaterThan(0)
    expect(r.stats.stressExecuted).toBeLessThan(30)
    // 무작위 입력을 대조했으므로 "만들 수 없어 예제로만" 경고는 없다
    expect(r.warnings.map((w) => w.kind)).toContain('constraint-check-few')
    expect(r.warnings.map((w) => w.kind)).not.toContain('examples-only')
    expect(r.stats.maxRuns).toBe(0)
  })

  it('does not filter small candidates again when the check program itself fails', async () => {
    const broken = { ...ir, unmodeledConstraints: ['condition'], constraintCheck: 'function nope() { return true }' }
    const r = await runSolutionGate({ ir: broken, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples, run: fakeRun() })
    expect(r.stats.constraint.error).not.toBe(null)
    expect(r.stats.constraint.small).toBeUndefined()
    expect([r.ok, r.examplesOnly]).toEqual([true, true])
  })
})

describe('constraintCheck in gate A', () => {
  it('passes when every example satisfies check and fails with the example index otherwise', async () => {
    const ok = await runConstraintCheck({ ...ir, constraintCheck: SUM_CHECK }, examples, fakeRun())
    expect(ok.ok).toBe(true)
    const bad = await runConstraintCheck({ ...ir, constraintCheck: 'function check(input) { return !input.startsWith("1") }' }, examples, fakeRun())
    expect(bad.failed).toBe('constraintCheck')
    expect(bad.repair.detail.examples).toEqual([1])
    const broken = await runConstraintCheck({ ...ir, constraintCheck: 'function nope() {}' }, examples, fakeRun())
    expect(broken.ok).toBe(false)
  })

  it('skips when constraintCheck is null and rejects long bound expressions', async () => {
    expect((await runConstraintCheck(ir, examples, fakeRun())).ok).toBe(true)
    const long = { ...ir, vars: [ir.vars[0], { ...ir.vars[1], max: 'N + N + N + N + N + N + N + N + N + N + N' }] }
    expect(checkIrSchema(long).some((e) => /longer than 40/.test(e))).toBe(true)
  })
})

describe('translationGate', () => {
  const sum = (s) => String(s.trim().split(/\s+/).slice(1).reduce((a, b) => a + Number(b), 0)) + '\n'
  it('counts compared cases', async () => {
    const r = await runTranslationGate({ ir, jsCode: SOLUTION, pyCode: 'SUM', examples, run: fakeRun({ SUM: sum }) })
    expect(r.ok).toBe(true)
    expect(r.counts).toEqual({ examples: 2, stress: 50, max: 3 })
  })
  it('marks a mismatch only on large inputs as an integer range suspect', async () => {
    const big = (s) => { const v = Number(sum(s)); return String(v > 100000 ? v + 1 : v) + '\n' }
    const r = await runTranslationGate({ ir, jsCode: SOLUTION, pyCode: 'BIG', examples, run: fakeRun({ BIG: big }), requiredByIntegerRange: true })
    expect(r.ok).toBe(false)
    expect(r.mismatch.stage).toBe('max')
    expect(r.suspectIntegerRange).toBe(true)
  })
})
