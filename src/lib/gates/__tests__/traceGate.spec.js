import { describe, it, expect } from 'vitest'
import { runTraceGate, tracerPrelude, stripModule } from '../traceGate.js'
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

  it('reports the frame limit as a frame count failure', async () => {
    const c = await runTraceGate({ solutionCode: DEMO.solution.code, plan: DEMO.plan, insertions: DEMO.insertions, examples, run: fakeRun, maxFrames: 3 })
    expect(c.failed).toBe('frameCount')
  })
})
