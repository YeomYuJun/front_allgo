import { describe, it, expect } from 'vitest'
import { createAiApi, pollJob, gateSignals, AiApiError } from '../aiApi.js'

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
      'get /jobs/j2': () => ({ status: 200, data: n++ ? { jobId: 'j2', task: 'solution', status: 'done', result: { data: null, artifact: { stage: 'solution', ver: 2, data: { code: 'x' } } }, error: null } : { jobId: 'j2', status: 'running', result: null, error: null } }),
    })
    const api = createAiApi({ http })
    const r = await api.intake({ statement: 's', samples: [{ input: '1', output: '2' }] })
    expect(calls[0].body).toEqual({ statement: 's', samples: [{ in: '1', out: '2' }], cid: null })
    expect(r).toEqual({ problemHash: H, cache: 'miss', artifacts: {}, jobId: 'j1', runId: 'r1' })
    expect(await api.requestStage(H, 'solve', { runId: 'r1', mode: 'first' })).toEqual({ runId: 'r1', jobs: [{ jobId: 'j2', task: 'solution', model: 'm' }] })
    const job = await pollJob(api, 'j2', { sleep: () => Promise.resolve() })
    expect(job).toEqual({ status: 'done', task: 'solution', data: null, artifact: { stage: 'solution', ver: 2, data: { code: 'x' } }, error: null })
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
})
