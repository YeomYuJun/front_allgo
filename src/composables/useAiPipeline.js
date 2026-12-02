import { reactive, toRaw, markRaw } from 'vue'
import { aiApi, pollJob, gateSignals, isLegacyReject, AiApiError } from '../services/aiApi.js'
import { createSandboxRunner, consumeAbnormalExit } from '../lib/sandbox/host.js'
import { runFormatGate, runConstraintCheck } from '../lib/gates/formatGate.js'
import { runSolutionGate, parseJs, compareOutput, judgeOutputs, maxRunTimeout, EXAMPLE_TIMEOUT_MS } from '../lib/gates/solutionGate.js'
import { runTraceGate, tracerPrelude, observeSamples, repairDetail, failureCodeOf, categoriesOf } from '../lib/gates/traceGate.js'
import { validateTrace } from '../lib/tracer/schema.js'
import { runTranslationGate } from '../lib/gates/translationGate.js'

// AI Problem Lab 단계 상태기(docs/10 2절). 서버에는 단계 요청과 작업 조회만 하고,
// 게이트 A~D 는 브라우저 sandbox 에서 돌린다. 화면은 state 만 읽는다.

export const MAX_REPAIRS = 2
// 실패 정보 detail 의 길이. 새 계약을 모르는 서버는 2,000자까지 받는다
export const DETAIL_MAX = 6000
const LEGACY_DETAIL_MAX = 2000
const STRESS_FRESH = 200
const STRESS_CACHED = 50
// 서버가 RUN_ACTIVE 로 거절하면(직전 실행의 작업이 아직 도는 중) 다시 요청하는 횟수
const ACTIVE_RETRIES = 12
// 입력 화면으로 나간 뒤에도 다시 열 수 있게 들고 있는 완료 결과 수(이 탭의 메모리에만 둔다)
export const KEEP_RESULTS = 3
// 직접 입력 실행이 받는 입력 길이
export const CUSTOM_INPUT_MAX = 100000

class Cancelled extends Error {}

class StageFailed extends Error {
  constructor(code, reason, retryAfterSec) {
    super(reason || code)
    this.code = code
    this.retryAfterSec = retryAfterSec == null ? null : retryAfterSec
  }
}

class Ended extends Error {
  constructor(end) {
    super(end.title)
    this.end = end
  }
}

// 페이지뷰 비컨과 같은 agm_cid 를 쓴다(없으면 만든다)
function clientId() {
  try {
    let id = localStorage.getItem('agm_cid')
    if (!id && typeof crypto !== 'undefined' && crypto.randomUUID) {
      id = crypto.randomUUID()
      localStorage.setItem('agm_cid', id)
    }
    return /^[0-9a-f-]{36}$/i.test(id || '') ? id : null
  } catch {
    return null
  }
}

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

/* 규칙 선판정(docs/10 6.3절 1): 반복문과 자기 호출이 모두 없으면 NO_STATE 후보 */
export function preVerdict(code) {
  let loops = false, recursion = false
  try {
    const prog = parseJs(code)
    const visit = (node, fnName) => {
      if (!node || typeof node.type !== 'string') return
      if (LOOPS.has(node.type)) loops = true
      let name = fnName
      if (node.type === 'FunctionDeclaration' && node.id) name = node.id.name
      if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === fnName) recursion = true
      for (const k of Object.keys(node)) {
        if (k === 'loc') continue
        const v = node[k]
        if (Array.isArray(v)) v.forEach((c) => visit(c, name))
        else if (v && typeof v.type === 'string') visit(v, name)
      }
    }
    visit(prog, null)
  } catch {
    return { noState: false, scale: false }
  }
  return { noState: !loops && !recursion, scale: false }
}

function clip(s, n = 2000) {
  if (s == null) return undefined
  const t = String(s)
  return t.length > n ? t.slice(0, n) : t
}

function failureOf(kind, f = {}, detailMax = LEGACY_DETAIL_MAX) {
  const out = { kind: String(kind).slice(0, 60) }
  for (const k of ['input', 'expected', 'actual', 'detail']) if (f[k] != null && f[k] !== '') out[k] = clip(f[k], k === 'detail' ? detailMax : LEGACY_DETAIL_MAX)
  return out
}

// acorn 과 같은 줄 나눔(CRLF, LF, CR, U+2028, U+2029)
const LINE_BREAK = new RegExp(`${String.fromCharCode(13, 10)}|[${String.fromCharCode(10, 13, 0x2028, 0x2029)}]`)

/* 게이트 B 의 형식 검사(syntax, instrumentable) 실패의 위반 목록({ rule?, line, message, text })을 max 자 안의 JSON 으로.
   text 는 풀이 코드의 그 줄(200자까지). 위반 목록이 없는 실패는 검사 이름만 */
function shapeDetail(g, code, max) {
  const c = (g.checks || []).find((x) => x.check === g.failed && !x.ok)
  const d = !c || !c.detail ? null : g.failed === 'syntax' ? [c.detail.solution].filter(Boolean) : c.detail
  if (!Array.isArray(d) || !d.length) return g.failed
  const lines = String(code || '').split(LINE_BREAK)
  const items = d.map((v) => (Number.isInteger(v.line) && lines[v.line - 1] != null ? { ...v, text: clip(lines[v.line - 1], 200) } : v))
  return repairDetail({ detail: items }, max)
}

/* 게이트 C 실패를 수정 요청의 failure 로. detail 은 위반을 통째로 넣어 max 자 안에 맞춘다 */
function traceFailure(g, max) {
  return failureOf(g.failed, { detail: repairDetail(g.repair, max) }, max)
}

// 서버 거절 코드별 종료 문구(allgomath-ai README 의 API 절)
const API_ERRORS = {
  DISABLED: ['지금은 이 기능을 쓸 수 없습니다', '서비스가 꺼져 있습니다.'],
  PAUSED: ['잠시 이 기능을 멈췄습니다', '오늘 쓸 수 있는 전체 예산을 다 썼거나 운영자가 멈췄습니다.'],
  ORIGIN: ['요청 출처를 확인하지 못했습니다', '허용된 주소에서 다시 열어 주세요.'],
  INVALID_REQUEST: ['요청 형식이 맞지 않습니다', '입력 길이와 예제 수를 확인해 주세요.'],
  TOO_LARGE: ['요청이 너무 큽니다', '문제와 예제의 길이를 줄여 주세요.'],
  RATE_LIMITED: ['요청이 너무 잦습니다', '잠시 뒤 다시 시도해 주세요.'],
  NEW_PROBLEM_LIMIT: ['오늘 새 문제 한도를 다 썼습니다', '한국 시간 자정에 초기화됩니다. 이미 만든 문제는 다시 볼 수 있습니다.'],
  RUN_ACTIVE: ['다른 실행이 진행 중입니다', '진행 중인 실행이 끝난 뒤 시작해 주세요.'],
  QUEUE_FULL: ['요청이 몰려 대기열이 찼습니다', '잠시 뒤 다시 시도해 주세요.'],
  IP_BUDGET: ['오늘 쓸 수 있는 금액을 넘었습니다', '한국 시간 자정에 초기화됩니다.'],
  RUN_BUDGET: ['이 실행의 비용 상한에 도달했습니다', '같은 문제를 다시 시작하면 저장된 단계부터 이어집니다.'],
  REPAIR_LIMIT: ['오늘 이 문제의 수정 한도가 소진됐습니다', '한국 시간 자정에 초기화됩니다.'],
  STAGE_LIMIT: ['이 단계의 요청 한도에 도달했습니다', '같은 문제를 다시 시작해 주세요.'],
  DOWNGRADE_LIMIT: ['기록 범위를 더 줄일 수 없습니다', '같은 문제를 다시 시작해 주세요.'],
  REFUSED_RECENTLY: ['이 문제는 최근 처리를 거절했습니다', '잠시 뒤 다시 시도해 주세요.'],
  NOT_A_PROBLEM: ['알고리즘 문제로 읽히지 않습니다', '입력한 글에서 입력과 출력이 정해진 문제를 찾지 못했습니다.'],
  HASH_MISMATCH: ['문제 내용이 접수한 것과 다릅니다', '처음부터 다시 시작해 주세요.'],
  RUN_NOT_FOUND: ['실행 기록이 만료됐습니다', '처음부터 다시 시작해 주세요.'],
  JOB_NOT_FOUND: ['작업 기록이 만료됐습니다', '처음부터 다시 시작해 주세요.'],
  JOB_TIMEOUT: ['작업이 제한 시간 안에 끝나지 않았습니다', '같은 문제를 다시 시작하면 저장된 단계부터 이어집니다.'],
  FAILURE_REQUIRED: ['요청에 실패 정보가 빠졌습니다', '같은 문제를 다시 시작해 주세요.'],
  STAGE_PREREQUISITE: ['앞 단계 결과가 서버에 없습니다', '처음부터 다시 시작해 주세요.'],
  MODE_UNSUPPORTED: ['요청 형식이 맞지 않습니다', '같은 문제를 다시 시작해 주세요.'],
  LANGUAGE_UNSUPPORTED: ['지원하지 않는 언어입니다', '자바스크립트 풀이로 다시 시작해 주세요.'],
  STATEMENT_REQUIRED: ['요청에 문제 내용이 빠졌습니다', '같은 문제를 다시 시작해 주세요.'],
  CORRECTION_REQUIRED: ['바로잡을 내용이 비어 있습니다', '이해한 내용에서 틀린 점을 적어 주세요.'],
}

// 작업 실패 코드별 종료 문구(GET /api/ai/jobs/{id} 의 error.code)
const JOB_ERRORS = {
  REFUSAL: ['이 문제는 처리하지 않았습니다', '모델이 응답을 거절했습니다.'],
  TRUNCATED: ['응답이 너무 길어 끝까지 받지 못했습니다', '같은 문제를 다시 시작하면 저장된 단계부터 이어집니다.'],
  INVALID_OUTPUT: ['모델 응답의 형식이 맞지 않았습니다', '같은 문제를 다시 시작해 주세요.'],
  JOB_LOST: ['서버가 다시 시작되어 작업이 사라졌습니다', '같은 문제를 다시 시작하면 저장된 단계부터 이어집니다.'],
  UPSTREAM_ERROR: ['AI 서비스에서 오류가 났습니다', '잠시 뒤 다시 시도해 주세요. 같은 문제를 다시 시작하면 저장된 단계부터 이어집니다.'],
  TOO_LARGE: ['모델 응답이 저장 한도보다 큽니다', '같은 문제를 다시 시작해 주세요.'],
}

function initial() {
  return {
    phase: 'input', // input | running | done | ended
    stage: null, // intake | analyze | solve | visualize
    activity: '',
    progress: null,
    startedAt: 0,
    finishedAt: 0,
    notice: null,
    problem: null,
    hash: null,
    runId: null,
    cache: null,
    versions: {},
    ir: null,
    solution: null,
    brute: null,
    plan: null,
    grade: null,
    reasons: [],
    notShown: [],
    gates: { A: null, B: null, C: null },
    repairs: { analyze: 0, solve: 0, instrument: 0 },
    // downgraded: 계측 실패 뒤 계획을 다시 받았다(revise, 옛 서버면 downgrade). escalated: 상위 모델에 계측을 맡겼다
    downgraded: false,
    escalated: false,
    // 서버가 새 계약(mode escalate·revise, 관측값, 긴 detail)을 거절해 옛 순서로 진행했다
    legacyServer: false,
    envelopes: [],
    notes: [],
    unverifiedViews: [],
    warnings: [],
    end: null,
    python: { state: 'idle', code: null, lineMap: [], notes: [], counts: null, mismatch: null, suspect: false, warnings: [], error: null },
  }
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms))

// 대기열 초과·속도 제한 자동 재시도(whenServed)
const BUSY_CODES = new Set(['QUEUE_FULL', 'RATE_LIMITED'])
const BUSY_FIRST_MS = 2000
const BUSY_MAX_STEP_MS = 10000
export const BUSY_TOTAL_MS = 120000

// activeWaitMs: RUN_ACTIVE 뒤 다시 요청하기까지의 대기. null 이면 서버의 Retry-After 를 쓴다.
// busyWaitMs: 대기열 초과·속도 제한 뒤 실제로 기다리는 시간(시험용). null 이면 계산한 대기를 쓴다. 합계 한도는 계산한 대기로 센다
export function useAiPipeline({ api = aiApi(), runner = null, pollMs = 1500, activeWaitMs = null, busyWaitMs = null } = {}) {
  const state = reactive(initial())
  // 오늘 남은 새 지문 횟수. remaining 이 null 이면 모른다(조회 실패, 서비스 꺼짐)
  const quota = reactive({ remaining: null, limit: null, resetInSec: null })
  let quotaSeq = 0
  let gen = 0
  let sandbox = runner
  let cached = {}
  let replayReported = false
  // 서버가 새 계약을 거절한 적이 있으면 이 페이지에서는 옛 본문과 옛 순서를 쓴다
  let legacy = false
  // 완료한 실행의 상태 사본. 최신이 앞이다
  const kept = reactive([])
  let keptSeq = 0

  state.notice = consumeAbnormalExit()

  const run = (lang, req) => {
    if (!sandbox) sandbox = createSandboxRunner()
    return sandbox.run(lang, req)
  }

  function check(my) { if (my !== gen) throw new Cancelled() }

  // 게이트에 넘기는 실행 함수. 취소된 실행은 다음 sandbox 실행을 큐에 넣지 않고 끝난다.
  const runFor = (my) => (lang, req) => { check(my); return run(lang, req) }

  // 서버가 직전 실행의 작업 때문에 거절하면 기다렸다 다시 요청한다
  async function whenFree(my, fn) {
    for (let i = 0; ; i++) {
      try {
        return await fn()
      } catch (e) {
        if (!(e instanceof AiApiError && e.code === 'RUN_ACTIVE') || i >= ACTIVE_RETRIES) throw e
        check(my)
        setActivity('앞선 실행이 서버에서 끝나기를 기다리고 있습니다')
        await sleepMs(activeWaitMs != null ? activeWaitMs : Math.min(10, e.retryAfterSec || 5) * 1000)
        check(my)
      }
    }
  }

  function setActivity(text, progress = null) {
    state.activity = text
    state.progress = progress
  }

  function report(gate, checks, extra) {
    if (!state.hash) return
    const gates = gateSignals(gate, checks, extra)
    if (gates.length) api.sendSignals(state.hash, { gates }).catch(() => {})
  }

  function basedOn() {
    const out = {}
    for (const k of ['ir', 'solution', 'brute', 'plan', 'insertions', 'translation-python']) {
      if (Number.isInteger(state.versions[k])) out[k] = state.versions[k]
    }
    return Object.keys(out).length ? out : undefined
  }

  // 작업 하나가 끝날 때까지 기다린다. 산출물로 저장된 작업은 그 버전을 기록한다
  async function waitJob(my, jobId) {
    const job = await pollJob(api, jobId, { intervalMs: pollMs, isCancelled: () => my !== gen })
    check(my)
    if (job.status === 'failed') {
      const e = job.error || {}
      throw new StageFailed(e.code || 'FAILED', e.reason || null, e.retryAfterSec)
    }
    if (job.artifact && job.artifact.stage) state.versions[job.artifact.stage] = job.artifact.ver
    return job
  }

  // 작업의 결과: 산출물 봉투가 있으면 그 data, 없으면 작업의 data(재질의 요약, 중재 결과)
  function output(job) { return job && job.artifact ? job.artifact.data : job ? job.data : null }

  async function wait(my, jobId) { return output(await waitJob(my, jobId)) }

  // 단계 요청 후 그 단계의 작업 전부를 기다린다. 반환: { [task]: job }
  // 지문이 필요한 단계(analyze, solve)는 지문과 예제를 다시 보낸다
  // 서버가 대기열 초과나 속도 제한으로 거절하면(요청의 429, 또는 작업 실패 코드 RATE_LIMITED) 같은 요청을 다시 한다.
  // 대기는 Retry-After, 없으면 2초부터 두 배(최대 10초). 한 단계에서 대기 합계 BUSY_TOTAL_MS 까지. 진행 문구는 바꾸지 않는다
  async function whenServed(my, fn) {
    let waited = 0
    let step = BUSY_FIRST_MS
    for (;;) {
      try {
        return await fn()
      } catch (e) {
        const busy = (e instanceof AiApiError && e.status === 429 && BUSY_CODES.has(e.code)) || (e instanceof StageFailed && e.code === 'RATE_LIMITED')
        if (!busy) throw e
        const ms = e.retryAfterSec ? e.retryAfterSec * 1000 : step
        if (waited + ms > BUSY_TOTAL_MS) throw e
        check(my)
        await sleepMs(busyWaitMs != null ? busyWaitMs : ms)
        check(my)
        waited += ms
        step = Math.min(BUSY_MAX_STEP_MS, step * 2)
      }
    }
  }

  async function stageJobs(my, name, body = {}) {
    const withText = name === 'analyze' || name === 'solve'
    return whenServed(my, async () => {
      const b = { runId: state.runId, ...body }
      if (withText) { b.statement = state.problem.statement; b.samples = state.problem.samples; b.cid = clientId() }
      const on = basedOn()
      if (on) b.basedOn = on
      const r = await whenFree(my, () => api.requestStage(state.hash, name, b))
      check(my)
      if (r.runId) state.runId = r.runId
      const jobs = await Promise.all(r.jobs.map((j) => waitJob(my, j.jobId)))
      const byTask = {}
      r.jobs.forEach((j, i) => { byTask[j.task] = jobs[i] })
      return byTask
    })
  }

  // 작업이 하나인 단계의 결과
  async function stage(my, name, body = {}) {
    const byTask = await stageJobs(my, name, body)
    return output(Object.values(byTask)[0])
  }

  // 새 계약 본문으로 요청하고, 서버가 새 계약을 몰라 거절하면 legacyBody 로 다시 요청한다.
  // legacyBody 가 null 이면 다시 요청하지 않고 null 을 돌려준다(호출한 쪽이 옛 순서로 넘어간다)
  async function stageCompat(my, name, body, legacyBody) {
    if (legacy) return legacyBody ? stage(my, name, legacyBody) : null
    try {
      return await stage(my, name, body)
    } catch (e) {
      if (!isLegacyReject(e)) throw e
      check(my)
      legacy = true
      state.legacyServer = true
      return legacyBody ? stage(my, name, legacyBody) : null
    }
  }

  function latest(key) {
    const list = cached[key]
    return Array.isArray(list) ? list.filter((x) => x && x.data != null) : []
  }

  function endWith(kind, title, message, extra = {}) {
    throw new Ended({ kind, title, message, ...extra })
  }

  // ---------- 단계 1: 문제 분석과 게이트 A ----------

  // 게이트 A: 형식 검사가 통과하면 IR 의 constraintCheck 를 예제로 실행한다(없으면 통과)
  async function gateA(my, ir, examples) {
    const g = runFormatGate(ir, examples)
    if (!g.ok) return g
    const c = await runConstraintCheck(ir, examples, runFor(my))
    check(my)
    return { ...g, ok: c.ok, failed: c.failed, repair: c.repair, checks: [...g.checks, ...c.checks] }
  }

  // 접수가 만든 분석 작업의 결과. 상류 속도 제한으로 실패하면 분석 단계를 다시 요청한다(stage 가 재시도한다)
  async function firstAnalysis(my, jobId) {
    try {
      return await wait(my, jobId)
    } catch (e) {
      if (!(e instanceof StageFailed && e.code === 'RATE_LIMITED')) throw e
      return stage(my, 'analyze', { mode: 'first' })
    }
  }

  async function analyze(my, firstJobId, correction) {
    state.stage = 'analyze'
    const examples = state.problem.samples
    let ir = null
    let gate = null
    if (!correction) {
      for (const cand of latest('ir')) {
        const g = await gateA(my, cand.data, examples)
        if (g.ok) { ir = cand.data; gate = g; state.versions.ir = cand.ver; break }
      }
    }
    if (!ir) {
      setActivity('문제를 분석하고 있습니다')
      ir = correction
        ? await stage(my, 'analyze', { mode: 'correction', correction })
        : firstJobId ? await firstAnalysis(my, firstJobId) : await stage(my, 'analyze', { mode: 'first' })
      gate = ir && ir.screen && (!ir.screen.isProblem || ir.screen.interactive) ? null : await gateA(my, ir, examples)
      if (gate && !gate.ok && state.repairs.analyze < 1) {
        state.repairs.analyze++
        report('A', gate.checks)
        setActivity('입력 형식을 다시 분석하고 있습니다')
        ir = await stage(my, 'analyze', { mode: 'repair', failure: failureOf(gate.failed, { detail: JSON.stringify(gate.repair) }) })
        gate = await gateA(my, ir, examples)
      }
    }
    if (ir && ir.screen && !ir.screen.isProblem) endWith('not-problem', '알고리즘 문제로 읽히지 않습니다', ir.screen.reason || '입력한 글에서 입력과 출력이 정해진 문제를 찾지 못했습니다.')
    if (ir && ir.screen && ir.screen.interactive) endWith('interactive', '인터랙티브 문제는 지원하지 않습니다', '채점기와 주고받는 실행은 브라우저에서 재현하지 않습니다.')
    state.gates.A = gate
    report('A', gate.checks)
    if (!gate.ok && gate.failed === 'constraintCheck') endWith('format', '입력 조건을 구조화하지 못했습니다', '문제 분석 결과의 입력 조건 검사가 예제 입력을 통과시키지 못했습니다. 예제가 원문과 같은지 확인해 주세요.', { gate: 'A' })
    if (!gate.ok) endWith('format', '입력 형식을 구조화하지 못했습니다', '예제 입력을 문제 분석 결과의 입력 형식으로 읽지 못했습니다. 예제가 원문과 같은지 확인해 주세요.', { gate: 'A' })
    if (ir.screen && ir.screen.missingContent) state.warnings.push({ kind: 'missing-content' })
    if (examples.length === 1) state.warnings.push({ kind: 'single-example' })
    state.ir = ir
  }

  // ---------- 단계 2: 풀이 작성과 게이트 B ----------
  async function gateB(my, solution, brute, stressCount) {
    const g = await runSolutionGate({
      ir: state.ir, solution, brute, examples: state.problem.samples, run: runFor(my), stressCount,
      seed: `${state.hash}:B`,
      onProgress: (p) => {
        if (my !== gen) return
        if (p.phase === 'stress') setActivity('무작위 입력으로 완전탐색과 대조하고 있습니다', { done: p.done, total: p.total })
        else if (p.phase === 'examples') setActivity('예제를 실행하고 있습니다', { done: p.done, total: p.total })
        else if (p.phase === 'max') setActivity('최대 크기 입력으로 실행하고 있습니다')
      },
    })
    check(my)
    report('B', g.checks)
    return g
  }

  function takeSolve(data, prev) {
    if (!data) return prev
    const solution = data.solution && data.solution.code ? data.solution : data.code ? data : prev.solution
    const brute = data.brute && data.brute.code ? data.brute : prev.brute
    return { solution, brute }
  }

  // 완전탐색만 고치는 요청. 서버가 이 mode 를 모르면(400) null. 다른 새 계약과 따로 들어갈 수 있어 옛 서버 표시(legacy)는 바꾸지 않는다
  async function bruteRepair(my, failure) {
    try {
      return await stage(my, 'solve', { mode: 'bruteRepair', failure })
    } catch (e) {
      if (isLegacyReject(e)) return null
      throw e
    }
  }

  async function solve(my) {
    state.stage = 'solve'
    let pair = null
    let g = null
    // 중재가 풀이 편일 때의 완전탐색 수정(bruteRepair)은 실행당 1회
    let bruteFixed = false
    const sols = latest('solution'), brs = latest('brute')
    if (sols.length && brs.length) {
      for (const s of sols) {
        setActivity('저장된 풀이를 다시 검사하고 있습니다')
        const cand = { solution: s.data, brute: brs[0].data }
        const r = await gateB(my, cand.solution, cand.brute, STRESS_CACHED)
        if (r.ok) { pair = cand; g = r; state.versions.solution = s.ver; state.versions.brute = brs[0].ver; break }
        pair = cand; g = r
      }
    }
    if (!pair) {
      setActivity('풀이와 확인용 완전탐색 코드를 작성하고 있습니다')
      const t = await stageJobs(my, 'solve', { mode: 'first' })
      pair = { solution: output(t.solution), brute: output(t.brute) }
      g = await gateB(my, pair.solution, pair.brute, STRESS_FRESH)
    }
    while (!g.ok) {
      const cex = g.counterexample || {}
      const gNow = g, pairNow = pair
      const endUnverified = (message) => {
        state.gates.B = gNow
        endWith('unverified', '풀이를 검증하지 못했습니다', message, { gate: 'B', counterexample: cex, code: pairNow.solution && pairNow.solution.code })
      }
      if (state.repairs.solve >= MAX_REPAIRS) endUnverified(unverifiedText(g))
      // 풀이를 고쳐서는 풀리지 않는 실패는 수정 호출을 쓰지 않고 끝낸다
      if (g.failed === 'syntax' && g.who === 'brute') endUnverified('확인용 완전탐색 코드나 검사기에 구문 오류가 있어 풀이와 대조하지 못했습니다. 같은 문제를 다시 시작해 주세요.')
      if (g.failed === 'stress' && !g.counterexample) {
        endUnverified(g.who === 'generator'
          ? '문제 분석 결과로 무작위 입력을 만들지 못해 완전탐색과 대조하지 못했습니다. 풀이는 예제만 통과한 상태입니다.'
          : '확인용 완전탐색 코드가 줄인 입력에서도 시간 안에 끝나지 않아 대조한 입력 수가 모자랍니다. 풀이는 예제만 통과한 상태입니다.')
      }
      state.repairs.solve++
      if (g.failed === 'bruteExamples') {
        setActivity('예제와 다른 답을 낸 완전탐색 코드를 다시 확인하고 있습니다')
        // 재질의의 expected 는 완전탐색 출력, actual 은 풀이 출력이다
        const rq = await stageJobs(my, 'solve', { mode: 'requery', failure: failureOf('bruteExamples', { input: cex.input, expected: cex.brute, actual: cex.solution }) })
        let changed = false
        if (rq.requerySolution && rq.requerySolution.artifact) { pair = { ...pair, solution: rq.requerySolution.artifact.data }; changed = true }
        if (rq.requeryBrute && rq.requeryBrute.artifact) { pair = { ...pair, brute: rq.requeryBrute.artifact.data }; changed = true }
        if (!changed) endUnverified('확인용 완전탐색 코드가 예제와 다른 답을 냈고, 다시 확인을 요청해도 고쳐지지 않았습니다. 풀이는 예제를 통과했지만 무작위 입력 대조를 하지 못했습니다.')
      } else if (g.failed === 'stress' && pair.brute) {
        setActivity('두 코드에 다른 답이 나온 입력을 다시 확인하고 있습니다')
        // 재질의: 고친 쪽은 새 산출물 봉투(전체 코드)를, 유지한 쪽은 요약만 돌려준다
        const rq = await stageJobs(my, 'solve', { mode: 'requery', failure: failureOf('stress', { input: cex.input, expected: cex.brute, actual: cex.solution }) })
        let changed = false
        if (rq.requerySolution && rq.requerySolution.artifact) { pair = { ...pair, solution: rq.requerySolution.artifact.data }; changed = true }
        if (rq.requeryBrute && rq.requeryBrute.artifact) { pair = { ...pair, brute: rq.requeryBrute.artifact.data }; changed = true }
        if (!changed) {
          setActivity('어느 쪽 답이 맞는지 따로 계산하고 있습니다')
          let arb
          try {
            arb = await stage(my, 'solve', { mode: 'arbitrate', failure: failureOf('stress', { input: cex.input }) })
          } catch (e) {
            if (!(e instanceof AiApiError && e.code === 'NO_ARBITER')) throw e
            state.gates.B = g
            endWith('unverified', '풀이를 검증하지 못했습니다', '풀이와 완전탐색이 다른 답을 냈고, 둘 다 자기 답을 유지했습니다. 어느 쪽이 맞는지 따로 계산할 모델이 설정되어 있지 않아 여기서 끝냅니다.', { gate: 'B', counterexample: cex, code: pair.solution && pair.solution.code })
          }
          const expected = arb && arb.expectedOutput != null ? String(arb.expectedOutput) : null
          const judge = state.ir.judge
          const solOk = expected != null && compareOutput(judge, expected, cex.solution)
          const bruteOk = expected != null && compareOutput(judge, expected, cex.brute)
          if (solOk && !bruteOk) {
            // 완전탐색이 틀렸으면 그 입력과 따로 계산한 답을 붙여 완전탐색만 1회 고치고, 고친 완전탐색으로 대조를 이어 간다.
            // 서버가 이 mode 를 모르면(400) 고칠 단계가 없으므로 검증 불가로 끝낸다
            setActivity('따로 계산한 답과 다른 완전탐색 코드를 고치고 있습니다')
            const fixed = bruteFixed ? null : await bruteRepair(my, failureOf('stress', { input: cex.input, expected, actual: cex.brute }))
            if (!fixed || !fixed.code) endUnverified('풀이와 완전탐색이 다른 답을 냈고, 따로 계산한 답은 풀이의 답과 같았습니다. 완전탐색 쪽이 틀린 것으로 보이지만 완전탐색을 고치지 못해 무작위 입력 대조를 끝내지 못했습니다.')
            bruteFixed = true
            pair = { ...pair, brute: fixed }
          } else {
            if (!(bruteOk && !solOk)) endUnverified('풀이와 완전탐색이 다른 답을 냈고, 따로 계산한 답으로도 어느 쪽이 틀렸는지 정하지 못했습니다.')
            setActivity('따로 계산한 답과 다른 풀이를 고치고 있습니다')
            pair = takeSolve(await stage(my, 'solve', { mode: 'repair', failure: failureOf('stress', { input: cex.input, expected, actual: cex.solution }) }), pair)
          }
        }
      } else {
        const kind = cex.status === 'recursion' ? 'recursion' : g.failed
        setActivity('검사에 실패한 입력을 붙여 풀이를 고치고 있습니다')
        const repairBody = (max) => ({
          mode: 'repair',
          failure: failureOf(kind, { input: cex.input, expected: cex.expected, actual: cex.actual, detail: cex.error ? `${cex.error.name || ''}: ${cex.error.message || ''}` : shapeDetail(g, pair.solution && pair.solution.code, max) }, max),
        })
        pair = takeSolve(await stageCompat(my, 'solve', repairBody(DETAIL_MAX), repairBody(LEGACY_DETAIL_MAX)), pair)
      }
      g = await gateB(my, pair.solution, pair.brute, STRESS_FRESH)
    }
    state.solution = pair.solution
    state.brute = pair.brute
    state.gates.B = g
    for (const w of g.warnings) state.warnings.push(w)
  }

  function unverifiedText(g) {
    if (g.failed === 'examples') return '풀이가 예제를 통과하지 못했고, 두 번 고쳐도 맞지 않았습니다. 예제 입출력이 원문과 같은지 확인해 주세요. 검증되지 않은 코드로는 재생 기록을 만들지 않습니다.'
    if (g.failed === 'bruteExamples') return '확인용 완전탐색 코드가 예제와 다른 답을 냈고, 두 번 다시 확인해도 맞지 않았습니다. 풀이는 예제를 통과했지만 무작위 입력 대조를 하지 못했습니다.'
    if (g.failed === 'stress') return '풀이 코드와 확인용 완전탐색 코드가 아래 입력에서 다른 답을 냈고, 두 번 고쳐도 맞지 않았습니다. 검증되지 않은 코드로는 재생 기록을 만들지 않습니다.'
    if (g.failed === 'maxInput') return '최대 크기 입력에서 시간 안에 끝나지 않거나 재귀 한도를 넘었고, 두 번 고쳐도 해결되지 않았습니다.'
    return '풀이 코드가 검사를 통과하지 못했고, 두 번 고쳐도 해결되지 않았습니다.'
  }

  // ---------- 단계 3, 4: 추적 계획, 계측, 게이트 C ----------

  // 캐시의 삽입 목록 중 고른 계획 버전으로 만든 최신 것. planVer 가 없는 옛 봉투는 계획이 최신 버전일 때만 쓴다
  function cachedInsertions(planVer) {
    const newestPlan = latest('plan')[0]
    const pick = latest('insertions').find((c) => (Number.isInteger(c.planVer) ? c.planVer === planVer : !!newestPlan && newestPlan.ver === planVer))
    if (!pick) return null
    state.versions.insertions = pick.ver
    return pick.data
  }

  // 계측 실패 처리 중 서버 수정 한도에 걸리면 null(호출한 쪽이 코드만 표시로 끝낸다)
  const LADDER_LIMITS = new Set(['REPAIR_LIMIT', 'DOWNGRADE_LIMIT', 'STAGE_LIMIT'])
  async function unlessLimited(fn) {
    try {
      return await fn()
    } catch (e) {
      if (e instanceof AiApiError && e.status === 429 && LADDER_LIMITS.has(e.code)) return null
      throw e
    }
  }

  function viewTypeOf(id) {
    const v = state.plan && Array.isArray(state.plan.views) ? state.plan.views.find((x) => x && x.id === id) : null
    return v ? v.type : null
  }

  /*
   * 계측 실패 처리 순서: 삽입 first -> 수정 2회 -> 상위 모델 escalate 1회 ->
   * 뷰 일치·커버리지 실패면 계획 revise 1회 뒤 삽입 first, 수정 2회 -> 그래도 실패면 코드만 표시.
   * 서버가 새 mode 를 모르면 옛 순서(FULL 일 때 downgrade 1회 뒤 삽입 first, 수정 2회)로 간다.
   */
  async function visualize(my) {
    state.stage = 'visualize'
    const cachedPlan = latest('plan')[0]
    let plan = cachedPlan ? cachedPlan.data : null
    if (cachedPlan) state.versions.plan = cachedPlan.ver
    if (!plan) {
      setActivity('풀이를 예제로 실행해 변수의 크기를 재고 있습니다')
      const observed = await observeSamples({ solutionCode: state.solution.code, examples: state.problem.samples, run: runFor(my), seed: `${state.hash}:O` })
      check(my)
      setActivity('무엇을 그릴지 정하고 있습니다')
      const pv = preVerdict(state.solution.code)
      plan = observed.length
        ? await stageCompat(my, 'plan', { mode: 'first', preVerdict: { ...pv, observed } }, { mode: 'first', preVerdict: pv })
        : await stage(my, 'plan', { mode: 'first', preVerdict: pv })
    }
    applyPlan(plan)
    if (plan.grade === 'NONE') return
    let ins = cachedPlan ? cachedInsertions(cachedPlan.ver) : null
    if (!ins) {
      setActivity('추적 호출을 넣을 자리를 정하고 있습니다')
      ins = await stage(my, 'instrument', { mode: 'first' })
    }
    // attempt: 지금 계획 버전에서 몇 번째 삽입 목록인지(0 부터, 신호에 싣는다)
    let attempt = 0
    let escalated = false
    let replanned = false
    for (;;) {
      setActivity('계측한 코드로 실행 기록을 만들고 있습니다')
      const g = await runTraceGate({
        solutionCode: state.solution.code, plan: state.plan, insertions: ins, examples: state.problem.samples, run: runFor(my),
        seed: `${state.hash}:C`,
        onProgress: (p) => { if (my === gen) setActivity('계측한 코드로 실행 기록을 만들고 있습니다', { done: p.done, total: p.total }) },
      })
      check(my)
      const fc = g.ok ? null : failureCodeOf(g)
      report('C', g.checks, { attempt, grade: state.grade, code: fc && fc.code, viewType: fc && viewTypeOf(fc.view) })
      state.gates.C = g
      if (g.ok) {
        state.envelopes = g.envelopes
        state.notes = Array.isArray(ins.notes) ? ins.notes : []
        state.unverifiedViews = g.unverifiedViews
        for (const w of g.warnings) state.warnings.push(w)
        return
      }
      const withFailure = (mode) => [{ mode, failure: traceFailure(g, DETAIL_MAX) }, { mode, failure: traceFailure(g, LEGACY_DETAIL_MAX) }]
      let limited = false
      if (state.repairs.instrument < MAX_REPAIRS) {
        state.repairs.instrument++
        attempt++
        setActivity('추적 호출을 고치고 있습니다')
        const next = await unlessLimited(() => stageCompat(my, 'instrument', ...withFailure('repair')))
        if (next) { ins = next; continue }
        limited = true
      }
      if (!limited && !escalated && !replanned && !legacy) {
        escalated = true
        setActivity('상위 모델에 추적 호출을 다시 맡기고 있습니다')
        const next = await unlessLimited(() => stageCompat(my, 'instrument', withFailure('escalate')[0], null))
        if (next) {
          state.escalated = true
          attempt++
          ins = next
          continue
        }
      }
      if (!limited && !replanned) {
        let next = null
        if (!legacy && (g.failed === 'viewMatch' || g.failed === 'coverage')) {
          setActivity('보이지 않는 뷰를 고쳐 다시 계획하고 있습니다')
          next = await unlessLimited(() => stageCompat(my, 'plan', withFailure('revise')[0], null))
        }
        if (!next && legacy && state.grade === 'FULL') {
          setActivity('기록할 범위를 줄여 다시 계획하고 있습니다')
          next = await unlessLimited(() => stage(my, 'plan', withFailure('downgrade')[1]))
        }
        if (next) {
          replanned = true
          state.downgraded = true
          applyPlan(next)
          if (state.grade === 'NONE') return
          state.repairs.instrument = 0
          attempt = 0
          setActivity('추적 호출을 넣을 자리를 정하고 있습니다')
          // 직전 계획에서 난 실패를 넘겨 같은 실수를 되풀이하지 않게 한다
          const first = await unlessLimited(() => stageCompat(my, 'instrument', ...withFailure('first')))
          if (first) { ins = first; continue }
        }
      }
      applyPlan({ grade: 'NONE', reasons: [{ code: 'FRAMES', detail: '검사를 통과하는 실행 기록을 만들지 못했습니다.' }], views: [], notShown: state.notShown })
      return
    }
  }

  function applyPlan(plan) {
    state.plan = plan
    state.grade = plan.grade
    state.reasons = Array.isArray(plan.reasons) ? plan.reasons : []
    state.notShown = Array.isArray(plan.notShown) ? plan.notShown : []
  }

  // ---------- 실행 ----------
  async function pipeline(my, { firstJobId = null, correction = null } = {}) {
    try {
      await analyze(my, firstJobId, correction)
      await solve(my)
      await visualize(my)
      check(my)
      state.phase = 'done'
      state.finishedAt = Date.now()
      setActivity('')
      if (state.gates.B && state.gates.B.requiresGateD) requestPython()
    } catch (e) {
      if (e instanceof Cancelled || my !== gen) return
      state.phase = 'ended'
      state.finishedAt = Date.now()
      setActivity('')
      state.end = e instanceof Ended ? e.end : errorEnd(e)
    }
  }

  function errorEnd(e) {
    const later = (sec) => (sec ? ` ${sec}초 뒤 다시 시도해 주세요.` : '')
    if (e instanceof StageFailed) {
      const known = JOB_ERRORS[e.code]
      if (known) return { kind: 'error', title: known[0], message: known[1] }
      if (e.retryAfterSec) return { kind: 'limit', title: '모델 호출 한도에 걸렸습니다', message: later(e.retryAfterSec).trim() }
      return { kind: 'error', title: '단계를 끝내지 못했습니다', message: '같은 문제를 다시 시작해 주세요.' }
    }
    if (e instanceof AiApiError) {
      const known = API_ERRORS[e.code]
      if (known) return { kind: e.status === 429 ? 'limit' : 'error', title: known[0], message: `${known[1]}${later(e.retryAfterSec)}` }
      if (e.status === 0) return { kind: 'error', title: 'AI 서버에 연결하지 못했습니다', message: '잠시 뒤 다시 시도해 주세요.' }
      if (e.status === 429) return { kind: 'limit', title: '요청 한도에 도달했습니다', message: later(e.retryAfterSec).trim() || '한국 시간 자정에 초기화됩니다.' }
      return { kind: 'error', title: '요청을 처리하지 못했습니다', message: '잠시 뒤 다시 시도해 주세요.' }
    }
    console.error(e)
    return { kind: 'error', title: '예상하지 못한 오류로 멈췄습니다', message: '페이지를 새로 고친 뒤 같은 문제를 다시 시작해 주세요.' }
  }

  function resetRun(problem) {
    const notice = state.notice
    Object.assign(state, initial())
    state.notice = notice
    state.legacyServer = legacy
    state.problem = problem
    state.phase = 'running'
    state.stage = 'intake'
    state.startedAt = Date.now()
    cached = {}
    replayReported = false
  }

  /* 남은 횟수를 서버에서 다시 읽는다. 늦게 도착한 이전 응답은 버린다 */
  async function refreshQuota() {
    const seq = ++quotaSeq
    try {
      const q = await api.getQuota(clientId())
      if (seq === quotaSeq) Object.assign(quota, q)
    } catch {
      if (seq === quotaSeq) Object.assign(quota, { remaining: null, limit: null, resetInSec: null })
    }
  }

  /* problem: { statement, samples: [{ input, output }], site?, number?, title? } */
  async function start(problem) {
    const my = ++gen
    resetRun({ ...problem, samples: problem.samples.map((s) => ({ input: s.input, output: s.output })) })
    setActivity('문제를 접수하고 있습니다')
    let r
    try {
      r = await whenServed(my, () => whenFree(my, () => api.intake({ statement: problem.statement, samples: state.problem.samples, cid: clientId() })))
    } catch (e) {
      if (e instanceof AiApiError && e.code === 'NEW_PROBLEM_LIMIT') { quotaSeq++; quota.remaining = 0 }
      if (e instanceof Cancelled || my !== gen) return
      state.phase = 'ended'
      state.finishedAt = Date.now()
      state.end = errorEnd(e)
      return
    }
    if (my !== gen) return
    state.hash = r.problemHash
    if (r.runId) state.runId = r.runId
    state.cache = r.cache
    cached = r.artifacts || {}
    await pipeline(my, { firstJobId: r.jobId })
  }

  /* "이해한 내용 바로잡기": 진행 중인 작업을 버리고 정정문을 붙여 단계 1 부터 다시 */
  async function correct(text) {
    if (!state.hash || !text || !text.trim()) return
    const my = ++gen
    const { problem, hash, runId } = state
    resetRun(problem)
    state.hash = hash
    state.runId = runId
    await pipeline(my, { correction: text.trim().slice(0, 500) })
  }

  function cancel() {
    gen++
    Object.assign(state, { ...initial(), notice: state.notice })
  }

  /* 입력 화면으로 나간다. 완료한 실행은 kept 에 넣어 reopen 으로 다시 열 수 있게 한다 */
  function leave() {
    if (state.phase === 'done') {
      const snap = { ...toRaw(state) }
      // 진행 중이던 Python 대조는 나가면서 끊기므로 다시 요청할 수 있는 상태로 둔다
      if (snap.python && snap.python.state === 'loading') snap.python = { ...snap.python, state: 'idle' }
      const p = snap.problem || {}
      const same = kept.findIndex((k) => k.hash === snap.hash)
      if (same >= 0) kept.splice(same, 1)
      kept.unshift({
        id: ++keptSeq,
        hash: snap.hash,
        number: p.number || null,
        title: p.title || null,
        summary: snap.ir && snap.ir.restatement ? String(snap.ir.restatement).slice(0, 80) : String(p.statement || '').slice(0, 80),
        grade: snap.grade,
        snap: markRaw(snap),
      })
      if (kept.length > KEEP_RESULTS) kept.length = KEEP_RESULTS
    }
    cancel()
  }

  /* kept 의 결과를 서버 호출과 재검사 없이 다시 연다 */
  function reopen(id) {
    const at = kept.findIndex((k) => k.id === id)
    if (at < 0) return false
    const [k] = kept.splice(at, 1)
    gen++
    cached = {}
    replayReported = true
    Object.assign(state, initial(), k.snap, { notice: state.notice })
    return true
  }

  /*
   * 완료한 실행의 검증된 풀이를 사용자가 넣은 입력으로 sandbox 에서 실행한다. 서버로 보내는 것은 없다.
   * 반환: { status, stdout, error, timeMs, brute, envelope, traceWhy }
   * brute: 완전탐색 대조 결과({ status, stdout, same }) 또는 null(완전탐색 없음)
   * envelope: 같은 입력의 실행 기록. 만들지 못하면 null 이고 traceWhy 에 사유가 든다
   */
  async function runCustom(input) {
    if (state.phase !== 'done' || !state.solution) return null
    const my = gen
    const stdin = String(input == null ? '' : input).slice(0, CUSTOM_INPUT_MAX)
    const seed = `${state.hash}:custom`
    const sol = await run('js', { code: state.solution.code, stdin, timeoutMs: maxRunTimeout(state.ir), seed })
    if (my !== gen) return null
    const out = { status: sol.status, stdout: sol.stdout, error: sol.error, timeMs: sol.timeMs, brute: null, envelope: null, traceWhy: null }
    if (sol.status !== 'ok') return out

    if (state.brute && state.brute.code) {
      const b = await run('js', { code: state.brute.code, stdin, timeoutMs: EXAMPLE_TIMEOUT_MS, seed })
      if (my !== gen) return null
      if (b.status !== 'ok') out.brute = { status: b.status, stdout: '', same: null }
      else {
        const j = await judgeOutputs({ ir: state.ir, run, checker: state.brute.checker || null, input: stdin, reference: b.stdout, actual: sol.stdout })
        if (my !== gen) return null
        out.brute = { status: 'ok', stdout: b.stdout, same: j.ok }
      }
    }

    const C = state.gates.C
    if (!C || !C.ok || !C.code) return out
    const traced = await run('js', {
      code: C.code, stdin, timeoutMs: EXAMPLE_TIMEOUT_MS, seed,
      prelude: tracerPrelude({ sample: state.problem.samples.length }),
    })
    if (my !== gen) return null
    const env = traced.extra && !traced.extra.collectError ? traced.extra : null
    if (env && env.violation) out.traceWhy = ['FRAME_LIMIT', 'TRACE_TOO_LARGE', 'SYNC_BUDGET'].includes(env.violation.code) ? 'frames' : 'schema'
    else if (traced.status === 'timeout') out.traceWhy = 'timeout'
    else if (traced.status !== 'ok' || !env || traced.stdout !== sol.stdout) out.traceWhy = 'run'
    else if (!env.frames.length) out.traceWhy = 'empty'
    else if (validateTrace(env).length || (env.meta.verify || []).some((r) => !r.ok)) out.traceWhy = 'schema'
    else {
      const categories = categoriesOf(state.plan)
      if (categories) env.meta.categories = categories
      out.envelope = env
    }
    return out
  }

  // ---------- 언어 탭: Python 번역과 게이트 D ----------
  async function requestPython() {
    const py = state.python
    if (py.state === 'loading' || py.state === 'ok' || !state.solution || !state.hash) return
    const my = gen
    py.state = 'loading'
    py.mismatch = null
    py.error = null
    py.suspect = false
    py.warnings = []
    try {
      let tr = latest('translation-python')[0] ? latest('translation-python')[0].data : null
      if (!tr) tr = await stage(my, 'translate', { mode: 'first', language: 'python' })
      let g = await gateD(my, tr.code)
      if (!g.ok && g.failed !== 'runtime') {
        const m = g.mismatch || {}
        const detail = m.status === 'recursion' ? 'RecursionError: the recursion limit is 1000 per run. Call sys.setrecursionlimit or rewrite iteratively.' : m.why || m.status
        tr = await stage(my, 'translate', { mode: 'repair', language: 'python', failure: failureOf(g.failed, { input: m.input, expected: m.js, actual: m.py, detail }) })
        g = await gateD(my, tr.code)
      }
      check(my)
      report('D', g.checks)
      if (g.failed === 'runtime') { py.state = 'unavailable'; return }
      py.counts = g.counts
      py.lineMap = Array.isArray(tr.lineMap) ? tr.lineMap : []
      py.notes = Array.isArray(tr.notes) ? tr.notes : []
      py.warnings = g.warnings
      if (g.ok) {
        py.state = 'ok'
        py.code = tr.code
      } else {
        py.state = 'fail'
        py.code = null
        py.mismatch = g.mismatch
        py.suspect = g.suspectIntegerRange
      }
    } catch (e) {
      if (e instanceof Cancelled || my !== gen) return
      py.state = 'fail'
      py.error = errorEnd(e).title
    }
  }

  async function gateD(my, pyCode) {
    const g = await runTranslationGate({
      ir: state.ir, jsCode: state.solution.code, pyCode, examples: state.problem.samples, run: runFor(my),
      checker: state.brute && state.brute.checker ? state.brute.checker : null,
      seed: `${state.hash}:D`,
      requiredByIntegerRange: !!(state.gates.B && state.gates.B.requiresGateD),
    })
    check(my)
    return g
  }

  function reportReplay(kind) {
    if (!state.hash) return
    if (kind === 'completed') {
      if (replayReported) return
      replayReported = true
    }
    api.sendSignals(state.hash, { replay: kind }).catch(() => {})
  }

  function sendFeedback(payload) {
    return api.sendFeedback(state.hash, payload)
  }

  function dispose() {
    gen++
    if (sandbox) sandbox.dispose()
    sandbox = null
  }

  return { state, quota, kept, refreshQuota, start, correct, cancel, leave, reopen, runCustom, requestPython, reportReplay, sendFeedback, dispose }
}
