import axios from 'axios'
import { customEnabled } from '../lib/customSetting.js'

// AI Problem Lab 서버(allgomath-ai, /api/ai/**) 호출 래퍼. 계약은 allgomath-ai/README.md 의 API 절.
// 상대 경로 /api/ai 를 쓰는 전용 인스턴스다. 개발 서버는 이 경로를 :8081 로 프록시한다.
// 공용 api.js 의 오류 토스트를 쓰지 않는다(작업 조회 실패가 토스트로 쌓이지 않게).
// 화면 쪽 예제는 { input, output }, 서버 본문은 { in, out } 이다. 변환은 이 파일에서만 한다.

export const STAGES = ['analyze', 'solve', 'plan', 'instrument', 'translate', 'mistake']
export const FEEDBACK_KINDS = ['wrong_answer', 'viz_mismatch', 'playback_bug', 'misread', 'unclear']

// 게이트 검사 이름을 서버 signals 의 고정 검사 이름으로. 표에 없는 검사는 보내지 않는다
const SIGNAL_CHECK = {
  A: { schema: 'schema', examples: 'samples', generate: 'generate', outputLines: 'outputLines' },
  B: {
    syntax: 'syntax', instrumentable: 'form', examples: 'sampleMatch', stress: 'stress',
    maxInput: 'maxInput', determinism: 'determinism', integerRange: 'intRange',
  },
  C: {
    callForm: 'callForm', argPurity: 'argPurity', position: 'position', outputSame: 'outputSame',
    frameCount: 'frameCount', recordSchema: 'recordSchema', coverage: 'coverage', viewMatch: 'viewMatch',
    determinism: 'determinism',
    sceneForm: 'sceneForm', sceneBind: 'sceneBind', sceneRole: 'sceneRole', sceneMoves: 'sceneMoves', customBuild: 'customBuild',
    answerShown: 'answerShown', deadRecord: 'deadRecord', stalePointer: 'stalePointer', recordPlacement: 'recordPlacement',
  },
  D: { examples: 'translationMatch', stress: 'translationMatch', max: 'translationMatch', compare: 'translationMatch', runtime: 'translationMatch' },
}

/* 접수 산출물 중 지금 설정으로 쓸 수 없는 것을 뺀다: custom 설정이 꺼져 있으면 custom 을 쓴 구성 */
export function usableArtifacts(artifacts, custom = customEnabled()) {
  const list = artifacts && Array.isArray(artifacts.composition) ? artifacts.composition : null
  if (custom || !list) return artifacts
  const kept = list.filter((a) => !(a && a.data && Array.isArray(a.data.custom) && a.data.custom.length))
  return { ...artifacts, composition: kept }
}

export class AiApiError extends Error {
  constructor(status, code, reason, retryAfterSec) {
    super(reason || code || `HTTP ${status}`)
    this.name = 'AiApiError'
    this.status = status
    this.code = code || null
    this.reason = reason || null
    this.retryAfterSec = retryAfterSec == null ? null : retryAfterSec
  }
}

export function toWireSamples(samples) {
  return (samples || []).map((s) => ({ in: String(s.input ?? ''), out: String(s.output ?? '') }))
}

export function fromWireSamples(samples) {
  return (samples || []).map((s) => ({ input: String(s.in ?? ''), output: String(s.out ?? '') }))
}

export const VIEW_TYPE_NAMES = ['array1d', 'array2d', 'graph', 'tree', 'stack', 'queue', 'heap', 'map', 'scalars', 'intervals', 'log']
const GRADES = ['FULL', 'PARTIAL', 'NONE']
// signals 의 선택 필드. 이 필드를 모르는 서버에는 빼고 다시 보낸다
const SIGNAL_EXTRA_KEYS = ['code', 'viewType', 'attempt', 'grade', 'stage', 'ver']
// 재생 품질 점검의 검사 이름. 이 이름을 모르는 서버에는 그 항목을 빼고 다시 보낸다
const REPLAY_SIGNAL_CHECKS = new Set(['answerShown', 'deadRecord', 'stalePointer', 'recordPlacement'])
const ARTIFACT_STAGES = ['ir', 'solution', 'brute', 'plan', 'insertions', 'translation-python', 'viz-solution', 'composition']

/*
 * 게이트 결과(checks 배열)를 signals 본문의 gates 항목으로.
 * extra: { attempt, grade, code, viewType, subjects }. attempt·grade 는 모든 항목에, code·viewType 은 실패 항목에만 붙인다.
 * subjects: 그 게이트가 판정한 산출물 [{ stage, ver, checks? }]. 검사마다 해당 산출물 수만큼 stage·ver 를 단 항목을 낸다.
 * checks(게이트의 검사 이름 목록, 예 examples)가 있는 산출물은 그 검사에만 붙는다. 버전이 없는 산출물은 건너뛰고, 남는 것이 없으면 stage·ver 없이 낸다
 */
export function gateSignals(gate, checks, extra = {}) {
  const table = SIGNAL_CHECK[gate] || {}
  const common = {}
  if (Number.isInteger(extra.attempt) && extra.attempt >= 0 && extra.attempt <= 5) common.attempt = extra.attempt
  if (GRADES.includes(extra.grade)) common.grade = extra.grade
  const onFail = {}
  if (typeof extra.code === 'string' && extra.code) onFail.code = extra.code.slice(0, 40)
  if (VIEW_TYPE_NAMES.includes(extra.viewType)) onFail.viewType = extra.viewType
  const subjects = (extra.subjects || []).filter((s) => s && ARTIFACT_STAGES.includes(s.stage) && Number.isInteger(s.ver) && s.ver >= 1)
  const out = []
  for (const c of checks || []) {
    const name = table[c.check]
    if (!name) continue
    const base = { gate, check: name, result: c.ok ? 'pass' : 'fail', ...common, ...(c.ok ? {} : onFail) }
    const mine = subjects.filter((s) => !s.checks || s.checks.includes(c.check))
    if (!mine.length) out.push(base)
    for (const s of mine) out.push({ ...base, stage: s.stage, ver: s.ver })
  }
  return out
}

/* 서버 본문 스키마가 모르는 필드나 mode 를 거절한 응답인지(새 계약을 모르는 서버) */
export function isLegacyReject(e) {
  if (!(e instanceof AiApiError) || e.status !== 400) return false
  return e.code === 'MODE_UNSUPPORTED' || (e.code === 'INVALID_REQUEST' && /body\//.test(e.reason || ''))
}

function wrapError(e) {
  if (e instanceof AiApiError) return e
  const res = e && e.response
  if (!res) return new AiApiError(0, 'NETWORK', e && e.message ? e.message : 'network error')
  const d = res.data && typeof res.data === 'object' ? res.data : {}
  const retry = res.headers && res.headers['retry-after'] != null ? Number(res.headers['retry-after']) : d.retryAfterSec
  return new AiApiError(res.status, d.error || d.code, d.reason || d.message, retry)
}

export function createAiApi({ http } = {}) {
  const h = http || axios.create({ baseURL: '/api/ai', headers: { 'Content-Type': 'application/json' }, timeout: 15000 })
  // signals 선택 필드를 거절한 서버면 이후로는 빼고 보낸다
  let plainSignals = false
  // 재생 품질 검사 이름을 거절한 서버면 이후로는 그 항목을 빼고 보낸다
  let oldChecks = false

  async function call(method, url, body) {
    try {
      const res = method === 'get' ? await h.get(url) : await h.post(url, body)
      return res.data
    } catch (e) {
      throw wrapError(e)
    }
  }

  return {
    /* URL 가져오기. 반환: { ok: true, site, number, title, statement, samples } 또는 { ok: false, error, reason } */
    async fetchProblem(url, cid = null) {
      let d
      try {
        d = await call('post', '/fetch', { url, cid })
      } catch (e) {
        // 422 UNSUPPORTED_SITE, 502 FETCH_FAILED 는 붙여 넣기로 넘어가는 정상 거절이다
        if ((e.status === 422 || e.status === 502) && e.code) return { ok: false, error: e.code, reason: e.reason }
        throw e
      }
      if (!d || d.error) return { ok: false, error: d ? d.error : 'FETCH_FAILED', reason: d ? d.reason || null : null }
      return { ok: true, site: d.site ?? null, number: d.number ?? null, title: d.title ?? null, statement: d.statement || '', samples: fromWireSamples(d.samples) }
    },

    /* 접수. 반환: { problemHash, cache, artifacts, jobId, runId }. artifacts 는 단계별 산출물 봉투 목록(최신 버전부터).
       turnstileToken 이 있을 때만 본문에 싣는다 */
    async intake({ statement, samples, cid = null, turnstileToken = null }) {
      const body = { statement, samples: toWireSamples(samples), cid }
      if (turnstileToken) body.turnstileToken = turnstileToken
      const d = await call('post', '/problems', body)
      return { problemHash: d.problemHash, cache: d.cache || 'miss', artifacts: usableArtifacts(d.artifacts || {}), jobId: d.jobId || null, runId: d.runId || null }
    },

    /* 오늘 남은 새 지문 횟수. 서버가 IP 와 cid 중 작은 값을 준다. 반환: { remaining, limit, resetInSec } */
    async getQuota(cid = null) {
      const d = await call('get', cid ? `/quota?cid=${encodeURIComponent(cid)}` : '/quota')
      const q = d && d.newProblem
      if (!q || !Number.isInteger(q.remaining)) throw new AiApiError(0, 'BAD_RESPONSE', 'quota')
      return { remaining: q.remaining, limit: Number.isInteger(q.limit) ? q.limit : null, resetInSec: Number.isFinite(q.resetInSec) ? q.resetInSec : null }
    },

    /* 다음 단계 요청. body 는 { runId, mode, ... }. samples 는 화면 형식으로 받는다. 반환: { runId, jobs: [{ jobId, task, model }] } */
    async requestStage(hash, stage, body) {
      if (!STAGES.includes(stage)) throw new AiApiError(0, 'BAD_STAGE', `unknown stage ${stage}`)
      const b = { ...body }
      if (b.samples) b.samples = toWireSamples(b.samples)
      // custom 설정이 켜졌을 때만 키트 구성 요청에 모델이 쓴 구성 요소를 받겠다고 알린다
      if (stage === 'instrument' && b.format === 'kit' && customEnabled()) b.custom = true
      const d = await call('post', `/problems/${hash}/stages/${stage}`, b)
      return { runId: d.runId || null, jobs: Array.isArray(d.jobs) ? d.jobs : [] }
    },

    /* 작업 조회. 반환: { status, task, data, artifact, error }. artifact 는 { stage, ver, data, ... } 봉투.
       waitMs 가 있으면 서버가 작업이 끝나거나 그 시간이 지날 때까지 응답을 미룬다(이 값을 모르는 서버는 바로 답한다) */
    async getJob(jobId, { waitMs = 0 } = {}) {
      const d = await call('get', waitMs > 0 ? `/jobs/${jobId}?waitMs=${Math.floor(waitMs)}` : `/jobs/${jobId}`)
      return {
        status: d.status,
        task: d.task || null,
        data: d.result ? d.result.data ?? null : null,
        artifact: d.result ? d.result.artifact || null : null,
        error: d.error || null,
      }
    },

    /* 게이트 보고와 재생 완주. gates 는 gateSignals() 결과 */
    async sendSignals(hash, { gates, replay } = {}) {
      const strip = (list) => list.map((g) => { const o = { ...g }; for (const k of SIGNAL_EXTRA_KEYS) delete o[k]; return o })
      const known = (list) => list.filter((g) => !REPLAY_SIGNAL_CHECKS.has(g.check))
      const send = async (b) => {
        if (b.gates && !b.gates.length) delete b.gates
        if (b.gates || b.replay) await call('post', `/problems/${hash}/signals`, b)
      }
      const body = {}
      if (gates && gates.length) {
        let list = oldChecks ? known(gates) : gates
        list = list.slice(0, 50)
        body.gates = plainSignals ? strip(list) : list
      }
      if (replay) body.replay = replay
      if (!(body.gates && body.gates.length) && !body.replay) return
      try {
        await send({ ...body })
      } catch (e) {
        if (!isLegacyReject(e) || !body.gates) throw e
        // 먼저 재생 품질 검사 항목을 빼고, 그래도 거절하면 선택 필드도 뺀다
        if (body.gates.some((g) => REPLAY_SIGNAL_CHECKS.has(g.check))) {
          oldChecks = true
          body.gates = known(body.gates)
          try {
            await send({ ...body })
            return
          } catch (e2) {
            if (!isLegacyReject(e2) || !body.gates.length) throw e2
          }
        }
        const extended = body.gates.some((g) => SIGNAL_EXTRA_KEYS.some((k) => k in g))
        if (!extended) throw e
        plainSignals = true
        await send({ ...body, gates: strip(body.gates) })
      }
    },

    /* 의견 보내기. context 의 네 키는 값이 없으면 null 로 보낸다 */
    async sendFeedback(hash, { kinds, text, context = {} }) {
      const ks = (kinds || []).filter((k) => FEEDBACK_KINDS.includes(k))
      if (!ks.length) throw new AiApiError(0, 'NO_KIND', 'choose at least one item')
      const body = {
        kinds: ks,
        context: {
          sample: Number.isInteger(context.sample) ? context.sample : null,
          frame: Number.isInteger(context.frame) ? context.frame : null,
          viewTypes: Array.isArray(context.viewTypes) ? context.viewTypes : null,
          grade: context.grade || null,
        },
      }
      if (text && text.trim()) body.text = text.trim()
      await call('post', `/problems/${hash}/feedback`, body)
    },
  }
}

export const JOB_DEADLINE_MS = 10 * 60 * 1000
// 작업 조회 한 번을 서버가 붙들고 있는 시간. 요청 시간 제한(15초)과 서버 상한(jobsPoll.maxWaitMs)보다 짧게 둔다
export const JOB_WAIT_MS = 8000
const POLL_SOFT_FAILS = 3

/* 작업이 끝날 때까지 조회한다. 반환: 끝난 작업(status done 또는 failed).
   조회마다 waitMs 를 보내 서버가 작업이 끝날 때 바로 답하게 하고, 조회가 intervalMs 보다 빨리 돌아왔을 때만 남은 시간을 쉰다
   (waitMs 를 모르는 서버에는 intervalMs 간격의 조회가 된다).
   연결 실패, 5xx, 조회 한도(429)는 연속 POLL_SOFT_FAILS 회까지 다시 조회하고, deadlineMs 를 넘기면 JOB_TIMEOUT 으로 끝낸다 */
export async function pollJob(api, jobId, { intervalMs = 1500, waitMs = JOB_WAIT_MS, isCancelled = () => false, sleep = defaultSleep, deadlineMs = JOB_DEADLINE_MS, now = Date.now } = {}) {
  const until = now() + deadlineMs
  let soft = 0
  for (;;) {
    if (isCancelled()) throw new AiApiError(0, 'CANCELLED', 'cancelled')
    let job = null
    const asked = now()
    try {
      job = await api.getJob(jobId, { waitMs })
      soft = 0
    } catch (e) {
      const retryable = e instanceof AiApiError && (e.status === 0 || e.status >= 500 || e.status === 429)
      if (!retryable || ++soft > POLL_SOFT_FAILS) throw e
      await sleep(Math.max(intervalMs, (e.retryAfterSec || 0) * 1000))
    }
    if (job && (job.status === 'done' || job.status === 'failed')) return job
    if (now() > until) throw new AiApiError(0, 'JOB_TIMEOUT', 'job did not finish in time')
    const rest = intervalMs - (now() - asked)
    if (job && rest > 0) await sleep(rest)
  }
}

function defaultSleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

let defaultApi = null
export function aiApi() {
  if (!defaultApi) defaultApi = createAiApi()
  return defaultApi
}
