import { describe, it, expect } from 'vitest'
import { useAiPipeline, preVerdict, gateBChecks, resolveScene, resolveMistake, kitViewType } from '../useAiPipeline.js'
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
    expect(p.state.end.message).toContain('따로 계산할 AI 모델')
  }, 30000)

  it('continues to the visualization as examples only when the brute force never finishes on random inputs', async () => {
    const http = createFakeAiHttp({ scenario: 'slowbrute', delayMs: 0 })
    const signals = []
    const wrapped = { get: http.get, async post(url, body) { if (/\/signals$/.test(url)) signals.push(...(body.gates || [])); return http.post(url, body) } }
    // 끝나지 않는 반복문이 있는 코드는 예제 입력에서만 실행하고, 그 밖의 입력은 시간 초과로 돌려준다
    const known = DEMO.samples.map((s) => s.input)
    const run = (lang, req) => (req.code.includes('while (true)') && !known.includes(req.stdin)
      ? Promise.resolve({ status: 'timeout', stdout: '', stderr: '', error: null, timeMs: 1000, extra: null })
      : fakeRun(lang, req))
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect([p.state.phase, p.state.end, p.state.repairs.solve]).toEqual(['done', null, 0])
    expect(p.state.envelopes).toHaveLength(3)
    expect([p.state.gates.B.ok, p.state.gates.B.examplesOnly, p.state.gates.B.stressBlocked]).toEqual([true, true, 'brute'])
    expect(p.state.warnings).toContainEqual({ kind: 'brute-too-slow' })
    expect(p.state.warnings.some((w) => w.kind === 'examples-only')).toBe(false)
    const b = signals.filter((s) => s.gate === 'B')
    expect(b.filter((s) => s.check === 'stress').map((s) => s.result)).toEqual(['fail'])
    expect(b.some((s) => s.check === 'maxInput')).toBe(false)
    expect(b.filter((s) => s.check === 'sampleMatch').every((s) => s.result === 'pass')).toBe(true)
  }, 30000)

  it('repairs failing insertions, then downgrades and shows code only when they keep failing', async () => {
    const a = pipelineFor('trace')
    await a.start(problem)
    expect([a.state.phase, a.state.grade, a.state.repairs.instrument]).toEqual(['done', 'FULL', 1])
    const b = pipelineFor('none')
    await b.start(problem)
    expect([b.state.phase, b.state.grade, b.state.downgraded, b.state.envelopes.length]).toEqual(['done', 'NONE', true, 0])
  }, 30000)

  it('traces a visualization solution when the plan reports a missing structure', async () => {
    const http = createFakeAiHttp({ scenario: 'viz', delayMs: 0 })
    const bodies = []
    const wrapped = { get: http.get, post: (url, body) => { if (/\/stages\//.test(url)) bodies.push({ stage: url.split('/').pop(), ...body }); return http.post(url, body) } }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.envelopes.length]).toEqual(['done', 'FULL', 3])
    expect(p.state.solution.code).toBe(DEMO.solution.code)
    expect(p.state.vizSolution.code).toBe(DEMO.vizSolution.code)
    expect(p.state.structureMissing.structure).toBe('heap')
    // 시각화용 풀이 검사는 최대 입력 실행을 하지 않는다
    expect(p.state.vizGate.checks.map((c) => c.check)).not.toContain('maxInput')
    expect(p.state.gates.B.checks.map((c) => c.check)).toContain('maxInput')
    const viz = bodies.find((b) => b.mode === 'vizSolve')
    expect(viz.vizTarget).toEqual({ category: 'heap', structure: 'heap' })
    expect(viz.basedOn).toMatchObject({ ir: 1, solution: 1, brute: 1 })
    expect(bodies.filter((b) => b.stage === 'plan').map((b) => b.target || 'solution')).toEqual(['solution', 'viz-solution'])
    expect(bodies.find((b) => b.stage === 'instrument')).toMatchObject({ target: 'viz-solution', basedOn: { plan: 2, 'viz-solution': 1 } })
  }, 30000)

  it('reuses the cached visualization solution, its plan and insertions without new stage requests', async () => {
    const http = createFakeAiHttp({ scenario: 'viz', delayMs: 0 })
    const bodies = []
    const wrapped = { get: http.get, post: (url, body) => { if (/\/stages\//.test(url)) bodies.push({ stage: url.split('/').pop(), ...body }); return http.post(url, body) } }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect(p.state.vizSolution).not.toBeNull()
    const before = bodies.length
    await p.start(problem)
    expect([p.state.cache, p.state.phase, p.state.grade, p.state.envelopes.length]).toEqual(['hit', 'done', 'FULL', 3])
    expect(p.state.vizSolution.code).toBe(DEMO.vizSolution.code)
    expect(bodies.length).toBe(before)
    expect(p.state.versions).toMatchObject({ solution: 1, 'viz-solution': 1, plan: 2, insertions: 1 })
  }, 30000)

  it('does not reuse a cached visualization solution written for another structure', async () => {
    const http = createFakeAiHttp({ scenario: 'viz', delayMs: 0 })
    const env = (ver, data, extra = {}) => [{ ver, data, ...extra }]
    const missing = { category: 'heap', structure: 'heap', reason: '힙을 만들지 않습니다.' }
    const bodies = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        if (url === '/problems') {
          const r = await http.post(url, body)
          const artifacts = {
            ir: env(1, DEMO.ir), solution: env(1, DEMO.solution), brute: env(1, DEMO.brute),
            plan: env(1, { ...DEMO.plan, structureMissing: missing }, { forStage: 'solution', forVer: 1 }),
            'viz-solution': env(1, { ...DEMO.vizSolution, target: { category: 'queue-deque', structure: 'queue' } }),
          }
          return { status: 200, data: { problemHash: r.data.problemHash, cache: 'partial', artifacts, jobId: null, runId: r.data.runId } }
        }
        if (/\/stages\//.test(url)) bodies.push({ stage: url.split('/').pop(), ...body })
        return http.post(url, body)
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect(p.state.phase).toBe('done')
    expect(bodies[0]).toMatchObject({ stage: 'solve', mode: 'vizSolve', vizTarget: { category: 'heap', structure: 'heap' } })
  }, 30000)

  it('falls back to the submission solution and its plan when the visualization solution fails', async () => {
    const http = createFakeAiHttp({ scenario: 'vizfail', delayMs: 0 })
    const bodies = []
    const wrapped = { get: http.get, post: (url, body) => { if (/\/stages\//.test(url)) bodies.push({ stage: url.split('/').pop(), ...body }); return http.post(url, body) } }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect([p.state.phase, p.state.grade, p.state.envelopes.length, p.state.vizSolution]).toEqual(['done', 'FULL', 3, null])
    expect(p.state.structureMissing.reason).toBeTruthy()
    expect(bodies.filter((b) => b.mode === 'vizSolve' || b.mode === 'vizRepair').map((b) => b.mode)).toEqual(['vizSolve', 'vizRepair'])
    const ins = bodies.find((b) => b.stage === 'instrument')
    expect(ins.target).toBeUndefined()
    expect(ins.basedOn.plan).toBe(1)
  }, 30000)

  it('runs the last unverified solution on a custom input after a verification failure', async () => {
    const p = pipelineFor('fail')
    await p.start(problem)
    expect(p.canRunCustom()).toBe(true)
    const r = await p.runCustom('3\n1 2 3\n')
    expect(r.status).toBe('ok')
    expect(r.envelope).toBeNull()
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

  it('sends the cached solution and brute versions in basedOn when the cached solution fails gate B', async () => {
    const http = createFakeAiHttp({ scenario: 'repair', delayMs: 0 })
    const env = (ver, data) => [{ ver, data }]
    const solveBodies = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        if (url === '/problems') {
          const r = await http.post(url, body)
          // 저장된 풀이는 무작위 입력에서 틀린다(게이트 B 의 stress 실패 뒤 requery)
          const artifacts = { ir: env(1, DEMO.ir), solution: env(2, DEMO.buggy), brute: env(3, DEMO.brute) }
          return { status: 200, data: { problemHash: r.data.problemHash, cache: 'partial', artifacts, jobId: null, runId: r.data.runId } }
        }
        if (url.endsWith('/stages/solve')) solveBodies.push(body)
        return http.post(url, body)
      },
    }
    const api = createAiApi({ http: wrapped })
    const p = useAiPipeline({ api, runner: { run: fakeRun, dispose() {} }, pollMs: 0 })
    await p.start(problem)
    expect(solveBodies[0]).toMatchObject({ mode: 'requery', basedOn: { ir: 1, solution: 2, brute: 3 } })
    expect(p.state.phase).toBe('done')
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

  it('opens a saved record as a finished run without a server call', async () => {
    const p = pipelineFor('ok')
    await p.start(problem)
    const saved = JSON.parse(JSON.stringify({ kind: 'allgomath-ai-record', version: 1, problem: p.state.problem, hash: p.state.hash, plan: p.state.plan, record: p.state.record, insertions: p.state.insertions, notes: p.state.notes, solution: p.state.solution, envelopes: p.state.envelopes }))
    p.leave()
    expect(p.openRecord({ kind: 'other' })).toBe(false)
    expect(p.openRecord(saved)).toBe(true)
    expect([p.state.phase, p.state.hash, p.state.envelopes.length, p.state.insertions.length > 0]).toEqual(['done', saved.hash, 3, true])
  }, 30000)

  it('records an accepted problem and continues an unfinished run with its run id, or the new one if the server forgot it', async () => {
    for (const forgotten of [false, true]) {
      const http = createFakeAiHttp({ scenario: 'ok', delayMs: 0 })
      const sent = [], log = []
      const wrapped = {
        get: http.get,
        async post(url, body) {
          if (/\/stages\//.test(url)) {
            sent.push(body.runId)
            if (body.runId === 'old-run') {
              if (forgotten) throw Object.assign(new Error('gone'), { response: { status: 404, data: { error: 'RUN_NOT_FOUND' } } })
              body = { ...body, runId: lastRun }
            }
          }
          const r = await http.post(url, body)
          if (url === '/problems') { lastRun = r.data.runId; r.data = { ...r.data, cache: 'partial' } }
          return r
        },
      }
      let lastRun = null
      const recent = { put: (e) => log.push(['put', e.hash, e.runId, e.done]), update: (h, e) => log.push(['update', h, e.done]) }
      const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0, recent })
      await p.start(problem, { runId: 'old-run' })
      expect([p.state.phase, p.state.end]).toEqual(['done', null])
      expect(sent[0]).toBe('old-run')
      expect(log).toEqual([['put', p.state.hash, 'old-run', false], ['update', p.state.hash, true]])
      if (forgotten) expect(sent[1]).toBe(lastRun)
    }
  }, 30000)

  it('keeps a running analysis and a finished result when the page goes away', async () => {
    const p = pipelineFor('ok')
    const run = p.start(problem)
    p.detach()
    await run
    expect(p.state.phase).toBe('done')
    p.detach()
    expect([p.state.phase, p.state.envelopes.length]).toEqual(['done', 3])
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
    expect(plan.preVerdict.observed[0].vars.dp).toEqual({ kind: 'array', length: 8 })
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
        if (a && a.stage === 'ir' && n++ === 0) a.data = { ...a.data, constraintCheck: "function check(input) { return !input.startsWith('8') }" }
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

describe('gateBChecks', () => {
  const passed = [{ check: 'syntax', ok: true }, { check: 'examples', ok: true }]
  it('blames only the failing side and skips stress failures without a counterexample', () => {
    expect(gateBChecks({ checks: [{ check: 'syntax', ok: false }], failed: 'syntax', who: 'brute' }))
      .toEqual({ solution: [], brute: ['syntax'] })
    expect(gateBChecks({ checks: [...passed, { check: 'stress', ok: false }], failed: 'stress', who: 'either', counterexample: { input: '1' } }))
      .toEqual({ solution: ['syntax', 'examples', 'stress'], brute: ['syntax', 'stress'] })
    expect(gateBChecks({ checks: [...passed, { check: 'stress', ok: false }], failed: 'stress', who: 'generator', counterexample: null }))
      .toEqual({ solution: ['syntax', 'examples'], brute: ['syntax'] })
    expect(gateBChecks({ checks: [...passed, { check: 'stress', ok: true }, { check: 'maxInput', ok: false }], failed: 'maxInput', who: 'solution' }))
      .toEqual({ solution: ['syntax', 'examples', 'stress', 'maxInput'], brute: ['syntax', 'stress'] })
  })
})

describe('useAiPipeline kit path', () => {
  function kitRun(opts, scene) {
    const http = createFakeAiHttp({ delayMs: 0, ...opts })
    const bodies = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        const m = /\/stages\/(\w+)$/.exec(url)
        if (m) bodies.push({ stage: m[1], ...body })
        if (/\/signals$/.test(url)) bodies.push({ stage: 'signals', ...body })
        return http.post(url, body)
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0, scene })
    const instr = () => bodies.filter((b) => b.stage === 'instrument').map((b) => `${b.format || 'verbs'}:${b.mode}`)
    const kitSignals = () => bodies.filter((b) => b.stage === 'signals' && b.gates).flatMap((b) => b.gates).filter((g) => g.stage === 'composition')
    return { p, bodies, instr, kitSignals }
  }

  it('resolves the scene setting from the option, the dev query and the env value', () => {
    expect(resolveScene({ explicit: 'prefer', search: '?scene=off', envValue: 'fallback', dev: true })).toBe('prefer')
    expect(resolveScene({ search: '?scene=fallback', envValue: 'prefer', dev: true })).toBe('fallback')
    expect(resolveScene({ search: '?scene=fallback', envValue: 'prefer', dev: false })).toBe('prefer')
    expect(resolveScene({ envValue: 'bogus' })).toBe('off')
  })

  it('records with the kit first under prefer and grades FULL when nothing is left out', async () => {
    const { p, bodies, instr, kitSignals } = kitRun({ scenario: 'ok' }, 'prefer')
    await p.start(problem)
    expect([p.state.phase, p.state.record, p.state.grade]).toEqual(['done', 'kit', 'FULL'])
    expect(instr()).toEqual(['kit:first'])
    expect(p.state.composition.scene).toEqual(DEMO.composition.scene)
    expect(p.state.envelopes).toHaveLength(3)
    expect(p.state.gates.C.viewStats).toHaveLength(3)
    const req = bodies.find((b) => b.format === 'kit')
    expect(req.basedOn.plan).toBe(p.state.versions.plan)
    expect(req.target).toBeUndefined()
    expect(kitSignals().map((g) => g.check)).toContain('sceneBind')
    expect(kitSignals().every((g) => g.ver === p.state.versions.composition)).toBe(true)
  }, 30000)

  it('falls back to the verb path after kit first, two repairs and one escalation fail under prefer', async () => {
    const { p, instr } = kitRun({ scenario: 'kitfail' }, 'prefer')
    await p.start(problem)
    expect([p.state.phase, p.state.record, p.state.grade]).toEqual(['done', 'verbs', 'FULL'])
    expect(instr()).toEqual(['kit:first', 'kit:repair', 'kit:repair', 'kit:escalate', 'verbs:first'])
    expect(p.state.composition).toBeNull()
    expect(p.state.versions.composition).toBeUndefined()
  }, 30000)

  it('tries the kit under fallback only when the verb path would show code only', async () => {
    const ok = kitRun({ scenario: 'ok' }, 'fallback')
    await ok.p.start(problem)
    expect(ok.instr()).toEqual(['verbs:first'])
    expect(ok.p.state.record).toBe('verbs')

    const none = kitRun({ scenario: 'none' }, 'fallback')
    await none.p.start(problem)
    expect([none.p.state.phase, none.p.state.record, none.p.state.grade]).toEqual(['done', 'kit', 'FULL'])
    expect(none.instr().slice(-1)).toEqual(['kit:first'])
    expect(none.instr().filter((x) => x.startsWith('kit:'))).toEqual(['kit:first'])
  }, 30000)

  it('keeps code only when the kit also fails under fallback, with two kit repairs and no escalation', async () => {
    const http = createFakeAiHttp({ delayMs: 0, scenario: 'none' })
    const bodies = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        if (/\/stages\/instrument$/.test(url)) bodies.push(body)
        // 키트 계측은 언제나 기록하지 않은 이름을 그리게 바꾼다
        return http.post(url, body)
      },
    }
    const api = createAiApi({ http: wrapped })
    const base = api.getJob.bind(api)
    api.getJob = async (id) => {
      const j = await base(id)
      if (j.artifact && j.artifact.stage === 'composition') j.artifact = { ...j.artifact, data: { ...j.artifact.data, scene: ["kit.array('nope')"] } }
      return j
    }
    const p = useAiPipeline({ api, runner: { run: fakeRun, dispose() {} }, pollMs: 0, scene: 'fallback' })
    await p.start(problem)
    expect([p.state.phase, p.state.record, p.state.grade]).toEqual(['done', 'verbs', 'NONE'])
    expect(bodies.filter((b) => b.format === 'kit').map((b) => b.mode)).toEqual(['first', 'repair', 'repair'])
    expect(p.state.gates.C.failed).not.toMatch(/^scene/)
  }, 30000)

  it('enters the kit path for a NONE plan with a VOCAB reason unless the setting is off', async () => {
    const on = kitRun({ scenario: 'vocab' }, 'fallback')
    await on.p.start(problem)
    expect([on.p.state.phase, on.p.state.record, on.p.state.grade]).toEqual(['done', 'kit', 'FULL'])
    expect(on.instr()).toEqual(['kit:first'])

    const off = kitRun({ scenario: 'vocab' }, 'off')
    await off.p.start(problem)
    expect([off.p.state.phase, off.p.state.record, off.p.state.grade]).toEqual(['done', 'verbs', 'NONE'])
    expect(off.instr()).toEqual([])
  }, 30000)

  it('carries the debug rationale and gaps into the composition state and fills missing ones with empty arrays', async () => {
    const rationale = [{ line: 0, text: 'dp 배열의 갱신을 보여 줍니다.' }]
    const gaps = [{ state: '구간 시작 위치', why: '구간을 가리킬 표시가 없습니다.', closest: 'array' }]
    const run = async (extra) => {
      const http = createFakeAiHttp({ delayMs: 0, scenario: 'ok' })
      const api = createAiApi({ http })
      const base = api.getJob.bind(api)
      api.getJob = async (id) => {
        const j = await base(id)
        if (j.artifact && j.artifact.stage === 'composition') j.artifact = { ...j.artifact, data: { ...j.artifact.data, ...extra } }
        return j
      }
      const p = useAiPipeline({ api, runner: { run: fakeRun, dispose() {} }, pollMs: 0, scene: 'prefer' })
      await p.start(problem)
      return p.state
    }
    const on = await run({ rationale, gaps })
    expect([on.record, on.grade]).toEqual(['kit', 'FULL'])
    expect(on.composition.rationale).toEqual(rationale)
    expect(on.composition.gaps).toEqual(gaps)
    const off = await run({})
    expect([off.composition.rationale, off.composition.gaps]).toEqual([[], []])
  }, 30000)

  it('grades PARTIAL with a VOCAB reason when the composition leaves a declared state out, ignoring entries that name no declared variable', async () => {
    const { p } = kitRun({ scenario: 'ok' }, 'prefer')
    const orig = DEMO.composition.notShown
    DEMO.composition.notShown = ['입력 파싱 과정', '최댓값 best']
    try {
      await p.start(problem)
    } finally {
      DEMO.composition.notShown = orig
    }
    expect([p.state.record, p.state.grade]).toEqual(['kit', 'PARTIAL'])
    expect(p.state.reasons).toEqual([{ code: 'VOCAB', detail: '최댓값 best' }])
    expect(p.state.notShown).toEqual(['최댓값 best'])
    expect(p.state.notShownIgnored).toEqual(['입력 파싱 과정'])
    expect(p.state.composition.notShown).toEqual(['입력 파싱 과정', '최댓값 best'])
  }, 30000)

  it('grades FULL when every notShown entry names no declared variable', async () => {
    const { p } = kitRun({ scenario: 'ok' }, 'prefer')
    const orig = DEMO.composition.notShown
    DEMO.composition.notShown = ['구간 시작 위치']
    try {
      await p.start(problem)
    } finally {
      DEMO.composition.notShown = orig
    }
    expect([p.state.record, p.state.grade, p.state.reasons]).toEqual(['kit', 'FULL', []])
    expect([p.state.notShown, p.state.notShownIgnored]).toEqual([[], ['구간 시작 위치']])
  }, 30000)

  it('asks the kit for the visualization solution with its plan version as the target', async () => {
    const { p, bodies } = kitRun({ scenario: 'viz' }, 'prefer')
    await p.start(problem)
    expect([p.state.phase, p.state.record]).toEqual(['done', 'kit'])
    expect(p.state.vizSolution.code).toBe(DEMO.vizSolution.code)
    const kit = bodies.filter((b) => b.format === 'kit')
    expect(kit.map((b) => b.target)).toEqual(['viz-solution'])
    expect(kit[0].basedOn['viz-solution']).toBe(p.state.versions['viz-solution'])
    expect(kit[0].basedOn.plan).toBe(p.state.versions.plan)
  }, 30000)

  it('never sends format kit when the setting is off', async () => {
    const { p, bodies } = kitRun({ scenario: 'none' }, 'off')
    await p.start(problem)
    expect(bodies.some((b) => b.format)).toBe(false)
    expect(p.state.record).toBe('verbs')
  }, 30000)

  it('runs a custom input through the kit instrumented code', async () => {
    const { p } = kitRun({ scenario: 'ok' }, 'prefer')
    await p.start(problem)
    const r = await p.runCustom('4\n1 -2 3 4\n')
    expect(r.stdout).toBe('7\n')
    expect(r.traceWhy).toBeNull()
    expect(r.envelope.meta.names.map((n) => n.name).sort()).toEqual(['best', 'dp', 'i'])
  }, 30000)

  it('maps a failing scene line to its legacy view type for the signal', () => {
    const comp = { scene: ["kit.grid('g')", "kit.array('a')"] }
    expect(kitViewType({ failed: 'sceneBind', repair: { detail: { violations: [{ code: 'BIND_KIND', line: 1 }] } } }, comp)).toBe('array1d')
    expect(kitViewType({ failed: 'sceneForm', repair: { detail: [{ code: 'SCENE_REF', line: 0 }] } }, comp)).toBe('array2d')
    expect(kitViewType({ failed: 'sceneRole', repair: { detail: { violations: [{ code: 'ROLE_MISSING', types: ['graph'] }] } } }, comp)).toBe('graph')
    expect(kitViewType({ failed: 'recordSchema', repair: { detail: { violations: [{ code: 'REC_VALUE', line: 1 }] } } }, comp)).toBeNull()
  })
})

describe('useAiPipeline mistake', () => {
  function mistakeRun(scenario, mistake) {
    const http = createFakeAiHttp({ scenario, delayMs: 0 })
    const stages = []
    const wrapped = {
      get: http.get,
      async post(url, body) {
        const m = /\/stages\/(\w+)$/.exec(url)
        if (m) stages.push({ stage: m[1], ...body })
        return http.post(url, body)
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0, mistake })
    return { p, stages }
  }
  const settled = async (p) => {
    for (let i = 0; i < 2000 && ['idle', 'loading'].includes(p.state.mistake.state); i++) await new Promise((r) => setTimeout(r, 10))
  }

  it('resolves the mistake setting from the option, the dev query and the env value', () => {
    expect(resolveMistake({ explicit: 'on', search: '?mistake=off', envValue: 'off', dev: true })).toBe('on')
    expect(resolveMistake({ search: '?mistake=on', envValue: 'off', dev: true })).toBe('on')
    expect(resolveMistake({ search: '?mistake=on', dev: false })).toBe('off')
    expect(resolveMistake({ envValue: 'bogus' })).toBe('off')
  })

  it('asks for one variant after the replay is ready and finds a counterexample without changing the result', async () => {
    const { p, stages } = mistakeRun('ok', 'on')
    await p.start(problem)
    expect([p.state.phase, p.state.grade]).toEqual(['done', 'FULL'])
    await settled(p)
    expect(p.state.mistake.state).toBe('ok')
    expect(stages.filter((s) => s.stage === 'mistake')).toEqual([expect.objectContaining({ mode: 'first', target: 'solution' })])
    const c = p.state.mistake.gate.counterexample
    expect(c.expected).not.toBe(c.actual)
    expect([p.state.phase, p.state.grade, p.state.end]).toEqual(['done', 'FULL', null])
  }, 60000)

  it('keeps the variant out of sight when no input tells it apart, and asks nothing when the setting is off', async () => {
    const none = mistakeRun('nomistake', 'on')
    await none.p.start(problem)
    await settled(none.p)
    expect(none.p.state.mistake).toMatchObject({ state: 'none', gate: { ok: false, reason: 'NO_COUNTEREXAMPLE' } })
    const off = mistakeRun('ok', 'off')
    await off.p.start(problem)
    expect(off.stages.some((s) => s.stage === 'mistake')).toBe(false)
    expect(off.p.state.mistake.state).toBe('idle')
  }, 60000)
})
