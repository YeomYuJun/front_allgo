import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { replayInputOf, passRows, rendererStats, metricSummary, kitCompositionOf, kitRequiredOf, readAuditLines, auditIndex, gapsOf, processHtml, irOf, claimsHtml, claimsLine } from '../../../scripts/ai-replay.mjs'

const PROBLEM = { id: 'x', samples: [{ input: '1\n', output: '1\n' }] }
const ins = (n) => ({ insertions: [{ afterLine: n, call: `__t.set('v', 'a', ${n})` }] })

function row({ viz = false, versions = { insertions: 1 }, trail = [], solution = { code: 'main' } } = {}) {
  return {
    id: 'x',
    judge: { pass: true },
    result: { hash: 'h', vizSolution: viz, versions, artifacts: { solution, plan: { grade: 'FULL', views: [] } }, trail },
  }
}

describe('ai-replay input extraction', () => {
  it('uses the submitted solution and tries the live insertions version first, then the rest newest first', () => {
    const trail = [
      { kind: 'request', stage: 'instrument', jobs: [{ jobId: 'a' }] },
      { kind: 'job', jobId: 'a', status: 'done', artifact: { stage: 'insertions', ver: 1, data: ins(1) } },
      { kind: 'request', stage: 'instrument', jobs: [{ jobId: 'b' }] },
      { kind: 'job', jobId: 'b', status: 'done', artifact: { stage: 'insertions', ver: 2, data: ins(2) } },
      { kind: 'request', stage: 'instrument', jobs: [{ jobId: 'c' }] },
      { kind: 'job', jobId: 'c', status: 'done', artifact: { stage: 'insertions', ver: 3, data: ins(3) } },
    ]
    const r = replayInputOf(row({ versions: { insertions: 2 }, trail }), PROBLEM)
    expect(r.solutionCode).toBe('main')
    expect(r.insertionsList.map((x) => x.ver)).toEqual([2, 3, 1])
    expect(r.seed).toBe('h:C')
    expect(r.examples).toBe(PROBLEM.samples)
  })

  it('takes the viz solution from the trail and only insertions requested for it', () => {
    const trail = [
      { kind: 'request', stage: 'instrument', jobs: [{ jobId: 'a' }] },
      { kind: 'job', jobId: 'a', status: 'done', artifact: { stage: 'insertions', ver: 1, data: ins(1) } },
      { kind: 'job', jobId: 'v', status: 'done', artifact: { stage: 'viz-solution', ver: 1, data: { code: 'viz' } } },
      { kind: 'request', stage: 'instrument', target: 'viz-solution', jobs: [{ jobId: 'b' }] },
      { kind: 'job', jobId: 'b', status: 'done', artifact: { stage: 'insertions', ver: 2, data: ins(2) } },
    ]
    const r = replayInputOf(row({ viz: true, versions: { insertions: 2, 'viz-solution': 1 }, trail }), PROBLEM)
    expect(r.target).toBe('viz-solution')
    expect(r.solutionCode).toBe('viz')
    expect(r.insertionsList.map((x) => x.ver)).toEqual([2])
  })

  it('skips rows whose inputs are missing or truncated', () => {
    const trunc = [
      { kind: 'request', stage: 'instrument', jobs: [{ jobId: 'a' }] },
      { kind: 'job', jobId: 'a', status: 'done', artifact: { stage: 'insertions', ver: 1, data: { truncated: '{' } } },
    ]
    expect(replayInputOf(row({ trail: trunc }), PROBLEM)).toEqual({ skip: 'insertions-truncated' })
    expect(replayInputOf(row(), PROBLEM)).toEqual({ skip: 'no-insertions' })
    expect(replayInputOf(row(), null)).toEqual({ skip: 'no-problem-file' })
  })

  it('selects rows by the stored judge', () => {
    const rows = [{ ...row(), id: 'a' }, { ...row(), id: 'b', judge: { pass: false } }]
    expect(passRows(rows).map((r) => r.id)).toEqual(['a'])
  })
})

describe('ai-replay renderer metrics', () => {
  it('takes the largest metric over drawn frames and lists problems per renderer', () => {
    const stats = rendererStats({
      legacy: [{ head: 1, metrics: null }],
      kit: [{ head: 1, metrics: { outside: 0, overlaps: 2 } }, { head: 5, metrics: { outside: 1, overlaps: 0 } }],
      broken: { error: 'boom' },
    })
    expect(stats).toEqual({ legacy: { outside: null, overlaps: null }, kit: { outside: 1, overlaps: 2 }, broken: { error: 'boom' } })
    const items = [
      { id: 'a', ok: true, renderers: stats },
      { id: 'b', ok: true, renderers: { kit: { outside: 0, overlaps: 0 } } },
      { id: 'c', ok: false },
    ]
    expect(metricSummary(items, ['kit', 'broken'])).toEqual({
      kit: { errors: [], outside: ['a'], overlaps: ['a'] },
      broken: { errors: ['a'], outside: [], overlaps: [] },
    })
  })
})

describe('ai-replay kit records', () => {
  const comp = { scene: ["kit.array('a')"], insertions: [{ afterLine: 1, call: '__t.rec({ a })' }], notes: [], notShown: [], claims: [] }

  it('takes the composition from artifacts or the trail and runs without required roles', () => {
    const r = row({ versions: { composition: 2 } })
    r.result.record = 'kit'
    r.result.artifacts.composition = comp
    const input = replayInputOf(r, PROBLEM)
    expect(input).toMatchObject({ record: 'kit', solutionCode: 'main', composition: comp, required: [], seed: 'h:C', target: 'solution' })
    expect(input.insertionsList).toBeUndefined()

    r.result.artifacts.composition = null
    r.result.trail = [
      { kind: 'job', status: 'done', artifact: { stage: 'composition', ver: 1, data: { ...comp, scene: ["kit.vars(['x'])"] } } },
      { kind: 'job', status: 'done', artifact: { stage: 'composition', ver: 2, data: comp } },
    ]
    expect(kitCompositionOf(r.result)).toBe(comp)
    r.result.trail[1].artifact.data = { truncated: '{' }
    expect(replayInputOf(r, PROBLEM)).toEqual({ skip: 'no-composition' })
  })

  it('marks renderers that cannot draw kit records as not applicable', () => {
    const stats = rendererStats({ legacy: { na: true }, kit: [{ head: 1, metrics: { outside: 0, overlaps: 0 } }] })
    expect(stats.legacy).toEqual({ na: true })
    expect(metricSummary([{ id: 'p', ok: true, renderers: stats }], ['legacy', 'kit'])).toEqual({
      legacy: { errors: [], outside: [], overlaps: [] },
      kit: { errors: [], outside: [], overlaps: [] },
    })
  })
})

describe('ai-replay claims', () => {
  const IR = { vars: [{ name: 'N' }], input: [{ line: ['N'] }] }

  it('takes the IR from artifacts or the trail for kit rows', () => {
    expect(irOf({ artifacts: { ir: IR } })).toBe(IR)
    const old = { ...IR, vars: [] }
    const trail = [
      { kind: 'job', artifact: { stage: 'ir', ver: 1, data: old } },
      { kind: 'job', artifact: { stage: 'ir', ver: 2, data: IR } },
    ]
    expect(irOf({ artifacts: { ir: { truncated: '{' } }, versions: { ir: 1 }, trail })).toBe(old)
    expect(irOf({ artifacts: {}, versions: {}, trail })).toBe(IR)
    expect(irOf({ artifacts: {}, trail: [] })).toBeNull()

    const r = row({ versions: { composition: 1 } })
    r.result.record = 'kit'
    r.result.artifacts.composition = { scene: ["kit.array('a')"], insertions: [], notes: [], notShown: [], claims: [] }
    expect(replayInputOf(r, PROBLEM).ir).toBeNull()
    r.result.artifacts.ir = IR
    expect(replayInputOf(r, PROBLEM).ir).toBe(IR)
  })

  it('reports kept and dropped claims, and an empty list without error', () => {
    const claims = {
      kept: [{ index: 0, expr: 'sum === pre[i]', text: 'prefix', checked: 7 }],
      dropped: [
        { index: 1, expr: 'sum > 0', text: 'positive', reason: 'false', detail: { first: { run: 4, frame: 2, line: 7 }, error: null } },
        { index: 2, expr: 'x = 1', text: 'bad', reason: 'invalid', detail: { code: 'CLAIM_IMPURE', message: 'assignment' } },
      ],
      inputs: { examples: 2, random: 30 },
    }
    const html = claimsHtml(claims)
    expect(html).toContain('sum === pre[i]')
    expect(html).toContain('입력 4 프레임 2 줄 7')
    expect(html).toContain('CLAIM_IMPURE')
    expect(claimsLine(claims)).toBe('불변식 남음 1, 버림 2 (예제 2, 무작위 30)')
    expect(claimsHtml(null)).toContain('기록 없음')
    expect(claimsLine(null)).toBe('')
    expect(claimsHtml({ kept: [], dropped: [], inputs: {} })).toContain('예제 0개, 무작위 0개')
  })
})

describe('ai-replay required roles', () => {
  it('reads required from the composition job in the trail and falls back to an empty list', () => {
    const roles = [{ role: 'main', types: ['array2d'] }]
    const res = (job) => ({ versions: { composition: 2 }, trail: [job] })
    expect(kitRequiredOf(res({ kind: 'job', artifact: { stage: 'composition', ver: 2, data: {}, required: roles } }))).toBe(roles)
    expect(kitRequiredOf(res({ kind: 'job', required: roles, artifact: { stage: 'composition', ver: 2, data: {} } }))).toBe(roles)
    expect(kitRequiredOf(res({ kind: 'job', artifact: { stage: 'composition', ver: 2, data: {} } }))).toBeNull()

    const comp = { scene: ["kit.grid('g')"], insertions: [], notes: [], notShown: [], claims: [] }
    const r = row({ versions: { composition: 1 } })
    r.result.record = 'kit'
    r.result.artifacts.composition = comp
    r.result.trail = [{ kind: 'job', artifact: { stage: 'composition', ver: 1, data: comp, required: roles } }]
    expect(replayInputOf(r, PROBLEM)).toMatchObject({ required: roles, requiredFound: true })
    r.result.trail = []
    expect(replayInputOf(r, PROBLEM)).toMatchObject({ required: [], requiredFound: false })
  })
})

describe('ai-replay process report', () => {
  const comp = (ver, extra = {}) => ({ scene: ["kit.grid('g')"], insertions: [{ afterLine: 3, call: '__t.rec({ g })' }], notes: [], notShown: [], claims: [], ...extra })
  const kitRow = () => ({
    id: 'p1',
    judge: { pass: false, reason: 'grade.PARTIAL<FULL' },
    cost: { pipeline: { usd: 0.03, calls: [{ task: 'compose', model: 'm', inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, usd: 0.03 }] } },
    result: {
      hash: 'h', phase: 'done', grade: 'PARTIAL', record: 'kit', versions: { composition: 2 },
      gates: { A: { ok: true, checks: [] }, B: { ok: true, checks: [] }, C: { ok: true, checks: [] } },
      artifacts: { composition: comp(2, { gaps: [{ state: 'visited set', why: 'no set component', closest: 'map' }] }) },
      trail: [
        { kind: 'request', stage: 'instrument', mode: 'first', format: 'kit', jobs: [{ jobId: 'j1' }] },
        { kind: 'job', jobId: 'j1', task: 'compose', status: 'done', ms: 10, artifact: { stage: 'composition', ver: 1, model: 'm', data: comp(1, { gaps: [{ state: 'heap order', why: 'x', closest: 'tree' }], rationale: [{ line: 0, text: 'main grid' }] }), required: [{ role: 'main', types: ['array2d'] }] } },
        { kind: 'request', stage: 'instrument', mode: 'repair', format: 'kit', failure: { kind: 'sceneForm', detail: 'SCENE_REF' }, jobs: [{ jobId: 'j2' }] },
        { kind: 'job', jobId: 'j2', task: 'composeRepair', status: 'done', artifact: { stage: 'composition', ver: 2, model: 'm', data: comp(2, { gaps: [{ state: 'visited set', why: 'no set component', closest: 'map' }] }) } },
        { kind: 'apiError', method: 'getJob', status: 0, code: 'NETWORK' },
      ],
    },
  })

  it('collects gaps from every composition without duplicates', () => {
    expect(gapsOf(kitRow())).toEqual([
      { ver: 1, state: 'heap order', why: 'x', closest: 'tree' },
      { ver: 2, state: 'visited set', why: 'no set component', closest: 'map' },
    ])
    expect(gapsOf({ result: { trail: [], artifacts: {} } })).toEqual([])
  })

  it('reads audit logs of the config folder and indexes them by job and hash', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agm-replay-'))
    mkdirSync(path.join(dir, 'routing_x.yml', 'logs'), { recursive: true })
    const lines = [
      { event: 'stage', jobId: 'j1', hash: 'h', inputTokens: 100, outputTokens: 20, costUsd: 0.01 },
      { event: 'prompt', jobId: 'j1', task: 'compose', blocks: [{ name: 'guide', bytes: 1200, cached: true }], categories: ['grid-search'], user: 'problem text' },
      { event: 'prompt', jobId: 'j1', task: 'planFix', blocks: [{ name: 'plan', bytes: 300, cached: false }], categories: ['grid-search'], user: 'fix' },
      { event: 'prompt', jobId: null, hash: 'h', task: 'screen', blocks: [{ name: '_common', bytes: 50, cached: false }], categories: [], user: 'is it a problem' },
      { event: 'signals', hash: 'h', gates: [{ gate: 'C', check: 'sceneForm', result: 'fail', stage: 'composition', ver: 1, attempt: 0, code: 'SCENE_REF' }] },
    ]
    writeFileSync(path.join(dir, 'routing_x.yml', 'logs', 'ai-audit-2026-12-04.jsonl'), lines.map((x) => JSON.stringify(x)).join('\n') + '\n{broken')
    const audit = auditIndex(readAuditLines(dir, 'routing:x.yml'))
    expect(audit.stageByJob.get('j1').costUsd).toBe(0.01)
    expect(audit.promptByJob.get('j1').map((p) => p.categories)).toEqual([['grid-search'], ['grid-search']])
    expect(audit.promptByHash.get('h')[0].task).toBe('screen')
    expect(audit.signalsByHash.get('h')).toHaveLength(1)
    expect(readAuditLines(dir, 'missing')).toEqual([])

    const html = processHtml(kitRow(), { audit, item: null })
    expect(html).toContain('요청 instrument / repair / kit')
    expect(html).toContain('수정 요청에 넣은 실패: <b>sceneForm</b>')
    expect(html).toContain('grid-search')
    expect(html).toContain('guide')
    expect(html).toContain('(planFix, -)')
    expect(html).toContain('is it a problem')
    expect(html).toContain('main grid')
    expect(html).toContain('visited set')
    expect(html).toContain('API 거절 getJob: 0 NETWORK')
    expect(html).toContain('SCENE_REF')
    expect(html).toContain('합계 $0.0300')
    // 두 번째 작업은 입력 기록과 근거가 없다
    expect(html.split('입력: 기록 없음').length - 1).toBe(1)
    expect(html).toContain('재실행하지 않았다')
  })
})
