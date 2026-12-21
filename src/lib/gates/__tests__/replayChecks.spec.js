import { describe, it, expect } from 'vitest'
import {
  resolveReplayGates, parseReplayGates, setReplayGates, answerCheck, deadSites, runReplayChecks, REPLAY_CHECK_NAMES,
} from '../replayChecks.js'
import { useAiPipeline, softAccepted } from '../../../composables/useAiPipeline.js'
import { createAiApi } from '../../../services/aiApi.js'
import { createFakeAiHttp, DEMO } from '../../../services/aiFake.js'
import { fakeRun } from './fakeSandbox.js'

const value = (line, name, text) => ({ key: `${line}:value:${name}`, src: { name }, text: String(text) })
const cell = (line, i, text) => ({ key: `${line}:cell:${i}`, src: { at: i }, text: String(text) })

describe('replay gate setting', () => {
  it('reads off, all and comma lists and drops unknown names', () => {
    expect(parseReplayGates('off')).toEqual([])
    expect(parseReplayGates('all')).toEqual(REPLAY_CHECK_NAMES)
    expect(parseReplayGates('stale, answer,bogus')).toEqual(['answer', 'stale'])
    expect(parseReplayGates('bogus')).toBeNull()
    expect(parseReplayGates(['dead'])).toEqual(['dead'])
  })

  it('takes the option, then the harness override, then the dev query, then the env value, and is off by default', () => {
    expect(resolveReplayGates({})).toEqual([])
    expect(resolveReplayGates({ explicit: 'dead', search: '?gates=all', envValue: 'all', dev: true })).toEqual(['dead'])
    expect(resolveReplayGates({ search: '?gates=answer', envValue: 'all', dev: true })).toEqual(['answer'])
    expect(resolveReplayGates({ search: '?gates=answer', envValue: 'stale', dev: false })).toEqual(['stale'])
    setReplayGates('place')
    try {
      expect(resolveReplayGates({ search: '?gates=answer', dev: true })).toEqual(['place'])
    } finally {
      setReplayGates(null)
    }
  })
})

describe('answerCheck', () => {
  const run = (expected, scenes, counters) => {
    const a = answerCheck(expected, counters)
    scenes.forEach((s, k) => a.step(k, s))
    return a.done()
  }

  it('looks for the last token of a one line output in the last scene only', () => {
    expect(run('7', [[value(0, 'ans', 7)], [value(0, 'ans', 3)]])).toMatchObject({ ok: false, missing: ['7'] })
    expect(run('7', [[], [value(0, 'ans', 7)]])).toMatchObject({ ok: true })
  })

  it('does not count a loop counter as the answer', () => {
    expect(run('5', [[value(0, 'i', 5)]], new Set(['i']))).toMatchObject({ ok: false })
  })

  it('needs every line answer of a many line output in some scene', () => {
    const scenes = [[value(0, 'r', 'YES')], [value(0, 'r', 0)], [value(0, 'r', 'NO')]]
    expect(run('YES\nNO', scenes)).toMatchObject({ ok: true, lines: 2 })
    expect(run('YES\nNO', scenes.slice(0, 2))).toMatchObject({ ok: false, missing: ['NO'] })
  })

  it('skips outputs over the token limit and outputs with no number or word', () => {
    expect(run(Array.from({ length: 21 }, (_, i) => i).join(' '), [[]])).toBeNull()
    expect(run('..#\n#..', [[cell(0, 0, '.')]])).toBeNull()
  })
})

describe('deadSites', () => {
  const code = ['let s = 0', 'for (let i = 0; i < 3; i++) {', '  s += i', '  s = s', '}'].join('\n')
  const ins = [{ afterLine: 3, call: '__t.rec({ s, i })' }, { afterLine: 4, call: '__t.rec({ s })' }]
  const env = (lines) => ({ meta: { sample: 0 }, frames: lines.map((line) => ({ op: 'rec', args: { set: { s: 1 } }, line })) })

  it('reports a loop insertion with no frame in any envelope while another one in the loop has frames', () => {
    expect(deadSites({ code, insertions: ins, envelopes: [env([3, 3])], kit: true })).toEqual([{ line: 4, calls: ['__t.rec({ s })'], loop: 2, top: 2 }])
    expect(deadSites({ code, insertions: ins, envelopes: [env([3, 3]), env([4])], kit: true })).toEqual([])
  })
})

describe('runReplayChecks', () => {
  it('passes placement violations through as recordPlacement and reports only the checks that are on', () => {
    const v = { code: 'WRITE_UNRECORDED', message: 'm', index: null, afterLine: null, name: 's', writeLine: 3 }
    const r = runReplayChecks({ checks: ['place'], code: 'let s = 0', insertions: [], envelopes: [{ meta: { sample: 0 }, frames: [] }], placement: [v] })
    expect(r.checks).toEqual([{ check: 'recordPlacement', ok: false, detail: [{ ...v, check: 'recordPlacement' }] }])
    expect(runReplayChecks({ checks: [], envelopes: [{ meta: {}, frames: [] }] })).toEqual({ checks: [], violations: [] })
  })

  it('keeps the failed checks and a replay-quality warning when a soft failure is accepted', () => {
    const g = softAccepted({ ok: false, failed: 'stalePointer', soft: true, repair: {}, warnings: [], checks: [{ check: 'outputSame', ok: true }, { check: 'stalePointer', ok: false }] })
    expect([g.ok, g.failed, g.repair]).toEqual([true, null, null])
    expect(g.warnings).toEqual([{ kind: 'replay-quality', checks: ['stalePointer'] }])
  })
})

describe('replay gates in the pipeline with the fake server', () => {
  // stale: 포인터 i 가 반복 전 자리에 남는 삽입을 수정해도 그대로 돌려준다. stalefix 는 수정본이 정상, stalebad 는 수정본이 뷰 일치 검사에 걸린다
  async function runWith(scenario, replayGates) {
    const bodies = []
    const http = createFakeAiHttp({ scenario, delayMs: 0 })
    const wrapped = {
      get: (url) => http.get(url),
      post(url, body) {
        const m = /\/stages\/(\w+)$/.exec(url)
        if (m) bodies.push({ stage: m[1], ...body })
        if (/\/signals$/.test(url)) bodies.push({ stage: 'signals', ...body })
        return http.post(url, body)
      },
    }
    const p = useAiPipeline({ api: createAiApi({ http: wrapped }), runner: { run: fakeRun, dispose() {} }, pollMs: 0, replayGates })
    await p.start({ statement: DEMO.statement, samples: DEMO.samples })
    const modes = bodies.filter((b) => b.stage === 'instrument').map((b) => b.mode)
    const replay = p.state.warnings.filter((w) => w.kind === 'replay-quality')
    return { p, modes, replay, bodies }
  }

  it('does not run the checks when the setting is off', async () => {
    const { p, modes } = await runWith('stale', 'off')
    expect([p.state.phase, p.state.grade, modes]).toEqual(['done', 'FULL', ['first']])
    expect(p.state.gates.C.checks.some((c) => c.check === 'stalePointer')).toBe(false)
  }, 30000)

  it('sends the stale pointer to repair and takes the fixed insertions', async () => {
    const { p, modes, replay, bodies } = await runWith('stalefix', 'all')
    expect([p.state.phase, p.state.grade, p.state.repairs.instrument, replay]).toEqual(['done', 'FULL', 1, []])
    expect(modes).toEqual(['first', 'repair'])
    const repair = bodies.find((b) => b.stage === 'instrument' && b.mode === 'repair')
    expect(repair.failure.kind).toBe('stalePointer')
    expect(JSON.parse(repair.failure.detail)[0]).toMatchObject({ code: 'POINTER_STALE', name: 'i', sample: 1 })
    const sig = bodies.filter((b) => b.stage === 'signals' && b.gates).flatMap((b) => b.gates).filter((g) => g.check === 'stalePointer')
    expect(sig.map((g) => g.result)).toEqual(['fail', 'pass'])
  }, 30000)

  it('accepts the last insertions that passed every other check after the repair limit, without escalation', async () => {
    const { p, modes, replay } = await runWith('stale', 'all')
    expect([p.state.phase, p.state.grade, p.state.escalated, p.state.downgraded]).toEqual(['done', 'FULL', false, false])
    expect(modes).toEqual(['first', 'repair', 'repair'])
    expect(replay).toEqual([{ kind: 'replay-quality', checks: ['stalePointer'] }])
    expect(p.state.gates.C.ok).toBe(true)
    expect(p.state.envelopes).toHaveLength(3)
    expect(p.state.versions.insertions).toBe(3)
  }, 30000)

  it('goes back to the earlier insertions when the repair fails another check', async () => {
    const { p, modes, replay } = await runWith('stalebad', 'all')
    expect([p.state.phase, p.state.grade, modes]).toEqual(['done', 'FULL', ['first', 'repair']])
    expect(replay).toEqual([{ kind: 'replay-quality', checks: ['stalePointer'] }])
    expect(p.state.versions.insertions).toBe(1)
    expect(p.state.insertions.some((x) => x.call === "__t.pointer('dp', 'i', 0)")).toBe(true)
  }, 30000)
})
