import { describe, it, expect } from 'vitest'
import { useAiPipeline, preVerdict } from '../useAiPipeline.js'
import { createAiApi } from '../../services/aiApi.js'
import { createFakeAiHttp, DEMO } from '../../services/aiFake.js'
import { fakeRun } from '../../lib/gates/__tests__/fakeSandbox.js'

function pipelineFor(scenario) {
  const api = createAiApi({ http: createFakeAiHttp({ scenario, delayMs: 0 }) })
  return useAiPipeline({ api, runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
}

const problem = { statement: DEMO.statement, samples: DEMO.samples }

describe('useAiPipeline with the fake server', () => {
  it('finishes the demo problem with one envelope per example', async () => {
    const p = pipelineFor('ok')
    await p.start(problem)
    expect(p.state.end).toBeNull()
    expect(p.state.phase).toBe('done')
    expect(p.state.grade).toBe('FULL')
    expect(p.state.envelopes).toHaveLength(3)
    expect(p.state.repairs.solve).toBe(0)
  }, 30000)

  it('fixes a solution that fails random inputs through requery', async () => {
    const p = pipelineFor('repair')
    await p.start(problem)
    expect(p.state.phase).toBe('done')
    expect(p.state.repairs.solve).toBe(1)
    expect(p.state.solution.code).toBe(DEMO.solution.code)
  }, 30000)

  it('ends as unverified after the repair limit with a counterexample', async () => {
    const p = pipelineFor('fail')
    await p.start(problem)
    expect(p.state.phase).toBe('ended')
    expect(p.state.end.kind).toBe('unverified')
    expect(p.state.end.counterexample.input).toBeTruthy()
    expect(p.state.envelopes).toHaveLength(0)
  }, 30000)

  it('ends as unverified when the server has no arbiter for the disagreement', async () => {
    const p = pipelineFor('noarbiter')
    await p.start(problem)
    expect([p.state.phase, p.state.end.kind]).toEqual(['ended', 'unverified'])
    expect(p.state.end.message).toContain('따로 계산할 모델')
  }, 30000)

  it('repairs failing insertions, then downgrades and shows code only when they keep failing', async () => {
    const a = pipelineFor('trace')
    await a.start(problem)
    expect([a.state.phase, a.state.grade, a.state.repairs.instrument]).toEqual(['done', 'FULL', 1])
    const b = pipelineFor('none')
    await b.start(problem)
    expect([b.state.phase, b.state.grade, b.state.downgraded, b.state.envelopes.length]).toEqual(['done', 'NONE', true, 0])
  }, 30000)

  it('marks the Python tab unavailable when the runtime cannot load', async () => {
    const p = pipelineFor('ok')
    await p.start(problem)
    await p.requestPython()
    expect(p.state.python.state).toBe('unavailable')
  }, 30000)

  it('flags a solution without loops or self calls as having no state', () => {
    expect(preVerdict('const a = 1;\nconsole.log(a + 1);')).toEqual({ noState: true, scale: false })
    expect(preVerdict(DEMO.solution.code).noState).toBe(false)
  })
})
