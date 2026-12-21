import { describe, it, expect } from 'vitest'
import { createAiApi, pollJob, gateSignals, AiApiError, usableArtifacts } from '../aiApi.js'
import { setCustomSetting } from '../../lib/customSetting.js'

function recorder(responses) {
  const calls = []
  const reply = (method, url, body) => {
    calls.push({ method, url, body })
    const r = responses[`${method} ${url}`]
    if (r instanceof Error) return Promise.reject(r)
    return Promise.resolve(typeof r === 'function' ? r() : r)
  }
  return { calls, http: { get: (url) => reply('get', url), post: (url, body) => reply('post', url, body) } }
}

const H = 'a'.repeat(64)

describe('aiApi', () => {
  it('reads the remaining new problems with the cid in the query', async () => {
    const cid = '11111111-1111-4111-8111-111111111111'
    const { calls, http } = recorder({
      [`get /quota?cid=${cid}`]: { status: 200, data: { newProblem: { remaining: 2, limit: 3, resetInSec: 100 } } },
      'get /quota': { status: 200, data: {} },
    })
    const api = createAiApi({ http })
    expect(await api.getQuota(cid)).toEqual({ remaining: 2, limit: 3, resetInSec: 100 })
    expect(calls[0].url).toBe(`/quota?cid=${cid}`)
    expect((await api.getQuota().catch((e) => e)).code).toBe('BAD_RESPONSE')
  })

  it('sends samples as { in, out } and reads intake, stage, job responses', async () => {
    let n = 0
    const { calls, http } = recorder({
      'post /problems': { status: 202, data: { problemHash: H, cache: 'miss', artifacts: {}, jobId: 'j1', runId: 'r1' } },
      [`post /problems/${H}/stages/solve`]: { status: 202, data: { runId: 'r1', jobs: [{ jobId: 'j2', task: 'solution', model: 'm' }] } },
      'get /jobs/j2?waitMs=8000': () => ({ status: 200, data: n++ ? { jobId: 'j2', task: 'solution', status: 'done', result: { data: null, artifact: { stage: 'solution', ver: 2, data: { code: 'x' } } }, error: null } : { jobId: 'j2', status: 'running', result: null, error: null } }),
    })
    const api = createAiApi({ http })
    const r = await api.intake({ statement: 's', samples: [{ input: '1', output: '2' }] })
    expect(calls[0].body).toEqual({ statement: 's', samples: [{ in: '1', out: '2' }], cid: null })
    await api.intake({ statement: 's', samples: [{ input: '1', output: '2' }], turnstileToken: 'tok' })
    expect(calls[1].body.turnstileToken).toBe('tok')
    expect(r).toEqual({ problemHash: H, cache: 'miss', artifacts: {}, jobId: 'j1', runId: 'r1' })
    expect(await api.requestStage(H, 'solve', { runId: 'r1', mode: 'first' })).toEqual({ runId: 'r1', jobs: [{ jobId: 'j2', task: 'solution', model: 'm' }] })
    const job = await pollJob(api, 'j2', { sleep: () => Promise.resolve() })
    expect(job).toEqual({ status: 'done', task: 'solution', data: null, artifact: { stage: 'solution', ver: 2, data: { code: 'x' } }, error: null })
  })

  it('polls with waitMs and sleeps only the part of the interval the request did not use', async () => {
    const seen = []
    const slept = []
    let t = 0
    let n = 0
    const api = { getJob: async (id, o) => { seen.push(o); t += n === 0 ? 100 : 2000; return { status: n++ < 2 ? 'running' : 'done' } } }
    const job = await pollJob(api, 'j', { intervalMs: 700, now: () => t, sleep: async (ms) => { slept.push(ms) } })
    expect(job.status).toBe('done')
    expect(seen).toEqual([{ waitMs: 8000 }, { waitMs: 8000 }, { waitMs: 8000 }])
    // first poll returned after 100ms (a server that ignores waitMs), the second was held 2000ms
    expect(slept).toEqual([600])
    const { calls, http } = recorder({ 'get /jobs/j9?waitMs=8000': { status: 200, data: { status: 'done', result: null } } })
    await pollJob(createAiApi({ http }), 'j9')
    expect(calls[0].url).toBe('/jobs/j9?waitMs=8000')
  })

  it('sends custom only on kit instrument requests when the custom setting is on', async () => {
    const { calls, http } = recorder({ [`post /problems/${H}/stages/instrument`]: { status: 202, data: { runId: 'r1', jobs: [] } } })
    const api = createAiApi({ http })
    await api.requestStage(H, 'instrument', { runId: 'r1', mode: 'first', format: 'kit' })
    expect(calls[0].body.custom).toBeUndefined()
    setCustomSetting('on')
    try {
      await api.requestStage(H, 'instrument', { runId: 'r1', mode: 'first', format: 'kit' })
      await api.requestStage(H, 'instrument', { runId: 'r1', mode: 'first' })
    } finally {
      setCustomSetting(null)
    }
    expect(calls[1].body.custom).toBe(true)
    expect(calls[2].body.custom).toBeUndefined()
  })

  it('drops cached compositions that use custom components unless the custom setting is on', () => {
    const withCustom = { ver: 2, data: { scene: [], custom: [{ name: 'b', code: 'return []', why: '' }] } }
    const plain = { ver: 1, data: { scene: [], custom: [] } }
    const arts = { plan: [{ ver: 1 }], composition: [withCustom, plain] }
    expect(usableArtifacts(arts, false)).toEqual({ plan: [{ ver: 1 }], composition: [plain] })
    expect(usableArtifacts(arts, true)).toBe(arts)
    expect(usableArtifacts({ plan: [] }, false)).toEqual({ plan: [] })
  })

  it('turns a fetch refusal into { ok: false } and an HTTP error into AiApiError', async () => {
    const err = Object.assign(new Error('x'), { response: { status: 429, data: { error: 'RATE_LIMITED', reason: 'slow down' }, headers: { 'retry-after': '30' } } })
    const { http } = recorder({
      'post /fetch': Object.assign(new Error('x'), { response: { status: 422, data: { error: 'UNSUPPORTED_SITE', reason: 'no' } } }),
      'post /problems': err,
    })
    const api = createAiApi({ http })
    expect(await api.fetchProblem('https://example.com/1')).toEqual({ ok: false, error: 'UNSUPPORTED_SITE', reason: 'no' })
    const e = await api.intake({ statement: 's', samples: [] }).catch((x) => x)
    expect(e).toBeInstanceOf(AiApiError)
    expect([e.status, e.code, e.retryAfterSec]).toEqual([429, 'RATE_LIMITED', 30])
  })

  it('sends feedback with all four context keys and maps gate checks to signal names', async () => {
    const { calls, http } = recorder({ [`post /problems/${H}/feedback`]: { status: 204, data: '' } })
    await createAiApi({ http }).sendFeedback(H, { kinds: ['misread', 'nope'], text: ' ', context: { sample: 1 } })
    expect(calls[0].body).toEqual({ kinds: ['misread'], context: { sample: 1, frame: null, viewTypes: null, grade: null } })
    expect(gateSignals('B', [{ check: 'examples', ok: true }, { check: 'instrumentable', ok: false }, { check: 'other', ok: true }]))
      .toEqual([{ gate: 'B', check: 'sampleMatch', result: 'pass' }, { gate: 'B', check: 'form', result: 'fail' }])
  })

  it('drops replay quality checks once a server rejects their names, keeping the other signal fields', async () => {
    const rejectNew = (body) => {
      if (body.gates.some((g) => g.check === 'stalePointer')) {
        throw Object.assign(new Error('x'), { response: { status: 400, data: { error: 'INVALID_REQUEST', reason: 'body/gates/1/check must be equal to one of the allowed values' }, headers: {} } })
      }
      return { status: 204, data: '' }
    }
    const calls = []
    const http = { get: () => Promise.resolve({}), post: (url, body) => { calls.push(body); return Promise.resolve(rejectNew(body)) } }
    const api = createAiApi({ http })
    const gates = gateSignals('C', [{ check: 'outputSame', ok: true }, { check: 'stalePointer', ok: false }], { attempt: 1, code: 'POINTER_STALE' })
    expect(gates.map((g) => g.check)).toEqual(['outputSame', 'stalePointer'])
    await api.sendSignals(H, { gates })
    expect(calls.map((b) => b.gates.map((g) => g.check))).toEqual([['outputSame', 'stalePointer'], ['outputSame']])
    expect(calls[1].gates[0]).toMatchObject({ attempt: 1 })
    await api.sendSignals(H, { gates })
    expect(calls[2].gates.map((g) => g.check)).toEqual(['outputSame'])
  })

  it('adds the judged artifact stage and version to gate signals, stress for both solution and brute', () => {
    const subjects = [{ stage: 'solution', ver: 3 }, { stage: 'brute', ver: 2, checks: ['stress'] }]
    expect(gateSignals('B', [{ check: 'examples', ok: true }, { check: 'stress', ok: false }], { subjects })).toEqual([
      { gate: 'B', check: 'sampleMatch', result: 'pass', stage: 'solution', ver: 3 },
      { gate: 'B', check: 'stress', result: 'fail', stage: 'solution', ver: 3 },
      { gate: 'B', check: 'stress', result: 'fail', stage: 'brute', ver: 2 },
    ])
    // 버전을 모르는 산출물은 stage·ver 없이 보낸다
    expect(gateSignals('A', [{ check: 'schema', ok: true }], { subjects: [{ stage: 'ir', ver: undefined }] }))
      .toEqual([{ gate: 'A', check: 'schema', result: 'pass' }])
  })
})
