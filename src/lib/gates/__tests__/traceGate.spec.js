import { describe, it, expect } from 'vitest'
import { runTraceGate, tracerPrelude, stripModule, observeSamples, repairDetail, failureCodeOf } from '../traceGate.js'
import { shapeOfValue } from '../../tracer/observe.js'
import { runFormatGate } from '../formatGate.js'
import { runSolutionGate } from '../solutionGate.js'
import { DEMO } from '../../../services/aiFake.js'
import { fakeRun } from './fakeSandbox.js'

const examples = DEMO.samples

describe('trace gate', () => {
  it('builds a prelude whose tracer compiles without module syntax', () => {
    const src = tracerPrelude({ maxFrames: 10 })
    expect(src).not.toMatch(/^\s*(import|export)\s/m)
    const r = new Function('ctx', src)({ seed: 0 })
    expect(typeof r.globals.__t.set).toBe('function')
    expect(r.collect().meta.schema).toBe('agm-trace/1')
    expect(stripModule("import {\n  a,\n} from './x.js'\nexport const b = 1\nexport function c() {}")).toBe('\nconst b = 1\nfunction c() {}')
  })

  it('passes the demo problem through gates A, B and C and returns one envelope per example', async () => {
    expect(runFormatGate(DEMO.ir, examples).ok).toBe(true)
    const b = await runSolutionGate({ ir: DEMO.ir, solution: DEMO.solution, brute: DEMO.brute, examples, run: fakeRun, stressCount: 30, minExecuted: 10 })
    expect(b.failed).toBeNull()
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions: DEMO.insertions, examples, run: fakeRun })
    expect(c.failed).toBeNull()
    expect(c.envelopes).toHaveLength(3)
    expect(c.envelopes[0].frames[0].line).toBe(5)
    expect(c.unverifiedViews).toEqual(['v'])
  })

  it('fails the buggy demo solution on random inputs but not on the examples', async () => {
    const b = await runSolutionGate({ ir: DEMO.ir, solution: DEMO.buggy, brute: DEMO.brute, examples, run: fakeRun, stressCount: 60, minExecuted: 10 })
    expect(b.failed).toBe('stress')
    expect(b.counterexample.input).toBeTruthy()
  })

  it('rejects insertions that are not a single __t call', async () => {
    const bad = { insertions: [{ afterLine: 4, call: 'dp.fill(1)' }], notes: [] }
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions: bad, examples, run: fakeRun })
    expect(c.failed).toBe('callForm')
  })

  it('rejects a trace that misses a planned view', async () => {
    const plan = { ...DEMO.plan, views: [...DEMO.plan.views, { id: 'q', type: 'queue', bind: null, bindScope: 'top', why: '' }] }
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan, insertions: DEMO.insertions, examples, run: fakeRun })
    expect(c.failed).toBe('coverage')
  })

  it('rejects a trace whose final view differs from the bound variable', async () => {
    const insertions = { insertions: DEMO.insertions.insertions.filter((x) => x.call !== "__t.set('dp', 0, dp[0])"), notes: [] }
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions, examples, run: fakeRun })
    expect(c.failed).toBe('viewMatch')
  })

  it('reports the frame limit as a frame count failure when every example exceeds it', async () => {
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions: DEMO.insertions, examples, run: fakeRun, maxFrames: 3 })
    expect(c.failed).toBe('frameCount')
    expect(c.excluded).toEqual([0, 1, 2])
  })

  it('drops only the examples past the frame limit and keeps their sample numbers', async () => {
    // 예제 0 은 프레임 18개, 예제 1 은 9개, 예제 2 는 5개
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions: DEMO.insertions, examples, run: fakeRun, maxFrames: 10 })
    expect(c.failed).toBeNull()
    expect(c.excluded).toEqual([0])
    expect(c.envelopes.map((e) => e.meta.sample)).toEqual([1, 2])
    expect(c.warnings).toContainEqual({ kind: 'frame-limit', example: 0, code: 'FRAME_LIMIT' })
  })

  it('drops an example that records no frames and passes on the others', async () => {
    const plan = { grade: 'FULL', views: [{ id: 'v', type: 'scalars', bind: null, bindScope: 'top' }] }
    const insertions = { insertions: [{ afterLine: 4, call: "__t.view('v', 'scalars')" }, { afterLine: 8, call: "__t.set('v', 'i', i)" }], notes: [] }
    const two = [{ input: '1\n5\n', output: '5\n' }, examples[1]]
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan, insertions, examples: two, run: fakeRun })
    expect(c.failed).toBeNull()
    expect(c.excluded).toEqual([0])
    expect(c.envelopes.map((e) => e.meta.sample)).toEqual([1])
    expect(c.warnings).toContainEqual({ kind: 'no-frames', example: 0 })
    const none = await runTraceGate({ solutionCode: DEMO.solution.code, plan, insertions, examples: [two[0]], run: fakeRun })
    expect(none.failed).toBe('frameCount')
  })

  it('runs __t.sync through the sandbox prelude and passes the view match', async () => {
    const plan = { grade: 'FULL', categories: ['dp-1d'], views: [{ id: 'dp', type: 'array1d', bind: 'dp', bindScope: 'top' }] }
    const insertions = {
      insertions: [
        { afterLine: 4, call: "__t.view('dp', 'array1d')" },
        { afterLine: 5, call: "__t.sync('dp', dp)" },
        { afterLine: 8, call: "__t.sync('dp', dp)" },
      ],
      notes: [],
    }
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan, insertions, examples, run: fakeRun })
    expect(c.failed).toBeNull()
    expect(c.envelopes[0].meta.views[0].size).toBe(10)
    expect(c.envelopes[0].meta.categories).toEqual(['dp-1d'])
    expect(c.unverifiedViews).toEqual([])
  })

  it('fails before running with every static violation and packs them into the repair detail', async () => {
    const insertions = { insertions: [{ afterLine: 4, call: "__t.set('dp', 0, 1)" }, { afterLine: 5, call: "__t.mark('dp', 0, 'hot')" }], notes: [] }
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions, examples, run: fakeRun })
    expect(c.failed).toBe('recordSchema')
    expect(c.repair.detail.map((v) => v.code)).toEqual(['UNKNOWN_VIEW', 'UNKNOWN_VIEW', 'VIEW_UNUSED'])
    expect(c.checks.find((x) => x.check === 'coverage').ok).toBe(false)
    expect(failureCodeOf(c)).toEqual({ code: 'UNKNOWN_VIEW', view: 'dp' })
    const long = { detail: Array.from({ length: 30 }, (_, i) => ({ code: 'BAD_ARGS', message: 'x'.repeat(150), line: i })) }
    const s = repairDetail(long, 2000)
    const back = JSON.parse(s)
    expect(s.length).toBeLessThanOrEqual(2000)
    expect(back.violations.length + back.omitted).toBe(30)
    expect(JSON.parse(repairDetail(long, 6000)).violations).toHaveLength(20)
  })

  it('collects runtime violations from one run instead of stopping at the first', async () => {
    const insertions = {
      insertions: [
        { afterLine: 4, call: "__t.view('dp', 'array1d', { size: 2 })" },
        { afterLine: 4, call: "__t.view('v', 'scalars')" },
        { afterLine: 8, call: "__t.set('dp', i, dp[i])" },
        { afterLine: 8, call: "__t.set('v', 'i', { x: i })" },
        { afterLine: 10, call: "__t.set('v', 'best', best)" },
      ],
      notes: [],
    }
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions, examples, run: fakeRun })
    expect(c.failed).toBe('recordSchema')
    expect(c.repair.detail.violations.map((v) => [v.code, v.line])).toEqual([['BAD_VALUE', 8], ['OUT_OF_RANGE', 8]])
  })

  it('measures top-level variables of each example for the plan request', async () => {
    const obs = await observeSamples({ solutionCode: DEMO.solution.code, examples, run: fakeRun })
    expect(obs).toHaveLength(3)
    expect(obs[2]).toEqual({ sample: 2, vars: {
      input: { kind: 'array', length: 2 }, n: { kind: 'number' }, a: { kind: 'array', length: 3 },
      dp: { kind: 'array', length: 3 }, best: { kind: 'number' },
    } })
    expect(shapeOfValue(new Int32Array(11).fill(-1))).toEqual({ kind: 'typed', length: 11, fill: -1 })
    expect(shapeOfValue([[0, 0], [0, 1]])).toEqual({ kind: 'array2d', rows: 2, cols: 2, fill: 0 })
    expect(shapeOfValue([Infinity, Infinity, 1])).toEqual({ kind: 'array', length: 3 })
    expect(shapeOfValue(new Set([1]))).toEqual({ kind: 'set', length: 1 })
  })
})
