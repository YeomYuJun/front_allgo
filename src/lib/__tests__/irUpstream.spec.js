import { describe, it, expect } from 'vitest'
import { generate, validate, parseArrayLen, parseMultiTest, UNTIL_TESTS_MAX } from '../irGen.js'
import { runFormatGate, checkIrSchema } from '../gates/formatGate.js'
import { runSolutionGate } from '../gates/solutionGate.js'
import { fakeRun } from '../gates/__tests__/fakeSandbox.js'
import { COMPAT_IRS, COMPAT_RUNS, fnv } from './irCompat.fixtures.js'
import CASES from './irUpstream.fixtures.json'

// 기준 커밋(25bcddd)의 irGen 으로 만든 생성 해시와 그 입력의 판독 결과. 새 표기를 더한 뒤에도 같아야 한다
const GOLDEN = {
  plain: ['394e8e38:ok', '3e7cb827:ok', '428ad1a2:ok', '7faf9a23:ok', 'a8d81cac:ok', '8836707a:ok'],
  until: ['1535d172:ok', 'cf0ad87c:ok', 'ccecba6a:ok', '5fecb9d3:ok', '7c3a8900:ok', 'e4b3934d:ok'],
  bracket: ['14e5ac03:ok', '85b1edbf:ok', '4b1ed547:ok', '2c5e50a0:ok', '82e8d962:ok', '172828e3:ok'],
  grid: ['081e9ddd:ok', 'ef54ae5b:ok', '5cc1c22c:ok', '1d5d53c1:ok', '87f4cd27:ok', 'e5380007:ok'],
  multi: ['f36a4fea:ok', 'a9a94084:ok', '34cbcb12:ok', '52644368:ok', 'f3cde61a:ok', 'b704bf25:ok'],
  strings: ['a6222f0d:ok', 'a6d749c0:ok', '904173d8:ok', '07f398df:ok', '09d15be8:ok', '2d299ae1:ok'],
  tree: ['b0a001e6:ok', '2f6b4379:ok', '21fd080e:ok', 'c4f4b8c7:ok', 'd31c5db9:ok', '98477acc:ok'],
  graph: ['12fccb2d:ok', '1624137c:ok', '6c4885cc:ok', '190bbb95:ok', '70b7fcfa:ok', '68fdab8d:ok'],
  perm: ['208d9b5a:ok', 'ef79b3f6:ok', 'bd8876b0:ok', '917537cd:ok', '71e5fadd:ok', '4a281fd9:ok'],
  reals: ['875efab1:ok', '7ab06d56:ok', 'b2f534ee:ok', '64d431ff:ok', 'a9ca5b05:ok', '4eda3171:ok'],
}

const pass = (ir, samples) => runFormatGate(ir, samples)

describe('existing IR notations', () => {
  it('generate and read exactly as before the end-line, rest and whole-line notations', () => {
    for (const [name, ir] of Object.entries(COMPAT_IRS)) {
      const got = COMPAT_RUNS.map(([seed, scale, opts]) => {
        let text
        try { text = generate(ir, seed, scale, opts) } catch (e) { return `throw:${e.code}` }
        return `${fnv(text)}:${validate(ir, text).ok ? 'ok' : 'bad'}`
      })
      expect(got, name).toEqual(GOLDEN[name])
    }
  })
})

describe('multiTest until(<end line>)', () => {
  it('reads an end-line IR exactly as the model wrote it and generates inputs it reads back', () => {
    const { ir, samples } = CASES['end-line-tests']
    expect(ir.multiTest).toEqual({ countVar: 'until(0 0)' })
    const g = pass(ir, samples)
    expect(g.ok, JSON.stringify(g.checks)).toBe(true)
  })

  it('checks for the end line before each test even when its values are outside the variable ranges', () => {
    const ir = { ...CASES['end-line-tests'].ir, unmodeledConstraints: [], constraintCheck: null }
    expect(validate(ir, '2 1\n0 1\n0 1 5\n0 0\n').ok).toBe(true)
    expect(validate(ir, '2 1\n0 1\n0 1 5\n').error.message).toMatch(/end line "0 0"/)
    const text = generate(ir, 's', 0.0002, { counts: 'max' })
    expect(text.trimEnd().split('\n').pop()).toBe('0 0')
    expect(validate(ir, text).ok).toBe(true)
    expect(parseMultiTest(ir)).toEqual({ kind: 'until', marker: ['0', '0'] })
    expect(UNTIL_TESTS_MAX).toBe(5)
  })

  it('rejects an empty end line and a count variable that is not declared', () => {
    const ir = CASES['end-line-tests'].ir
    expect(checkIrSchema({ ...ir, multiTest: { countVar: 'until()' } }).join()).toMatch(/end line tokens/)
    expect(checkIrSchema({ ...ir, multiTest: { countVar: 'Q' } }).join()).toMatch(/must name a variable or be until/)
  })

  it('reads end-line inputs with a rest-of-line tail and with a labeled edge line, grammar fixed by hand', () => {
    const queries = CASES['end-line-weighted-queries']
    const irQueries = {
      ...queries.ir,
      input: [{ line: ['N', 'M'] }, { repeat: 'M', body: [{ line: ['op', 'a', 'b', { array: 'w', len: 'rest(1)' }] }] }],
      multiTest: { countVar: 'until(0 0)' },
    }
    expect(pass(irQueries, queries.samples).ok).toBe(true)
    const edges = CASES['end-line-labeled-edges']
    const irEdges = {
      ...edges.ir,
      vars: [
        { name: 'n', type: 'int', min: 2, max: 1000, charset: null },
        { name: 'm', type: 'int', min: 0, max: 'n * (n - 1) / 2', charset: null },
        { name: 'k', type: 'int', min: 0, max: 'n - 1', charset: null },
        { name: 'c', type: 'char', min: null, max: null, charset: 'RB' },
        { name: 'f', type: 'int', min: 1, max: 'n', charset: null },
        { name: 't', type: 'int', min: 1, max: 'n', charset: null },
      ],
      input: [{ line: ['n', 'm', 'k'] }, { repeat: 'm', body: [{ line: ['c', 'f', 't'] }] }],
      multiTest: { countVar: 'until(0 0 0)' },
    }
    const g = pass(irEdges, edges.samples)
    expect(g.ok, JSON.stringify(g.checks)).toBe(true)
  })
})

describe('array len rest(max)', () => {
  it('reads a varying query tail with rest(max) once the length is fixed by hand', () => {
    const { ir, samples } = CASES['rest-of-line']
    expect(pass(ir, samples).failed).toBe('examples')
    const fixed = { ...ir, input: [ir.input[0], ir.input[1], { repeat: 'M + K', body: [{ line: [{ array: 'Q', len: 'rest(4)' }] }] }] }
    expect(pass(fixed, samples).ok).toBe(true)
  })

  it('takes at most max values, only as the last token, and never generates an empty line', () => {
    expect(parseArrayLen('rest(N - 1)')).toEqual({ kind: 'rest', expr: 'N - 1', marker: null })
    const ir = COMPAT_IRS.plain
    const line = (len) => ({ ...ir, input: [{ line: ['N'] }, { line: [{ array: 'A', len }] }] })
    expect(validate(line('rest(3)'), '1\n1 2 3\n').ok).toBe(true)
    expect(validate(line('rest(2)'), '1\n1 2 3\n').error.message).toMatch(/more than 2 values/)
    for (let i = 0; i < 20; i++) expect(validate(line('rest(3)'), generate(line('rest(3)'), `r${i}`, 0.001)).ok).toBe(true)
    const notLast = { ...ir, input: [{ line: [{ array: 'A', len: 'rest(2)' }, 'N'] }] }
    expect(checkIrSchema(notLast).join()).toMatch(/must be the last token/)
  })
})

describe('whole-line string', () => {
  it('reads a whole-line string IR exactly as the model wrote it once the charset lists the characters', () => {
    const { ir, samples } = CASES['whole-line-string']
    const g = pass(ir, samples)
    expect(g.ok, JSON.stringify(g.checks)).toBe(true)
    const text = generate(ir, 's', 0.001)
    for (const l of text.split('\n').filter(Boolean)) expect(l).toBe(l.trim())
  })
})

describe('schema failure with an example failure', () => {
  it('sends both to the repair request when the examples can still be read', () => {
    const { ir, samples } = CASES['rest-of-line']
    const broken = { ...ir, vars: ir.vars.map((v) => (v.name === 'K' ? { ...v, min: null, max: null } : v)) }
    const g = pass(broken, samples)
    expect(g.failed).toBe('schema')
    expect(g.repair.schema.length).toBeGreaterThan(0)
    expect(g.repair.examples).toMatchObject({ example: 0 })
  })
})

describe('input conditions the generator cannot honor', () => {
  // 장난감 풀이로 경로만 본다: 토큰 수를 세는 풀이와, 올바른 토큰만 세는 풀이
  const countAll = "const t = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/)\nconsole.log(t.length)"
  const countValid = "const t = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/)\nconsole.log(t.filter((x, i) => i < 2 || !/^[A-Z+-]{2}$/.test(x) || /^[UDFBLR][+-]$/.test(x)).length)"
  const toyExamples = (samples) => samples.map((s) => ({ input: s.input, output: `${s.input.trim().split(/\s+/).length}\n` }))

  it('a move-token pattern compares on examples only once a constraintCheck rejects most random moves', async () => {
    const { ir, samples } = CASES['move-token-pattern']
    const examples = toyExamples(samples)
    const run = (stress) => runSolutionGate({ ir: stress, solution: { code: countAll }, brute: { code: countValid }, examples, run: fakeRun, stressCount: 30, maxInput: false })
    const without = await run(ir)
    expect(without.failed).toBe('stress')
    const check = "function check(input) { const t = input.trim().split(/\\s+/); let i = 1; for (let c = Number(t[0]); c > 0; c--) { const n = Number(t[i++]); for (let k = 0; k < n; k++) if (!/^[UDFBLR][+-]$/.test(t[i++])) return false } return true }"
    const g = await run({ ...ir, unmodeledConstraints: ['each move is a face letter followed by + or -'], constraintCheck: check })
    expect(g.ok, JSON.stringify(g.checks)).toBe(true)
    expect(g.examplesOnly).toBe(true)
    expect(g.warnings.map((w) => w.kind)).toContain('constraint-check-few')
  })

  it('an odd-count guarantee compares on examples only when its constraintCheck times out', async () => {
    const { ir, samples } = CASES['odd-count-guarantee']
    const examples = toyExamples(samples)
    // 정수더미를 펼쳐 세는 check 는 2^31 범위에서 시간 안에 끝나지 않는다. 그 실행을 시간 초과로 돌려준다
    const run = (lang, req) => (/function check/.test(req.code) ? Promise.resolve({ status: 'timeout', stdout: '', error: null }) : fakeRun(lang, req))
    const stressed = { ...ir, unmodeledConstraints: ['at most one integer appears an odd number of times'], constraintCheck: 'function check(input) { return true }' }
    const g = await runSolutionGate({ ir: stressed, solution: { code: countAll }, brute: { code: countAll }, examples, run, stressCount: 30, maxInput: false })
    expect(g.ok, JSON.stringify(g.checks)).toBe(true)
    expect(g.examplesOnly).toBe(true)
  })
})
