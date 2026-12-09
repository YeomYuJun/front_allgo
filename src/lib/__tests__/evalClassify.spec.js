import { describe, it, expect } from 'vitest'
import { classifyRow, classifySummary, classifyText, declaredNames, notShownClass, splitNotShown, kitGrade, screenRejectCode } from '../evalClassify.js'

const CODE = [
  "const data = require('fs').readFileSync(0, 'utf8')",
  'const [n, m] = data.split(" ").map(Number)',
  'const dist = new Int32Array(n)',
  'const cost = data.split("\\n").map(Number)',
  'dist[0] = cost[0]',
  'function find(x, { depth = 0 } = {}) { return x }',
  'let prev = []',
  'try { find(1) } catch (err) { prev = [] }',
].join('\n')

const done = (over = {}) => ({ phase: 'done', record: 'kit', grade: 'PARTIAL', notShown: [], reasons: ['VOCAB'], gates: { A: { ok: true }, B: { ok: true }, C: { ok: true } }, artifacts: { composition: { gaps: [] } }, ...over })

describe('declaredNames', () => {
  it('collects variables, destructured names, functions, parameters and catch arguments', () => {
    const d = declaredNames(CODE)
    for (const n of ['data', 'n', 'm', 'dist', 'find', 'x', 'depth', 'prev', 'err']) expect(d.has(n)).toBe(true)
    expect(d.has('Int32Array')).toBe(false)
  })

  it('falls back to declaration keywords when the code does not parse', () => {
    expect([...declaredNames('let a = ; const b = 1')]).toEqual(['a', 'b'])
  })
})

describe('notShownClass', () => {
  const d = declaredNames(CODE)
  it('tells drawable, notState and noComponent apart', () => {
    expect(notShownClass('칸별 일수를 담은 dist 배열', d, [])).toEqual({ text: '칸별 일수를 담은 dist 배열', cls: 'drawable', names: ['dist'] })
    expect(notShownClass('입력 파싱 과정', d, []).cls).toBe('notState')
    expect(notShownClass('Int32Array 버퍼', d, []).cls).toBe('notState')
    expect(notShownClass('이전 행 prev', d, [{ state: 'prev 전체 표' }]).cls).toBe('noComponent')
    expect(notShownClass('전체 DP 표', d, [{ state: '전체 DP 표' }]).cls).toBe('noComponent')
  })
})

describe('splitNotShown', () => {
  it('ignores entries that name no declared variable and keeps the rest for the grade', () => {
    const s = splitNotShown(['입력 파싱 과정', '칸별 일수 dist', '전체 DP 표', 7], CODE, [{ state: '전체 DP 표' }])
    expect(s).toEqual({ counted: ['칸별 일수 dist', '전체 DP 표'], ignored: ['입력 파싱 과정'] })
    expect(kitGrade(s.counted)).toEqual({ grade: 'PARTIAL', reasons: [{ code: 'VOCAB', detail: '칸별 일수 dist' }] })
  })

  it('ignores entries whose names never change after their declaration', () => {
    const s = splitNotShown(['입력 배열 cost 의 값', 'cost 와 dist'], CODE, [])
    expect(s).toEqual({ counted: ['cost 와 dist'], ignored: ['입력 배열 cost 의 값'] })
  })

  it('grades FULL when every entry is ignored', () => {
    const s = splitNotShown(['입력 파싱 과정', '외적 값'], CODE, [])
    expect(s).toEqual({ counted: [], ignored: ['입력 파싱 과정', '외적 값'] })
    expect(kitGrade(s.counted)).toEqual({ grade: 'FULL', reasons: [] })
  })
})

describe('classifyRow', () => {
  it('returns pass for a passing row', () => {
    expect(classifyRow({ result: done() }, { judge: { pass: true } })).toEqual({ kind: 'pass', reason: null })
  })

  it('classifies infrastructure ends and harness errors as infra', () => {
    expect(classifyRow({ error: 'page crashed', result: null }, { judge: { pass: false, reason: 'harness-error' } }).kind).toBe('infra')
    const r = classifyRow({ result: { phase: 'ended', gates: {}, end: { kind: 'error' } } }, { judge: { pass: false, reason: 'ended.error' } })
    expect(r).toMatchObject({ kind: 'infra', end: 'error' })
  })

  it('classifies an intake rejection by the screen as screen, not infra', () => {
    const ended = (code, method = 'intake') => ({ phase: 'ended', gates: {}, end: { kind: 'error' }, trail: [{ kind: 'request', stage: 'intake' }, { kind: 'apiError', method, status: code === 'REJECTED_INPUT' ? 400 : 409, code }] })
    const judge = { pass: false, reason: 'ended.error' }
    expect(classifyRow({ result: ended('NOT_A_PROBLEM') }, { judge })).toEqual({ kind: 'screen', reason: 'ended.error', code: 'NOT_A_PROBLEM' })
    expect(classifyRow({ result: ended('REJECTED_INPUT') }, { judge }).code).toBe('REJECTED_INPUT')
    expect(classifyRow({ result: ended('RATE_LIMITED') }, { judge }).kind).toBe('infra')
    expect(classifyRow({ result: ended('NOT_A_PROBLEM', 'requestStage') }, { judge }).kind).toBe('infra')
    expect(screenRejectCode({ trail: [] })).toBeNull()
    expect(classifyText({ kind: 'screen', code: 'NOT_A_PROBLEM' })).toBe('screen (NOT_A_PROBLEM)')
  })

  it('classifies a failed gate with its last check and codes', () => {
    const res = { phase: 'ended', gates: { A: { ok: true }, B: { ok: false, failed: 'stress' } }, end: { kind: 'unverified', gate: 'B' } }
    expect(classifyRow({ result: res }, { judge: { pass: false, reason: 'B.stress' }, codes: ['WRONG'] })).toEqual({ kind: 'gate', reason: 'B.stress', gate: 'B', check: 'stress', codes: ['WRONG'] })
    const ended = classifyRow({ result: { phase: 'ended', gates: {}, end: { kind: 'not-problem' } } }, { judge: { pass: false, reason: 'ended.not-problem' } })
    expect(ended).toMatchObject({ kind: 'gate', gate: null, check: 'not-problem' })
    const c = classifyRow({ result: done({ gates: { A: { ok: true }, B: { ok: true }, C: { ok: false, failed: 'sceneRole' } } }) }, { judge: { pass: false, reason: 'C.sceneRole' } })
    expect(c).toMatchObject({ kind: 'gate', gate: 'C', check: 'sceneRole' })
  })

  it('classifies views failures', () => {
    expect(classifyRow({ result: done({ grade: 'FULL' }) }, { judge: { pass: false, reason: 'views.missing.tree' } })).toEqual({ kind: 'views', reason: 'views.missing.tree' })
  })

  it('splits kit partial rows by notShown item and keeps plan reasons for the verbs path', () => {
    const kit = classifyRow({ result: done({ notShown: ['입력 파싱 과정', 'dist 배열'] }) }, { judge: { pass: false, reason: 'grade.PARTIAL<FULL' }, solutionCode: CODE })
    expect(kit.kind).toBe('partial')
    expect(kit.items.map((x) => x.cls)).toEqual(['notState', 'drawable'])
    const verbs = classifyRow({ result: done({ record: 'verbs', reasons: ['VOCAB', 'SIZE'] }) }, { judge: { pass: false, reason: 'grade.PARTIAL<FULL' } })
    expect(verbs).toEqual({ kind: 'partial', reason: 'grade.PARTIAL<FULL', reasons: ['VOCAB', 'SIZE'] })
  })

  it('counts classes and notShown items, and writes one line per row', () => {
    const rows = [
      { id: 'a', classify: { kind: 'pass' } },
      { id: 'b', classify: { kind: 'partial', items: [{ cls: 'drawable', text: 'dist' }, { cls: 'notState', text: 'x' }] } },
      { id: 'c', classify: { kind: 'gate', gate: 'C', check: 'outputSame', codes: [] } },
    ]
    const s = classifySummary(rows)
    expect(s.counts).toEqual({ infra: 0, screen: 0, gate: 1, partial: 1, views: 0, pass: 1 })
    expect(s.items).toEqual({ drawable: 1, notState: 1, noComponent: 0 })
    expect(s.byKind.gate).toEqual(['c'])
    expect(classifyText(rows[1].classify)).toBe('partial: drawable "dist", notState "x"')
    expect(classifyText(rows[2].classify)).toBe('gate C.outputSame')
  })
})
