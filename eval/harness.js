// 평가 도구 하네스. 실제 페이지와 같은 useAiPipeline, 게이트 A~C, sandbox 로 문제 하나를 끝까지 돌리고
// 결과를 직렬화해 돌려준다. scripts/ai-eval.mjs 가 Playwright 로 window.__agmEval 을 부른다.

import { useAiPipeline } from '../src/composables/useAiPipeline.js'
import { createAiApi, pollJob, AiApiError } from '../src/services/aiApi.js'
import { createSandboxRunner } from '../src/lib/sandbox/host.js'
// 옛 코드(기준선)에도 복사해 쓰므로 새 export 는 namespace 로 받아 없으면 대체 경로를 쓴다
import * as traceGateMod from '../src/lib/gates/traceGate.js'
import { initStates, applyFrame } from '@allgomath/scenekit/trace/state.js'
import { buildViewDecl, mergeViewDecl, shapeOf } from '@allgomath/scenekit/trace/schema.js'

const api = createAiApi()
const runner = createSandboxRunner()
const MAX_AUDIT_REPAIRS = 2
const RANK = { NONE: 0, PARTIAL: 1, FULL: 2 }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const DETAIL_MAX = 6000

function clip(s, n = 2000) {
  const t = String(s == null ? '' : s)
  return t.length > n ? t.slice(0, n) : t
}

// JSON 으로 옮길 수 있는 사본. 직렬화가 DETAIL_MAX 자를 넘으면 잘린 문자열로 남긴다
function plain(x) {
  if (x == null) return null
  let s
  try {
    s = JSON.stringify(x)
  } catch {
    return { unserializable: String(x) }
  }
  return s.length > DETAIL_MAX ? { truncated: s.slice(0, DETAIL_MAX) } : JSON.parse(s)
}

// 길이를 자르지 않는 JSON 사본. 옮길 수 없으면 null
function jsonCopy(x) {
  if (x == null) return null
  try { return JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v))) } catch { return null }
}

/* 게이트 결과 요약. 실패한 검사는 게이트가 돌려준 detail 과 수정 요청용 repair 를 그대로 담는다 */
function gateOf(g) {
  if (!g) return null
  return {
    ok: !!g.ok,
    failed: g.failed || null,
    checks: (g.checks || []).map((c) => (c.ok ? { check: c.check, ok: true } : { check: c.check, ok: false, detail: plain(c.detail) })),
    repair: g.ok ? null : plain(g.repair),
  }
}

// 상태 비교용 투영. valuesOnly 면 tag, mark, pointer, current 같은 표시를 뺀다
const NOT_VALUE = new Set(['tag', 'tags', 'pointers', 'current'])

function project(x, valuesOnly) {
  if (x instanceof Map) return [...x].map(([k, v]) => [k, project(v, valuesOnly)])
  if (x instanceof Set) return [...x]
  if (Array.isArray(x)) return x.map((v) => project(v, valuesOnly))
  if (x && typeof x === 'object') {
    const o = {}
    for (const [k, v] of Object.entries(x)) if (!valuesOnly || !NOT_VALUE.has(k)) o[k] = project(v, valuesOnly)
    return o
  }
  return typeof x === 'bigint' ? String(x) : x
}

// rec 프레임(키트 경로의 값 기록)은 뷰 id 가 없어 세지 않는다
function touchedIds(frame) {
  const ops = frame.op === 'group' ? (frame.args && frame.args.ops) || [] : [frame]
  return [...new Set(ops.filter((o) => o && o.op !== 'rec').map((o) => o.args && o.args.v).filter((v) => v != null))]
}

/*
 * 재생할 기록마다 뷰별로 화면 상태가 바뀐 프레임 수(changes)와 값만 바뀐 프레임 수(valueChanges)를 센다.
 * 프레임 하나를 적용하기 전과 뒤의 투영이 다르면 그 프레임을 센다.
 */
function viewStatsOf(envelopes) {
  return (envelopes || []).map((env, i) => {
    const sample = env && env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : i
    try {
      const decls = new Map()
      for (const v of (env.meta && env.meta.views) || []) mergeViewDecl(decls, buildViewDecl(v.id, v.type, shapeOf(v)))
      const states = initStates([...decls.values()])
      const views = new Map([...decls.values()].map((d) => [d.id, { id: d.id, type: d.type, frames: 0, changes: 0, valueChanges: 0 }]))
      const frames = env.frames || []
      const snap = (id) => [JSON.stringify(project(states.get(id), false)), JSON.stringify(project(states.get(id), true))]
      for (let k = 0; k < frames.length; k++) {
        const ids = touchedIds(frames[k]).filter((id) => states.has(id))
        const before = ids.map(snap)
        applyFrame(decls, states, frames[k], k)
        ids.forEach((id, j) => {
          const s = views.get(id)
          const after = snap(id)
          s.frames++
          if (after[0] !== before[j][0]) s.changes++
          if (after[1] !== before[j][1]) s.valueChanges++
        })
      }
      return { sample, frames: frames.length, views: [...views.values()] }
    } catch (e) {
      return { sample, frames: (env && env.frames && env.frames.length) || 0, views: [], error: String(e && e.message) }
    }
  })
}

/* 단계 요청(모드, 보낸 실패 정보)과 끝난 작업(모델, 산출물, 오류)을 차례대로 기록하는 API 래퍼 */
function recordingApi(base) {
  const trail = []
  const seen = new Set()
  // 모든 API 호출의 거절(상태, 코드, Retry-After)을 trail 에 남긴다. 도구가 다시 시도할지 정하는 데 쓴다
  const guarded = {}
  for (const [k, f] of Object.entries(base)) {
    guarded[k] = typeof f !== 'function' ? f : async (...args) => {
      try {
        return await f(...args)
      } catch (e) {
        if (e instanceof AiApiError) trail.push({ kind: 'apiError', method: k, status: e.status, code: e.code || null, retryAfterSec: e.retryAfterSec || null })
        throw e
      }
    }
  }
  base = guarded
  // 작업마다 접수 시각. 완료를 본 시각과의 차이를 ms 로 남긴다(폴링 간격 단위, 서버 대기열 시간 포함)
  const startedAt = new Map()
  const markJobs = (r) => {
    for (const j of (r && r.jobs) || []) if (j && j.jobId && !startedAt.has(j.jobId)) startedAt.set(j.jobId, performance.now())
    return r
  }
  const api = {
    ...base,
    async intake(...args) {
      return markJobs(await base.intake(...args))
    },
    async requestStage(hash, stage, body) {
      const r = markJobs(await base.requestStage(hash, stage, body))
      trail.push({ kind: 'request', stage, mode: body.mode, target: body.target || null, format: body.format || null, failure: plain(body.failure), basedOn: plain(body.basedOn), jobs: r.jobs.map((j) => ({ jobId: j.jobId, task: j.task, model: j.model })) })
      return r
    },
    async getJob(jobId, opts) {
      if (!startedAt.has(jobId)) startedAt.set(jobId, performance.now())
      const j = await base.getJob(jobId, opts)
      if ((j.status === 'done' || j.status === 'failed') && !seen.has(jobId)) {
        seen.add(jobId)
        const a = j.artifact
        trail.push({
          kind: 'job', jobId, task: j.task, status: j.status, error: plain(j.error), ms: Math.round(performance.now() - startedAt.get(jobId)),
          // 키트 계측 산출물(composition)은 게이트에 넘긴 역할 목록 required 도 남긴다(재실행이 sceneRole 을 검사한다)
          artifact: a ? { stage: a.stage, ver: a.ver, model: a.model, data: plain(a.data), ...(Array.isArray(a.required) ? { required: plain(a.required) } : {}) } : null,
          data: plain(j.data),
        })
      }
      return j
    },
  }
  return { api, trail }
}

// 수정 요청의 실패 정보. 새 게이트는 위반 단위로 줄이고, 옛 게이트는 2,000자에서 자른다
function repairDetailOf(repair) {
  if (typeof traceGateMod.repairDetail === 'function') return traceGateMod.repairDetail(repair, DETAIL_MAX)
  return clip(JSON.stringify(repair ? repair.detail : null))
}

function mistakeOf(m) {
  if (!m || m.state === 'idle') return null
  const g = m.gate
  const c = g && g.ok ? g.counterexample : null
  return { ok: !!(g && g.ok), state: m.state, reason: g && !g.ok ? g.reason : m.state === 'fail' ? 'REQUEST_FAILED' : m.state === 'loading' ? 'TIMEOUT' : null, size: c ? c.bytes : null, source: c ? c.source : null, tried: g ? g.tried : 0 }
}

function errorOf(e) {
  if (e instanceof AiApiError) return { status: e.status, code: e.code, reason: e.reason }
  return { status: null, code: 'ERROR', reason: e && e.message ? e.message : String(e) }
}

/*
 * problem: { statement, samples: [{ input, output }] }. 반환: 파이프라인 최종 상태 요약과 산출물
 * opts.scene: 키트 경로 설정(off, fallback, prefer). 없으면 파이프라인의 기본값(주소의 ?scene=, VITE_AI_SCENE)
 * opts.mistake: 틀린 변형 설정(off, on). 없으면 파이프라인의 기본값(주소의 ?mistake=, VITE_AI_MISTAKE)
 * opts.replayGates: 재생 품질 게이트 설정(off, all, 또는 answer,dead,stale 같은 쉼표 목록). 없으면 파이프라인의 기본값(주소의 ?gates=, VITE_AI_REPLAY_GATES)
 * opts.mistakeWaitMs: 틀린 변형이 끝나기를 기다리는 시간(기본 120초). 넘으면 result.mistake.reason 이 TIMEOUT
 */
async function runProblem(problem, opts = {}) {
  const rec = recordingApi(api)
  const p = useAiPipeline({ api: rec.api, runner, pollMs: opts.pollMs || 700, ...(opts.scene ? { scene: opts.scene } : {}), ...(opts.mistake ? { mistake: opts.mistake } : {}), ...(opts.replayGates ? { replayGates: opts.replayGates } : {}) })
  const t0 = performance.now()
  await p.start({ statement: problem.statement, samples: problem.samples })
  const s = p.state
  // 정수 범위 조건에 걸린 문제는 완료 직후 Python 번역을 스스로 요청한다. 다음 문제가 RUN_ACTIVE 에 걸리지 않게 끝을 기다린다
  const until = Date.now() + (opts.pythonWaitMs || 90000)
  while (s.python.state === 'loading' && Date.now() < until) await sleep(500)
  // 틀린 변형도 완료 직후 스스로 요청하므로 Python 대기와 따로 끝을 기다린다
  const mistakeUntil = Date.now() + (opts.mistakeWaitMs || 120000)
  while (s.mistake && s.mistake.state === 'loading' && Date.now() < mistakeUntil) await sleep(500)
  const out = {
    phase: s.phase,
    hash: s.hash,
    runId: s.runId,
    cache: s.cache,
    grade: s.grade,
    reasons: (s.reasons || []).map((r) => r.code),
    notShown: s.notShown || [],
    // 키트 경로에서 등급 계산에서 뺀 notShown 항목(풀이에 선언된 이름을 가리키지 않는 것)
    notShownIgnored: s.notShownIgnored || [],
    viewTypes: viewTypesOf(s),
    gates: { A: gateOf(s.gates.A), B: gateOf(s.gates.B), C: gateOf(s.gates.C) },
    repairs: { ...s.repairs },
    downgraded: s.downgraded,
    end: s.end ? { kind: s.end.kind, title: s.end.title, message: s.end.message, gate: s.end.gate || null } : null,
    versions: { ...s.versions },
    warnings: (s.warnings || []).map((w) => w.kind),
    // 재생 품질 점검만 실패한 채 수정 한도를 다 써서 받아들인 경우의 점검 목록(warnings 의 replay-quality). 없으면 빈 배열
    replayGateChecks: (s.warnings || []).filter((w) => w.kind === 'replay-quality').flatMap((w) => plain(w.checks || [])),
    frames: (s.envelopes || []).map((e) => e.frames.length),
    // 키트 경로는 게이트가 구성 줄마다 센 통계를 쓴다(같은 겉 구조)
    viewStats: s.record === 'kit' && s.gates.C && Array.isArray(s.gates.C.viewStats) ? plain(s.gates.C.viewStats) : viewStatsOf(s.envelopes),
    record: s.record || 'verbs',
    // 키트 게이트가 거른 불변식 { kept, dropped, inputs }. 키트 경로가 아니거나 구성에 불변식이 없으면 null
    claims: s.record === 'kit' && s.gates.C && s.gates.C.claims ? plain(s.gates.C.claims) : null,
    excludedSamples: (s.gates.C && s.gates.C.excluded) || [],
    escalated: !!s.escalated,
    legacyServer: !!s.legacyServer,
    solutionStats: s.gates.B ? { examplesOnly: !!s.gates.B.examplesOnly, stats: plain(s.gates.B.stats), warnings: (s.gates.B.warnings || []).map((w) => w.kind) } : null,
    unverifiedViews: s.unverifiedViews || [],
    // 재생을 시각화용 풀이(viz-solution)로 만들었는지
    vizSolution: !!s.vizSolution,
    python: s.python.state,
    // 틀린 변형. 요청하지 않았으면 null. size 는 반례 입력의 바이트 수
    mistake: mistakeOf(s.mistake),
    ms: Math.round(performance.now() - t0),
    artifacts: { ir: s.ir, solution: s.solution, brute: s.brute, plan: s.plan, composition: s.composition || null },
    trail: rec.trail,
    // 프레임이 있는 첫 예제의 재생 봉투. 도구가 재생 품질을 판정하고 결과 폴더에 따로 저장한다(results.json 에는 넣지 않는다)
    replayEnvelope: jsonCopy((s.envelopes || []).find((e) => e && Array.isArray(e.frames) && e.frames.length) || null),
  }
  p.cancel()
  return out
}

/* 그린 뷰 유형. 키트 경로는 게이트 통계의 구성 줄 유형(legacyType, 없으면 구성 요소 이름), 기존 경로는 계획의 뷰 유형 */
function viewTypesOf(s) {
  if (s.record === 'kit' && s.gates.C && Array.isArray(s.gates.C.viewStats)) {
    const first = s.gates.C.viewStats[0]
    return first ? first.views.map((v) => v.type) : []
  }
  return s.plan && Array.isArray(s.plan.views) ? s.plan.views.map((v) => v.type) : []
}

async function waitJob(a, jobId, pollMs) {
  const job = await pollJob(a, jobId, { intervalMs: pollMs })
  if (job.status === 'failed') throw new AiApiError(0, (job.error && job.error.code) || 'FAILED', job.error && job.error.reason)
  return job
}

async function postAudit(hash, body) {
  const res = await fetch(`/api/ai/eval/problems/${hash}/audit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new AiApiError(res.status, d.error || null, d.reason || null)
  return d
}

/*
 * 거짓 거절 감사(docs/10 6.5절). 원판정이 NONE·PARTIAL 인 문제에 상위 모델의 추적 계획을 받아
 * 단계 4 와 게이트 C 를 다시 돌린다. 계획 등급이 원판정보다 높고 게이트 C 를 통과하면 거짓 거절이다.
 * r: runProblem 결과. 반환: { status: 'falseRefusal'|'confirmed'|'error', ... }
 */
async function audit(problem, r, opts = {}) {
  const pollMs = opts.pollMs || 700
  const v = r.versions || {}
  const rec = recordingApi(api)
  const a = rec.api
  // 계측 시도마다의 게이트 C 결과(마지막만이 아니라 전부)
  const attempts = []
  try {
    // 캐시 적중 접수로 새 실행을 연다(실행별 단계 한도를 원래 실행과 나눈다)
    const intake = await a.intake({ statement: problem.statement, samples: problem.samples, cid: null })
    const runId = intake.runId
    const started = await postAudit(r.hash, { runId, basedOn: { ir: v.ir, solution: v.solution, plan: v.plan } })
    const planJob = await waitJob(a, started.jobs[0].jobId, pollMs)
    const plan = planJob.artifact.data
    const planVer = planJob.artifact.ver
    const base = { runId, auditGrade: plan.grade, auditViewTypes: (plan.views || []).map((x) => x.type), auditPlan: plan, attempts, trail: rec.trail }
    // 원판정보다 높은 등급의 계획이 아니면 단계 4 를 부르지 않는다
    if (RANK[plan.grade] <= RANK[r.grade]) return { status: 'confirmed', ...base, gateC: null }

    const solutionCode = r.artifacts.solution.code
    const examples = problem.samples
    let st = await a.requestStage(r.hash, 'instrument', { runId, mode: 'first', basedOn: { solution: v.solution, plan: planVer } })
    let job = await waitJob(a, st.jobs[0].jobId, pollMs)
    let g = null
    for (let attempt = 0; ; attempt++) {
      g = await traceGateMod.runTraceGate({
        solutionCode, plan, insertions: job.artifact.data, examples, run: runner.run, seed: `${r.hash}:C`,
      })
      attempts.push({ insertionsVer: job.artifact.ver, gate: gateOf(g) })
      if (g.ok) return { status: 'falseRefusal', ...base, gateC: gateOf(g), repairs: attempt, frames: g.envelopes.map((e) => e.frames.length) }
      if (attempt >= MAX_AUDIT_REPAIRS) break
      st = await a.requestStage(r.hash, 'instrument', {
        runId,
        mode: 'repair',
        failure: { kind: String(g.failed).slice(0, 60), detail: repairDetailOf(g.repair) },
        basedOn: { solution: v.solution, plan: planVer, insertions: job.artifact.ver },
      })
      job = await waitJob(a, st.jobs[0].jobId, pollMs)
    }
    return { status: 'confirmed', ...base, gateC: gateOf(g), repairs: MAX_AUDIT_REPAIRS }
  } catch (e) {
    return { status: 'error', error: errorOf(e), attempts, trail: rec.trail }
  }
}

window.__agmEval = { ready: true, runProblem, audit }
