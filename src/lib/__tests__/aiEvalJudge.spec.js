import { describe, it, expect } from 'vitest'
import { judgeRow, passSummary, compareRuns, ledgerTotal, collectCodes } from '../../../scripts/ai-eval.mjs'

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

  it('marks problems that went from pass to fail', () => {
    const good = row(result([{ id: 'a', type: 'array1d', changes: 3 }]), { id: 'p' })
    const bad = row(result([{ id: 'a', type: 'array1d', changes: 0 }]), { id: 'p' })
    expect(compareRuns([good], [bad])[0].regressed).toBe(true)
  })

  it('sums the amount column of the spend ledger and collects violation codes', () => {
    const text = '| 시각 | 명령 | 문제 수 | 금액 | 누계 |\n|---|---|---|---|---|\n| t1 | `a` | 2 | $0.5000 | $0.5000 |\r\n| t2 | `b` | 3 | $1.2500 | $1.7500 |\n'
    expect(ledgerTotal(text)).toBeCloseTo(1.75)
    expect(collectCodes([{ code: 'BAD_VERB' }, '{"code":"SYNC_MISMATCH"}', { code: 'lower' }])).toEqual(['BAD_VERB', 'SYNC_MISMATCH'])
  })
})
