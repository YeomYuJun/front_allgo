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

  it('sends cached plan and insertions versions in basedOn when repairing after a cache hit', async () => {
    const http = createFakeAiHttp({ scenario: 'trace', delayMs: 0 })
    const bad = { insertions: DEMO.insertions.insertions.filter((x) => x.afterLine !== 5), notes: [] }
    const env = (ver, data) => [{ ver, data }]
    const stageBodies = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        if (url === '/problems') {
          const r = await http.post(url, body)
          const artifacts = { ir: env(1, DEMO.ir), solution: env(1, DEMO.solution), brute: env(1, DEMO.brute), plan: env(3, DEMO.plan), insertions: env(4, bad) }
          return { status: 200, data: { problemHash: r.data.problemHash, cache: 'hit', artifacts, jobId: null, runId: r.data.runId } }
        }
        if (url.endsWith('/stages/instrument')) stageBodies.push(body)
        return http.post(url, body)
      },
    }
    const api = createAiApi({ http: wrapped })
    const p = useAiPipeline({ api, runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect(p.state.phase).toBe('done')
    expect(stageBodies[0]).toMatchObject({ mode: 'repair', basedOn: { solution: 1, plan: 3, insertions: 4 } })
  }, 30000)

  it('passes the last trace failure to the first instrument request after a downgrade', async () => {
    const http = createFakeAiHttp({ scenario: 'none', delayMs: 0 })
    const bodies = []
    const wrapped = { get: http.get, post: (url, body) => { if (url.endsWith('/stages/instrument')) bodies.push(body); return http.post(url, body) } }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    const afterDowngrade = bodies.filter((b) => b.mode === 'first')[1]
    expect(afterDowngrade.failure.kind).toBe('viewMatch')
  }, 30000)

  it('shows a sentence instead of the raw code when the AI service fails', async () => {
    const http = createFakeAiHttp({ scenario: 'ok', delayMs: 0 })
    const wrapped = {
      post: http.post,
      async get(url) {
        const r = await http.get(url)
        return { ...r, data: { ...r.data, status: 'failed', result: null, error: { code: 'UPSTREAM_ERROR' } } }
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect(p.state.end.title).toBe('AI 서비스에서 오류가 났습니다')
    expect(p.state.end.message).not.toContain('UPSTREAM_ERROR')
  }, 30000)

  it('marks the Python tab unavailable when the runtime cannot load', async () => {
    const p = pipelineFor('ok')
    await p.start(problem)
    await p.requestPython()
    expect(p.state.python.state).toBe('unavailable')
  }, 30000)

  it('counts only new problems, reopens a cached one at zero, and ends a new one with NEW_PROBLEM_LIMIT', async () => {
    const p = pipelineFor('ok')
    await p.refreshQuota()
    expect([p.quota.remaining, p.quota.limit]).toEqual([3, 3])
    for (let i = 0; i < 3; i++) await p.start({ ...problem, statement: `${problem.statement}\n${i}` })
    await p.refreshQuota()
    expect(p.quota.remaining).toBe(0)
    await p.start({ ...problem, statement: `${problem.statement}\n0` })
    expect([p.state.cache, p.state.phase, p.state.end]).toEqual(['hit', 'done', null])
    await p.start(problem)
    expect([p.state.phase, p.state.end.title, p.quota.remaining]).toEqual(['ended', '오늘 새 문제 한도를 다 썼습니다', 0])
  }, 60000)

  it('keeps a finished result when leaving for the input screen and reopens it without a server call', async () => {
    const p = pipelineFor('ok')
    await p.start(problem)
    const hash = p.state.hash
    p.leave()
    expect([p.state.phase, p.state.envelopes.length, p.kept.length]).toEqual(['input', 0, 1])
    expect(p.reopen(p.kept[0].id)).toBe(true)
    expect([p.state.phase, p.state.hash, p.state.envelopes.length, p.kept.length]).toEqual(['done', hash, 3, 0])
    expect(p.state.gates.C.ok).toBe(true)
  }, 30000)

  it('runs the verified solution on a custom input and returns its output, brute check and trace', async () => {
    const p = pipelineFor('ok')
    await p.start(problem)
    const r = await p.runCustom('4\n3 -1 2 -5\n')
    expect([r.status, r.stdout.trim(), r.brute.same]).toEqual(['ok', '4', true])
    expect(r.envelope.frames.length).toBeGreaterThan(0)
    const bad = await p.runCustom('not a number')
    expect(bad.envelope).toBeNull()
    p.leave()
    expect(await p.runCustom('1\n1\n')).toBeNull()
  }, 30000)

  it('flags a solution without loops or self calls as having no state', () => {
    expect(preVerdict('const a = 1;\nconsole.log(a + 1);')).toEqual({ noState: true, scale: false })
    expect(preVerdict(DEMO.solution.code).noState).toBe(false)
  })
})
