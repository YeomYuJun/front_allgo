import axios from 'axios'

// AI Problem Lab 서버(allgomath-ai, /api/ai/**) 호출 래퍼. 계약은 allgomath-ai/README.md 의 API 절.
// 상대 경로 /api/ai 를 쓰는 전용 인스턴스다. 개발 서버는 이 경로를 :8081 로 프록시한다.
// 공용 api.js 의 오류 토스트를 쓰지 않는다(작업 조회 실패가 토스트로 쌓이지 않게).
// 화면 쪽 예제는 { input, output }, 서버 본문은 { in, out } 이다. 변환은 이 파일에서만 한다.

export const STAGES = ['analyze', 'solve', 'plan', 'instrument', 'translate']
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
  },
  D: { examples: 'translationMatch', stress: 'translationMatch', max: 'translationMatch', compare: 'translationMatch', runtime: 'translationMatch' },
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
const SIGNAL_EXTRA_KEYS = ['code', 'viewType', 'attempt', 'grade']

/*
 * 게이트 결과(checks 배열)를 signals 본문의 gates 항목으로.
 * extra: { attempt, grade, code, viewType }. attempt·grade 는 모든 항목에, code·viewType 은 실패 항목에만 붙인다
 */
export function gateSignals(gate, checks, extra = {}) {
  const table = SIGNAL_CHECK[gate] || {}
  const common = {}
  if (Number.isInteger(extra.attempt) && extra.attempt >= 0 && extra.attempt <= 5) common.attempt = extra.attempt
  if (GRADES.includes(extra.grade)) common.grade = extra.grade
  const onFail = {}
  if (typeof extra.code === 'string' && extra.code) onFail.code = extra.code.slice(0, 40)
  if (VIEW_TYPE_NAMES.includes(extra.viewType)) onFail.viewType = extra.viewType
  const out = []
  for (const c of checks || []) {
    const name = table[c.check]
    if (!name) continue
    out.push({ gate, check: name, result: c.ok ? 'pass' : 'fail', ...common, ...(c.ok ? {} : onFail) })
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

    /* 접수. 반환: { problemHash, cache, artifacts, jobId, runId }. artifacts 는 단계별 산출물 봉투 목록(최신 버전부터) */
    async intake({ statement, samples, cid = null }) {
      const d = await call('post', '/problems', { statement, samples: toWireSamples(samples), cid })
      return { problemHash: d.problemHash, cache: d.cache || 'miss', artifacts: d.artifacts || {}, jobId: d.jobId || null, runId: d.runId || null }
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
      const d = await call('post', `/problems/${hash}/stages/${stage}`, b)
      return { runId: d.runId || null, jobs: Array.isArray(d.jobs) ? d.jobs : [] }
    },

    /* 작업 조회. 반환: { status, task, data, artifact, error }. artifact 는 { stage, ver, data, ... } 봉투 */
    async getJob(jobId) {
      const d = await call('get', `/jobs/${jobId}`)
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
      const body = {}
      if (gates && gates.length) body.gates = plainSignals ? strip(gates.slice(0, 50)) : gates.slice(0, 50)
      if (replay) body.replay = replay
      if (!body.gates && !body.replay) return
      try {
        await call('post', `/problems/${hash}/signals`, body)
      } catch (e) {
        const extended = body.gates && body.gates.some((g) => SIGNAL_EXTRA_KEYS.some((k) => k in g))
        if (!extended || !isLegacyReject(e)) throw e
        plainSignals = true
        await call('post', `/problems/${hash}/signals`, { ...body, gates: strip(body.gates) })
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
const POLL_SOFT_FAILS = 3

/* 작업이 끝날 때까지 intervalMs 간격으로 조회한다. 반환: 끝난 작업(status done 또는 failed).
   연결 실패, 5xx, 조회 한도(429)는 연속 POLL_SOFT_FAILS 회까지 다시 조회하고, deadlineMs 를 넘기면 JOB_TIMEOUT 으로 끝낸다 */
export async function pollJob(api, jobId, { intervalMs = 1500, isCancelled = () => false, sleep = defaultSleep, deadlineMs = JOB_DEADLINE_MS, now = Date.now } = {}) {
  const until = now() + deadlineMs
  let soft = 0
  for (;;) {
    if (isCancelled()) throw new AiApiError(0, 'CANCELLED', 'cancelled')
    let job = null
    try {
      job = await api.getJob(jobId)
      soft = 0
    } catch (e) {
      const retryable = e instanceof AiApiError && (e.status === 0 || e.status >= 500 || e.status === 429)
      if (!retryable || ++soft > POLL_SOFT_FAILS) throw e
      await sleep(Math.max(intervalMs, (e.retryAfterSec || 0) * 1000))
    }
    if (job && (job.status === 'done' || job.status === 'failed')) return job
    if (now() > until) throw new AiApiError(0, 'JOB_TIMEOUT', 'job did not finish in time')
    if (job) await sleep(intervalMs)
  }
}

function defaultSleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

let defaultApi = null
export function aiApi() {
  if (!defaultApi) defaultApi = createAiApi()
  return defaultApi
}
