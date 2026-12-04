import { describe, it, expect } from 'vitest'
import { runMistakeGate, mistakeInputs, lineDiff, MISTAKE_MAX_INPUTS } from '../mistakeGate.js'
import { DEMO } from '../../../services/aiFake.js'
import { fakeRun } from './fakeSandbox.js'

const SOL = DEMO.solution.code
// 13번째 원소부터 새 구간을 시작하지 않아 긴 입력에서만 틀린다
const BUGGY = DEMO.buggy.code

describe('mistakeInputs', () => {
  it('puts examples and generated inputs in ascending byte order without duplicates, up to the limit', () => {
    const list = mistakeInputs(DEMO.ir, DEMO.samples, 's')
    expect(list.length).toBeLessThanOrEqual(MISTAKE_MAX_INPUTS)
    expect(new Set(list.map((c) => c.input)).size).toBe(list.length)
    for (let i = 1; i < list.length; i++) expect(list[i].bytes).toBeGreaterThanOrEqual(list[i - 1].bytes)
    expect(list.filter((c) => c.source === 'example')).toHaveLength(DEMO.samples.length)
    expect(mistakeInputs(DEMO.ir, DEMO.samples, 's', 5)).toHaveLength(5)
  })

  it('uses the examples only when the IR has unmodeled constraints or is missing', () => {
    const ir = { ...DEMO.ir, unmodeledConstraints: ['A is sorted'] }
    expect(mistakeInputs(ir, DEMO.samples, 's').map((c) => c.source)).toEqual(['example', 'example', 'example'])
    expect(mistakeInputs(null, DEMO.samples, 's')).toHaveLength(3)
  })
})

describe('lineDiff', () => {
  it('marks the replaced line as a deletion and an addition and keeps the rest', () => {
    const d = lineDiff('a\nb\nc', 'a\nB\nc\nd')
    expect(d.map((x) => `${x.kind}:${x.text}`)).toEqual(['same:a', 'del:b', 'add:B', 'same:c', 'add:d'])
    expect(d.find((x) => x.kind === 'add').b).toBe(2)
    expect(d.find((x) => x.kind === 'del').a).toBe(2)
  })
})

describe('runMistakeGate', () => {
  it('finds the smallest input where the variant and the solution print different outputs', async () => {
    const g = await runMistakeGate({ code: SOL, variant: BUGGY, ir: DEMO.ir, examples: DEMO.samples, run: fakeRun, seed: 's' })
    expect(g.ok).toBe(true)
    const c = g.counterexample
    expect(c.expected).not.toBe(c.actual)
    // 예제는 길이 10 이하라 반례가 될 수 없다
    expect(c.source).toBe('random')
    // 같은 목록에서 이보다 작은 입력은 모두 출력이 같다
    for (const x of mistakeInputs(DEMO.ir, DEMO.samples, 's').filter((x) => x.bytes < c.bytes)) {
      const [a, b] = await Promise.all([fakeRun('js', { code: SOL, stdin: x.input }), fakeRun('js', { code: BUGGY, stdin: x.input })])
      expect(a.stdout).toBe(b.stdout)
    }
    expect(g.diff.filter((d) => d.kind !== 'same')).toHaveLength(2)
  })

  it('reports NO_COUNTEREXAMPLE when the variant prints the same output on every input', async () => {
    const harmless = SOL.replace('let best = dp[0];', 'let best = dp[0] + 0;')
    const g = await runMistakeGate({ code: SOL, variant: harmless, ir: DEMO.ir, examples: DEMO.samples, run: fakeRun, seed: 's', limit: 40 })
    expect(g).toMatchObject({ ok: false, reason: 'NO_COUNTEREXAMPLE' })
    expect(g.tried).toBe(mistakeInputs(DEMO.ir, DEMO.samples, 's', 40).length)
  })

  it('stops before running for an unchanged variant, a syntax error or a special judge without checker', async () => {
    const never = () => { throw new Error('must not run') }
    expect(await runMistakeGate({ code: SOL, variant: SOL, ir: DEMO.ir, examples: DEMO.samples, run: never })).toMatchObject({ ok: false, reason: 'NO_COUNTEREXAMPLE', tried: 0 })
    expect(await runMistakeGate({ code: SOL, variant: `${SOL}\nlet (`, ir: DEMO.ir, examples: DEMO.samples, run: never })).toMatchObject({ ok: false, reason: 'SYNTAX' })
    const special = { ...DEMO.ir, judge: { type: 'special' } }
    expect(await runMistakeGate({ code: SOL, variant: BUGGY, ir: special, examples: DEMO.samples, run: never })).toMatchObject({ ok: false, reason: 'SPECIAL_JUDGE' })
  })

  it('counts a run error of the variant as a counterexample', async () => {
    const throws = SOL.replace("console.log(String(best));", "if (n === 4) throw new Error('x');\nconsole.log(String(best));")
    const g = await runMistakeGate({ code: SOL, variant: throws, ir: { ...DEMO.ir, unmodeledConstraints: ['x'] }, examples: DEMO.samples, run: fakeRun })
    expect(g.ok).toBe(true)
    expect(g.counterexample).toMatchObject({ status: 'error', why: 'error', input: DEMO.samples[2].input })
  })
})
