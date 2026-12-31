import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { judgeRow, passSummary, compareRuns, ledgerTotal, collectCodes, mergeCatalog, renderCatalog, trendRows, retryDelayOf, qualityOf, consistencyOf, replaySeeds, exemplarOf, loadSummary, tierOf, tierSummary, usedVizSolution, claimsText, regradeKit, metricsSummary, metricDrops, rowRender, parseSetFile, capReached, catalogProblems, scaleCompare, viewsMatchOf, checkProblem, existingProblemIds } from '../../../scripts/ai-eval.mjs'

const NO_COST = { pipeline: { usd: 0, calls: [] }, audit: { usd: 0, calls: [] } }

function result(views, extra = {}) {
  return {
    phase: 'done', grade: 'FULL', frames: [6],
    gates: { A: { ok: true }, B: { ok: true, checks: [{ check: 'stress', ok: true }] }, C: { ok: true } },
    viewStats: [{ sample: 0, frames: 6, views }],
    ...extra,
  }
}

function row(r, { id = 'x', category = 'binary-search', grade = 'FULL', views = ['array1d'] } = {}) {
  return { id, category, expected: { grade, views }, result: r, cost: NO_COST }
}

describe('ai-eval pass criteria', () => {
  it('passes when one view of the expected type changes twice even if another view of that type is static', () => {
    const r = result([
      { id: 'a', type: 'array1d', changes: 1, valueChanges: 1 },
      { id: 'lohi', type: 'array1d', changes: 5, valueChanges: 0 },
    ])
    expect(judgeRow(row(r))).toEqual({ pass: true, reason: null })
  })

  it('fails when only scalars are recorded for an array1d expectation', () => {
    const r = result([{ id: 's', type: 'scalars', changes: 9, valueChanges: 9 }])
    expect(judgeRow(row(r)).reason).toBe('views.missing.array1d')
  })

  it('needs a moving non-scalar view when expected views are empty', () => {
    const scalarsOnly = result([{ id: 's', type: 'scalars', changes: 9 }, { id: 'l', type: 'log', changes: 4 }])
    expect(judgeRow(row(scalarsOnly, { views: [] })).reason).toBe('views.noStructure')
    const withArray = result([{ id: 's', type: 'scalars', changes: 9 }, { id: 'pick', type: 'array1d', changes: 2 }])
    expect(judgeRow(row(withArray, { views: [] })).pass).toBe(true)
  })

  it('accepts any alternative in an expected view joined by |', () => {
    const arr2 = result([{ id: 'cost', type: 'array2d', changes: 5 }])
    expect(judgeRow(row(arr2, { views: ['graph|array2d'] })).pass).toBe(true)
    const none = result([{ id: 'd', type: 'array1d', changes: 5 }])
    expect(judgeRow(row(none, { views: ['graph|array2d'] })).reason).toBe('views.missing.graph|array2d')
  })

  it('leaves retired problems out of the totals', () => {
    const ok = result([{ id: 'a', type: 'array1d', changes: 3 }])
    const s = passSummary([row(ok, { id: 'r', category: 'retired' }), row(ok, { id: 'p' })])
    expect(s.total).toBe(1)
    expect(s.categories.map((c) => c.category)).toEqual(['binary-search'])
  })

  it('fails when no view of the expected type changes twice', () => {
    const r = result([{ id: 'a', type: 'array1d', changes: 1, valueChanges: 1 }])
    expect(judgeRow(row(r)).reason).toBe('views.static.array1d')
  })

  it('reports gate, grade and record failures in order', () => {
    const okViews = [{ id: 'a', type: 'array1d', changes: 3, valueChanges: 3 }]
    expect(judgeRow(row(result(okViews, { gates: { A: { ok: true }, B: { ok: false, failed: 'stress', checks: [] }, C: null } }))).reason).toBe('B.stress')
    expect(judgeRow(row(result(okViews, { grade: 'PARTIAL' }))).reason).toBe('grade.PARTIAL<FULL')
    expect(judgeRow(row(result([], { viewStats: [] }))).reason).toBe('C.noRecord')
    expect(judgeRow(row(result(okViews, { phase: 'ended', end: { kind: 'unverified' }, gates: { A: { ok: false, failed: 'schema', checks: [] } } }))).reason).toBe('A.schema')
  })

  it('counts negative problems by grade equality outside the main total', () => {
    const neg = row({ phase: 'done', grade: 'NONE', gates: {}, frames: [] }, { id: 'n', category: 'negative', grade: 'NONE', views: [] })
    const ok = row(result([{ id: 'a', type: 'array1d', changes: 3 }]), { id: 'p' })
    const s = passSummary([neg, ok])
    expect(s.total).toBe(1)
    expect(s.pass).toBe(1)
    expect(s.negative).toEqual({ n: 1, pass: 1 })
  })

  it('assigns provision tiers without changing the pass verdict', () => {
    const moved = [{ id: 'a', type: 'array1d', changes: 3 }]
    const t1 = row(result(moved, { vizSolution: false }), { id: 't1' })
    const t2 = row(result(moved, { vizSolution: true }), { id: 't2' })
    const t3 = row(result([], { grade: 'NONE', viewStats: [], frames: [] }), { id: 't3' })
    const t4 = row({ phase: 'ended', end: { kind: 'unverified' }, gates: { A: { ok: true }, B: { ok: false, failed: 'stress', checks: [] } } }, { id: 't4' })
    const t5 = row({ phase: 'ended', end: { kind: 'error' }, gates: { A: { ok: true }, B: { ok: true, checks: [] } } }, { id: 't5' })
    const neg = row({ phase: 'done', grade: 'NONE', gates: {}, frames: [] }, { id: 'n', category: 'negative', grade: 'NONE', views: [] })
    expect([t1, t2, t3, t4, t5].map((r) => tierOf(r))).toEqual([1, 2, 3, 4, 5])
    expect(judgeRow(t2)).toEqual({ pass: true, reason: null })
    const s = passSummary([t1, t2, t3, t4, t5, neg])
    expect(s.pass).toBe(2)
    expect(s.tiers).toEqual({ n: 5, counts: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 }, upTo2: 0.4, upTo3: 0.6 })
    expect(tierSummary([]).upTo2).toBe(null)
  })

  it('reads the visualization solution path from the trail of results without the vizSolution field', () => {
    const trail = [
      { kind: 'request', stage: 'plan', basedOn: { ir: 1, solution: 1 }, jobs: [{ jobId: 'p1' }] },
      { kind: 'job', jobId: 'p1', artifact: { stage: 'plan', ver: 1 } },
      { kind: 'request', stage: 'plan', basedOn: { ir: 1, solution: 1, plan: 1, 'viz-solution': 1 }, jobs: [{ jobId: 'p2' }] },
      { kind: 'job', jobId: 'p2', artifact: { stage: 'plan', ver: 2 } },
    ]
    expect(usedVizSolution({ versions: { plan: 2, 'viz-solution': 1 }, trail })).toBe(true)
    // 시각화용 풀이 경로가 실패해 원래 계획으로 돌아간 경우
    expect(usedVizSolution({ versions: { plan: 1, 'viz-solution': 1 }, trail })).toBe(false)
    expect(usedVizSolution({ versions: { plan: 1 }, trail })).toBe(false)
  })

  it('marks problems that went from pass to fail', () => {
    const good = row(result([{ id: 'a', type: 'array1d', changes: 3 }]), { id: 'p' })
    const bad = row(result([{ id: 'a', type: 'array1d', changes: 0 }]), { id: 'p' })
    expect(compareRuns([good], [bad])[0].regressed).toBe(true)
  })

  it('merges run results into the catalog, keeps earlier results and renders category and problem tables', () => {
    const problems = [
      { id: 'boj-1003', source: 'boj', url: 'https://www.acmicpc.net/problem/1003', title: 'F', category: 'dp-1d', tier: 'easy', summary: 's', expected: { grade: 'FULL', views: ['array1d'] } },
      { id: 'dp-1d-1', source: 'operator', title: 'G', category: 'dp-1d', tier: 'easy', expected: { grade: 'FULL', views: ['array1d'] } },
      { id: 'neg-1', source: 'operator', title: 'N', category: 'negative', tier: 'easy', expected: { grade: 'NONE', views: [] } },
    ]
    const pass = row(result([{ id: 'a', type: 'array1d', changes: 3 }]), { id: 'boj-1003', category: 'dp-1d' })
    const fail = row(result([{ id: 'a', type: 'array1d', changes: 0 }]), { id: 'dp-1d-1', category: 'dp-1d' })
    const c1 = mergeCatalog(null, { problems, rows: [pass, fail], run: { runId: 'r1', at: 't1' }, docSummaries: new Map([['dp-1d-1', 'from doc']]) })
    const dp = c1.categories.find((c) => c.id === 'dp-1d')
    expect(dp.main).toMatchObject({ pass: 1, total: 1, prev: null })
    expect(dp.aux).toMatchObject({ pass: 0, total: 1 })
    expect(dp.topFailure.reason).toBe('views.static.array1d')
    expect(c1.problems.find((p) => p.id === 'dp-1d-1').summary).toBe('from doc')
    const fixed = row(result([{ id: 'a', type: 'array1d', changes: 4 }]), { id: 'dp-1d-1', category: 'dp-1d' })
    const c2 = mergeCatalog(c1, { problems, rows: [fixed], run: { runId: 'r2', at: 't2' } })
    const dp2 = c2.categories.find((c) => c.id === 'dp-1d')
    expect(dp2.aux).toMatchObject({ pass: 1, prev: 0 })
    expect(c2.problems.find((p) => p.id === 'boj-1003').last.runId).toBe('r1')
    expect(c2.runs.map((r) => r.runId)).toEqual(['r1', 'r2'])
    const aux = c2.problems.find((p) => p.id === 'dp-1d-1')
    expect(aux.history.map((h) => [h.runId, h.pass])).toEqual([['r1', false], ['r2', true]])
    expect(aux.last.runId).toBe('r2')
    expect(dp2.aux.first).toMatchObject({ runId: 'r1', pass: 0, n: 1 })
    const md = renderCatalog(c2)
    expect(md).toContain('[1003](https://www.acmicpc.net/problem/1003)')
    expect(md).toContain('| neg-1 | N | 쉬움 | - | NONE | 미실행 |')
  })

  it('measures view combos, freeform use and consistency within a category', () => {
    const plan = (types, freeform = null) => ({ artifacts: { plan: { views: types.map((type, i) => ({ id: `v${i}`, type })), freeform } } })
    expect(qualityOf(plan(['array1d', 'scalars', 'array2d']))).toEqual({ combo: 'array1d+array2d', freeform: false })
    expect(qualityOf(plan(['scalars'], 'no fit'))).toEqual({ combo: '(none)', freeform: true })
    const items = ['array1d', 'array1d', 'array1d+array2d'].map((combo, i) => ({ last: { combo, freeform: i === 2 } }))
    expect(consistencyOf(items)).toEqual({ planned: 3, comboTop: 'array1d', comboSame: 2, freeform: 1 })
  })

  it('seeds replay only from verified solutions and builds exemplars from the last insertions', () => {
    const ok = {
      id: 'a',
      result: {
        hash: 'h', gates: { B: { ok: true } }, artifacts: { ir: { i: 1 }, solution: { code: 'x' }, brute: { code: 'y' }, plan: { views: [] } },
        trail: [
          { kind: 'job', status: 'done', artifact: { stage: 'solution', model: 'm1', data: {} } },
          { kind: 'job', status: 'done', artifact: { stage: 'insertions', model: 'm2', data: { insertions: [1] } } },
          { kind: 'job', status: 'done', artifact: { stage: 'insertions', model: 'm2', data: { insertions: [2] } } },
        ],
      },
    }
    const bad = { id: 'b', result: { hash: 'g', gates: { B: { ok: false } }, artifacts: {} } }
    const s = replaySeeds([ok, bad])
    expect(s.ids).toEqual(['a'])
    expect(s.skipped).toEqual(['b'])
    expect(s.seeds.map((x) => `${x.stage}:${x.model}`)).toEqual(['ir:null', 'solution:m1', 'brute:null'])
    const ex = exemplarOf(ok, { id: 'a', category: 'sorting', statement: 's' }, 'run1')
    expect(ex).toMatchObject({ source: 'aux-pass', runId: 'run1', solutionExcerpt: 'x', insertions: { insertions: [2] } })
  })

  it('summarizes call latency, upstream errors and server rejections', () => {
    const rows = [{ retries: 1, result: { trail: [{ kind: 'job', task: 'plan', ms: 1000 }, { kind: 'job', task: 'plan', ms: 3000 }, { kind: 'apiError', code: 'QUEUE_FULL', status: 429 }] } }]
    const audit = [{ event: 'stage' }, { event: 'stage' }, { event: 'stage', upstream: { status: 429 } }]
    const l = loadSummary(rows, audit)
    expect(l.tasks[0]).toMatchObject({ task: 'plan', calls: 2, p50: 3000, max: 3000 })
    expect(l.upstream429).toBe(1)
    expect(l.rejects).toEqual([['QUEUE_FULL', 1]])
    expect(l.problemRetries).toBe(1)
  })

  it('retries only runs that ended on a busy or rate limited server', () => {
    const ended = (trail) => ({ phase: 'ended', trail })
    expect(retryDelayOf(ended([{ kind: 'apiError', code: 'RUN_ACTIVE', status: 409, retryAfterSec: 3 }]))).toBe(3)
    expect(retryDelayOf(ended([{ kind: 'job', status: 'failed', error: { code: 'UPSTREAM_ERROR', retryAfterSec: 20 } }]))).toBe(20)
    expect(retryDelayOf(ended([{ kind: 'apiError', code: 'REPAIR_LIMIT', status: 429 }]))).toBe(null)
    expect(retryDelayOf({ phase: 'done', trail: [{ kind: 'apiError', code: 'RATE_LIMITED' }] })).toBe(null)
  })

  it('counts pass to fail and fail to pass against the previous run of the same problem ids', () => {
    const cat = {
      runs: [
        { runId: 'a', at: '1', set: 'x', pass: 1, judged: 2, ids: ['p', 'q'], baseline: true },
        { runId: 'b', at: '2', set: 'x', pass: 1, judged: 1, ids: ['p'] },
        { runId: 'c', at: '3', set: 'x', pass: 1, judged: 2, ids: ['q', 'p'] },
      ],
      problems: [
        { id: 'p', history: [{ runId: 'a', pass: true }, { runId: 'b', pass: true }, { runId: 'c', pass: false }] },
        { id: 'q', history: [{ runId: 'a', pass: false }, { runId: 'c', pass: true }] },
      ],
    }
    const t = trendRows(cat)
    expect(t[0]).toMatchObject({ baseline: true, regressed: null, fixed: null })
    expect(t[1]).toMatchObject({ prevRunId: 'a', regressed: 0, fixed: 0, fresh: 0 })
    // c 는 같은 세트의 바로 앞 실행 b 와 겹치는 p 만 비교하고, b 에 없던 q 는 새 문제로 센다
    expect(t[2]).toMatchObject({ prevRunId: 'b', regressed: 1, fixed: 0, fresh: 1, common: 1, passSame: 0 })
  })

  it('counts runs that repeat the pass result and the view combo of the previous run', () => {
    const cat = {
      runs: [{ runId: 'a', at: '1', set: 'x', ids: ['p', 'q', 'r'] }, { runId: 'b', at: '2', set: 'x', ids: ['p', 'q', 'r'] }],
      problems: [
        { id: 'p', history: [{ runId: 'a', pass: true, combo: 'array1d' }, { runId: 'b', pass: true, combo: 'array1d' }] },
        { id: 'q', history: [{ runId: 'a', pass: true, combo: 'array2d' }, { runId: 'b', pass: false, combo: 'array1d' }] },
        { id: 'r', history: [{ runId: 'a', pass: false, combo: null }, { runId: 'b', pass: false, combo: 'graph' }] },
      ],
    }
    expect(trendRows(cat)[1]).toMatchObject({ common: 3, passSame: 2, comboPairs: 2, comboSame: 1 })
  })

  it('sums the amount column of the spend ledger and collects violation codes', () => {
    const text = '| 시각 | 명령 | 문제 수 | 금액 | 누계 |\n|---|---|---|---|---|\n| t1 | `a` | 2 | $0.5000 | $0.5000 |\r\n| t2 | `b` | 3 | $1.2500 | $1.7500 |\n'
    expect(ledgerTotal(text)).toBeCloseTo(1.75)
    expect(collectCodes([{ code: 'BAD_VERB' }, '{"code":"SYNC_MISMATCH"}', { code: 'lower' }])).toEqual(['BAD_VERB', 'SYNC_MISMATCH'])
  })
})

describe('claimsText', () => {
  it('shows kept and dropped claim counts, or - without claims', () => {
    expect(claimsText({ claims: { kept: [{}], dropped: [{}, {}], inputs: {} } })).toBe('1/2')
    expect(claimsText({ claims: null })).toBe('-')
    expect(claimsText(null)).toBe('-')
  })
})

describe('regradeKit', () => {
  const res = (notShown, over = {}) => ({
    record: 'kit', phase: 'done', grade: 'PARTIAL', reasons: ['VOCAB'], notShown,
    artifacts: { solution: { code: ['const dist = []', 'let head = 0', 'dist.push(head)'].join(String.fromCharCode(10)) }, composition: { notShown, gaps: [] } }, ...over,
  })

  it('recomputes the kit grade from the composition notShown and the solution code', () => {
    const r = res(['입력 파싱 과정'])
    regradeKit(r)
    expect([r.grade, r.reasons, r.notShown, r.notShownIgnored, r.gradeBefore]).toEqual(['FULL', [], [], ['입력 파싱 과정'], 'PARTIAL'])
    const k = res(['입력 파싱 과정', 'dist 배열'])
    regradeKit(k)
    expect([k.grade, k.reasons, k.notShown, k.gradeBefore]).toEqual(['PARTIAL', ['VOCAB'], ['dist 배열'], undefined])
  })

  it('leaves verbs rows and unfinished rows alone', () => {
    const v = res(['입력 파싱 과정'], { record: 'verbs' })
    regradeKit(v)
    expect(v.grade).toBe('PARTIAL')
    const e = res(['입력 파싱 과정'], { phase: 'ended', grade: null })
    regradeKit(e)
    expect(e.grade).toBeNull()
  })
})

describe('ai-eval metrics', () => {
  const ok = () => result([{ id: 'a', type: 'array1d', changes: 3, valueChanges: 3 }], { ms: 4000 })
  it('counts five metrics over the same denominator and keeps unjudged rows in it', () => {
    const a = { ...row(ok(), { id: 'a' }), quality: { pass: true, why: [], kinds: [], answer: true } }
    a.render = rowRender(a, a.quality, { error: null, outside: 0, overlaps: 0 })
    const b = { ...row(ok(), { id: 'b' }), quality: { pass: false, why: ['stale'], kinds: ['stale', 'cramped'], answer: null } }
    b.render = rowRender(b, b.quality, { error: null, outside: 0, overlaps: 1 })
    const c = { ...row(result([], { phase: 'ended' }), { id: 'c' }), quality: { pass: false, why: ['not-pass'], kinds: [], answer: null } }
    c.render = rowRender(c, c.quality, null)
    const d = { ...row(ok(), { id: 'd' }), quality: { pass: true, why: [], kinds: [], answer: false } }
    d.render = rowRender(d, d.quality, null)
    const m = metricsSummary([a, b, c, d, row(ok(), { id: 'n', category: 'negative', grade: 'NONE', views: [] })])
    expect(m.n).toBe(4)
    expect(m.generation).toEqual({ pass: 3, rate: 0.75 })
    expect(m.render).toMatchObject({ pass: 1, judged: 2, unknown: 1, rate: 0.25 })
    expect(m.render.why).toEqual([['overlaps', 1], ['cramped', 1]])
    expect(m.quality).toMatchObject({ pass: 2, judged: 3, unknown: 0 })
    expect(m.answer).toMatchObject({ pass: 1, judged: 2, unknown: 1, rate: 0.25 })
    expect(m.vision).toMatchObject({ pass: 0, judged: 0, unknown: 3 })
    expect(m.secPerProblem).toBe(4)
  })

  it('reports drops beyond the tolerance and skips metrics one run did not judge', () => {
    const base = { generation: { rate: 0.8 }, render: { rate: 0.6, judged: 5 }, quality: { rate: 0.5, judged: 5 }, answer: { rate: 0.4, judged: 5 } }
    const cur = { generation: { rate: 0.79 }, render: { rate: 0, judged: 0 }, quality: { rate: 0.4, judged: 5 }, answer: { rate: 0.4, judged: 5 } }
    expect(metricDrops(base, cur, 0.02)).toEqual([{ key: 'quality', before: 0.5, now: 0.4 }])
  })

  it('reads set files with ids, comments and a problem folder line', () => {
    expect(parseSetFile('# head\ndir: gold-upper\nboj-1000  # greedy\n\nboj-1001\nboj-1000\n', 'g')).toEqual({ name: 'g', ids: ['boj-1000', 'boj-1001'], dir: 'gold-upper' })
    expect(() => parseSetFile('BOJ 1000', 'g')).toThrow()
  })
})

describe('ai-eval run limits and problem folders', () => {
  it('averages the cost of the current routing config only', () => {
    // --compare 둘째 설정: 첫 설정이 $8.80 을 썼고 이번 설정은 1문제에 $0.03 을 썼다. 5문제 진행 중, 상한 $34
    expect(capReached({ spent: 8.83, spentAtStart: 8.8, finished: 1, inflight: 5, maxUsd: 34 })).toBe(false)
    // 첫 설정은 시작 금액이 0 이라 예전과 같다
    expect(capReached({ spent: 30, spentAtStart: 0, finished: 10, inflight: 2, maxUsd: 34 })).toBe(true)
    expect(capReached({ spent: 20, finished: 10, inflight: 2, maxUsd: 34 })).toBe(false)
    expect(capReached({ spent: 34, spentAtStart: 34, finished: 0, inflight: 0, maxUsd: 34 })).toBe(true)
  })

  it('reads catalog problems from --problems, not from the tool folder', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agm-cat-'))
    const p = { id: 'boj-1000', source: 'boj', url: 'https://www.acmicpc.net/problem/1000', statement: 's', samples: [{ input: '1\n', output: '1\n' }], expected: { grade: 'FULL', views: ['array1d'] }, category: 'greedy' }
    writeFileSync(path.join(dir, 'boj-1000.json'), JSON.stringify(p))
    mkdirSync(path.join(dir, 'gold-upper'))
    writeFileSync(path.join(dir, 'gold-upper', 'boj-1001.json'), JSON.stringify({ ...p, id: 'boj-1001', url: 'https://www.acmicpc.net/problem/1001' }))
    expect(catalogProblems({ problems: dir }).map((x) => x.id)).toEqual(['boj-1000'])
    expect(catalogProblems({ problems: path.join(dir, 'none') }, dir).map((x) => x.id)).toEqual(['boj-1000'])
    expect(() => catalogProblems({ problems: path.join(dir, 'none') })).toThrow(/problem folder not found/)
  })
})

describe('expected views, the other category and import duplicates', () => {
  it('passes an a|b element when one alternative was drawn and does not judge an empty list', () => {
    expect(viewsMatchOf(['array2d|array1d', 'scalars'], ['array1d', 'scalars'])).toBe(true)
    expect(viewsMatchOf(['array2d|array1d'], ['graph'])).toBe(false)
    expect(viewsMatchOf(['graph'], ['graph', 'queue'])).toBe(true)
    expect(viewsMatchOf([], ['graph'])).toBe(null)
    expect(viewsMatchOf(['graph'], null)).toBe(false)
  })

  it('accepts category other in a problem file', () => {
    const p = { id: 'x1', source: 'operator', statement: 's', samples: [{ input: '1\n', output: '1\n' }], expected: { grade: 'FULL', views: [] }, category: 'other' }
    expect(checkProblem(p, 'x1.json')).toEqual([])
    expect(checkProblem({ ...p, category: 'geometry' }, 'x1.json')).toHaveLength(1)
  })

  it('finds a problem id in the top folder and in set folders', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agm-dup-'))
    writeFileSync(path.join(dir, 'x1.json'), '{}')
    mkdirSync(path.join(dir, 'set-a'))
    writeFileSync(path.join(dir, 'set-a', 'x2.json'), '{}')
    const known = existingProblemIds([dir, path.join(dir, 'none')])
    expect(known.get('x1')).toBe(dir)
    expect(known.get('x2')).toBe(path.join(dir, 'set-a'))
    expect(known.has('x3')).toBe(false)
  })
})

describe('scaleCompare for a subscription CLI run', () => {
  it('does not compare a CLI run with the latest API run unless a baseline is given', () => {
    const r = scaleCompare({}, path.join(tmpdir(), 'none'), { scale: 'sample', modelSource: 'cli', dryRun: false }, null)
    expect(r.drops).toEqual([])
    expect(r.text).toContain('구독 CLI 실행이라 API 실행과 비교하지 않았다')
  })
})
