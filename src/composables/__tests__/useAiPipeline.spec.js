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

  // 단계 요청 본문을 차례대로 모으는 가짜 서버
  function recorded(opts, intercept) {
    const http = createFakeAiHttp({ delayMs: 0, ...opts })
    const bodies = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        const m = /\/stages\/(\w+)$/.exec(url)
        if (m) bodies.push({ stage: m[1], ...body })
        if (/\/signals$/.test(url)) bodies.push({ stage: 'signals', ...body })
        if (intercept) { const r = intercept(url, body); if (r) throw r }
        return http.post(url, body)
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    const modes = (stage) => bodies.filter((b) => b.stage === stage).map((b) => b.mode)
    return { p, bodies, modes }
  }

  it('sends the observed variable shapes with the first plan request', async () => {
    const { p, bodies } = recorded({ scenario: 'ok' })
    await p.start(problem)
    const plan = bodies.find((b) => b.stage === 'plan')
    expect(plan.preVerdict.observed.map((o) => o.sample)).toEqual([0, 1, 2])
    expect(plan.preVerdict.observed[0].vars.dp).toEqual({ kind: 'array', length: 10 })
    expect(p.state.legacyServer).toBe(false)
  }, 30000)

  it('hands the insertions to a stronger model after two failed repairs', async () => {
    const { p, modes } = recorded({ scenario: 'escalate' })
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.escalated, p.state.downgraded]).toEqual(['done', 'FULL', true, false])
    expect(modes('instrument')).toEqual(['first', 'repair', 'repair', 'escalate'])
  }, 30000)

  it('revises the plan after a view match failure survives escalation and records again', async () => {
    const { p, modes, bodies } = recorded({ scenario: 'revise' })
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.downgraded]).toEqual(['done', 'FULL', true])
    expect(modes('plan')).toEqual(['first', 'revise'])
    expect(modes('instrument')).toEqual(['first', 'repair', 'repair', 'escalate', 'first'])
    const attempts = bodies.filter((b) => b.stage === 'signals' && b.gates && b.gates[0].gate === 'C').map((b) => b.gates[0].attempt)
    expect(attempts).toEqual([0, 1, 2, 3, 0])
  }, 30000)

  it('falls back to the old order when the server rejects the new modes', async () => {
    const reject = (url, body) => (['escalate', 'revise'].includes(body.mode)
      ? Object.assign(new Error('x'), { response: { status: 400, data: { error: 'INVALID_REQUEST', reason: 'body/mode must be equal to one of the allowed values' }, headers: {} } })
      : null)
    const { p, modes } = recorded({ scenario: 'none' }, reject)
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.downgraded, p.state.legacyServer]).toEqual(['done', 'NONE', true, true])
    expect(modes('plan')).toEqual(['first', 'downgrade'])
    expect(modes('instrument')).toEqual(['first', 'repair', 'repair', 'escalate', 'first', 'repair', 'repair'])
  }, 30000)

  it('shows code only when the daily repair limit stops the instrument ladder', async () => {
    const limit = (url, body) => (body.mode === 'escalate'
      ? Object.assign(new Error('x'), { response: { status: 429, data: { error: 'REPAIR_LIMIT', reason: 'hash' }, headers: {} } })
      : null)
    const { p, modes } = recorded({ scenario: 'none' }, limit)
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.end, p.state.escalated]).toEqual(['done', 'NONE', null, false])
    expect(modes('plan')).toEqual(['first', 'revise'])
  }, 30000)

  it('reanalyzes when the constraint check rejects an example', async () => {
    let n = 0
    // 첫 IR 의 constraintCheck 는 예제 0 을 거절하고, 재분석한 IR 에는 constraintCheck 가 없다
    const http = createFakeAiHttp({ scenario: 'ok', delayMs: 0 })
    const wrapped = {
      post: http.post,
      async get(url) {
        const r = await http.get(url)
        const a = r.data.result && r.data.result.artifact
        if (a && a.stage === 'ir' && n++ === 0) a.data = { ...a.data, constraintCheck: "function check(input) { return !input.startsWith('10') }" }
        return r
      },
    }
    const q = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await q.start(problem)
    expect([q.state.phase, q.state.repairs.analyze]).toEqual(['done', 1])
    expect(q.state.gates.A.checks.map((c) => c.check)).toContain('constraintCheck')
  }, 30000)

  it('sends the rule and line of each instrumentable violation with the solution repair', async () => {
    let n = 0
    const http = createFakeAiHttp({ scenario: 'ok', delayMs: 0 })
    const bodies = []
    const wrapped = {
      async post(url, body) { if (url.endsWith('/stages/solve')) bodies.push(body); return http.post(url, body) },
      async get(url) {
        const r = await http.get(url)
        const a = r.data.result && r.data.result.artifact
        if (a && a.stage === 'solution' && n++ === 0) a.data = { ...a.data, code: a.data.code.replace('const n = Number(input[0]);', 'const n = Number(input[0]); const z = 0;') }
        return r
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    const repair = bodies.find((b) => b.mode === 'repair')
    expect(p.state.phase).toBe('done')
    expect(repair.failure.kind).toBe('instrumentable')
    expect(JSON.parse(repair.failure.detail)).toEqual([{
      rule: 'one-statement-per-line', line: 2, message: 'more than one statement starts on this line',
      text: 'const n = Number(input[0]); const z = 0;',
    }])
  }, 30000)

  it('fixes the brute force once when the arbiter sides with the solution and finishes the stress check', async () => {
    const { p, modes } = recorded({ scenario: 'brutefix' })
    await p.start(problem)
    expect([p.state.phase, p.state.end, p.state.repairs.solve]).toEqual(['done', null, 1])
    expect(p.state.brute.code).toBe(DEMO.brute.code)
    expect(modes('solve')).toEqual(['first', 'requery', 'arbitrate', 'bruteRepair'])
  }, 30000)

  it('ends as unverified when the server does not know the brute force repair, without marking the server as legacy', async () => {
    const reject = (url, body) => (body.mode === 'bruteRepair'
      ? Object.assign(new Error('x'), { response: { status: 400, data: { error: 'INVALID_REQUEST', reason: 'body/mode must be equal to one of the allowed values' }, headers: {} } })
      : null)
    const { p, modes } = recorded({ scenario: 'brutefix' }, reject)
    await p.start(problem)
    expect([p.state.phase, p.state.end.kind, p.state.legacyServer]).toEqual(['ended', 'unverified', false])
    expect(p.state.end.message).toContain('완전탐색을 고치지 못해')
    expect(modes('solve')).toEqual(['first', 'requery', 'arbitrate', 'bruteRepair'])
  }, 30000)

  describe('automatic retry when the server is busy', () => {
    const busy = (code) => Object.assign(new Error('x'), { response: { status: 429, data: { error: code }, headers: {} } })
    function busyPipeline(intercept, wrapGet) {
      const http = createFakeAiHttp({ scenario: 'ok', delayMs: 0 })
      const posts = []
      const wrapped = {
        async post(url, body) { posts.push(url); const r = intercept(url, body); if (r) throw r; return http.post(url, body) },
        get: wrapGet ? (url) => wrapGet(url, http) : http.get,
      }
      const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0, busyWaitMs: 0 })
      return { p, posts }
    }

    it('requests the same stage again after two QUEUE_FULL answers and finishes', async () => {
      let n = 0
      const { p, posts } = busyPipeline((url) => (url.endsWith('/stages/plan') && n++ < 2 ? busy('QUEUE_FULL') : null))
      await p.start(problem)
      expect([p.state.phase, p.state.end]).toEqual(['done', null])
      expect(posts.filter((u) => u.endsWith('/stages/plan'))).toHaveLength(3)
    }, 30000)

    it('requests the stage again when a job fails with an upstream rate limit', async () => {
      let failed = false
      const { p, posts } = busyPipeline(() => null, async (url, http) => {
        const r = await http.get(url)
        if (r.data.task === 'solution' && !failed) {
          failed = true
          return { ...r, data: { ...r.data, status: 'failed', result: null, error: { code: 'RATE_LIMITED' } } }
        }
        return r
      })
      await p.start(problem)
      expect(p.state.phase).toBe('done')
      expect(posts.filter((u) => u.endsWith('/stages/solve'))).toHaveLength(2)
    }, 30000)

    it('gives up after two minutes of waiting in one stage', async () => {
      const { p, posts } = busyPipeline((url) => (url.endsWith('/stages/plan') ? busy('RATE_LIMITED') : null))
      await p.start(problem)
      expect([p.state.phase, p.state.end.title]).toEqual(['ended', '요청이 너무 잦습니다'])
      // 대기 2, 4, 8 초 뒤 10초씩 10번: 합계 114초. 다음 10초는 2분을 넘으므로 14번째 요청에서 멈춘다
      expect(posts.filter((u) => u.endsWith('/stages/plan'))).toHaveLength(14)
    }, 30000)
  })

  it('keeps working against a server that knows none of the new fields', async () => {
    const { p, modes, bodies } = recorded({ scenario: 'trace', legacy: true })
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.legacyServer]).toEqual(['done', 'FULL', true])
    expect(modes('plan')).toEqual(['first', 'first'])
    expect(bodies.filter((b) => b.stage === 'plan')[1].preVerdict.observed).toBeUndefined()
    expect(modes('instrument')).toEqual(['first', 'repair'])
  }, 30000)

  it('uses cached insertions only when they were made from the chosen plan version', async () => {
    const http = createFakeAiHttp({ scenario: 'ok', delayMs: 0 })
    const bad = { insertions: [], notes: [] }
    const stages = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        if (url === '/problems') {
          const r = await http.post(url, body)
          const artifacts = {
            ir: [{ ver: 1, data: DEMO.ir }], solution: [{ ver: 1, data: DEMO.solution }], brute: [{ ver: 1, data: DEMO.brute }],
            plan: [{ ver: 2, data: DEMO.plan }],
            insertions: [{ ver: 5, planVer: 1, data: bad }, { ver: 4, planVer: 2, data: DEMO.insertions }],
          }
          return { status: 200, data: { problemHash: r.data.problemHash, cache: 'hit', artifacts, jobId: null, runId: r.data.runId } }
        }
        if (/\/stages\//.test(url)) stages.push(url)
        return http.post(url, body)
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect([p.state.phase, p.state.versions.insertions, stages.length]).toEqual(['done', 4, 0])
  }, 30000)

  it('flags a solution without loops or self calls as having no state', () => {
    expect(preVerdict('const a = 1;\nconsole.log(a + 1);')).toEqual({ noState: true, scale: false })
    expect(preVerdict(DEMO.solution.code).noState).toBe(false)
  })
})
