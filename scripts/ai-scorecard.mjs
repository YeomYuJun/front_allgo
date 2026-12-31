// 평가 결과 폴더(ai-eval.mjs 의 results.json 과 <설정>/envelopes)를 읽어 항목별 지표표를 만든다. Claude API 를 부르지 않는다.
// 항목: 풀이(성공, 검증 강도, 한 번에 성공, 유형 일치, 코드 모양), 렌더링(성공, 값 대조, 정답 표시), 가시성(등급, 기대 구조, 재생 품질, 주 구조 변화),
//       설명(근거 문장, 근거 칸, 풀이 설명), 진행(단계 수, 한 번에 많이 바뀌는 단계), 운영(시간, 금액, 수정 요청).
// 사용: node scripts/ai-scorecard.mjs <결과 폴더> [--config baseline] [--out <파일.md>] [--label 이름] [--append <파일.json>] [--set 세트 이름]
// 출력: <결과 폴더>/scorecard.md 와 scorecard.json(전체, 유형별, 문제별 행). 지표의 정의와 통과 기준은 아래 METRICS 와 eval/README.md 의 "지표표" 절.
//       --append 를 주면 그 파일의 runs[] 에 이 실행의 행을 더한다(같은 runId 는 바꾼다). 실행별 이력이다.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'acorn'
import { createReplay } from '../packages/scenekit/trace/replay.js'
import { stepChanges } from '../packages/scenekit/trace/stepChanges.js'
import { viewsMatchOf } from './ai-eval.mjs'

// 문제 하나의 통과 기준에 쓰는 값
export const LIMITS = {
  whyShare: 0.5, // 근거 문장이 붙은 프레임 비율의 하한
  mainChange: 0.25, // 주 구조가 바뀌는 프레임 비율의 하한
  framesMin: 4, framesMax: 200, // 첫 예제의 단계 수 범위
  bulkCells: 12, // 한 단계에 이보다 많은 칸이 바뀌면 한 번에 많이 바뀌는 단계
  bulkShare: 0.2, // 그런 단계의 비율 상한
  loc: 120, depth: 5, fnLines: 60, // 풀이 코드의 줄 수, 블록 깊이, 함수 길이 상한
}

// 지표 목록. key 는 문제별 행의 필드(true, false, null(판정하지 못함)), group 은 표의 묶음
export const METRICS = [
  ['풀이', 'gen', '생성 성공', '통과 기준(ai-eval 의 pass)을 채웠다'],
  ['풀이', 'solve', '풀이 검증 통과', '게이트 B(구문, 예제, 무작위 대조, 최대 입력, 결정성)를 통과했다'],
  ['풀이', 'solveStress', '무작위 대조까지 통과', '게이트 B 를 통과했고 예제만으로 통과한 것이 아니다'],
  ['풀이', 'solveFirst', '수정 없이 풀이 통과', '게이트 B 를 통과했고 풀이 수정 요청과 상위 모델 승급이 없었다'],
  ['풀이', 'algoType', '알고리즘 유형 일치', '계획의 유형 목록에 문제 파일의 유형이 있다'],
  ['풀이', 'codeShape', '코드 모양 기준 통과', `풀이가 ${LIMITS.loc}줄 이하, 블록 깊이 ${LIMITS.depth} 이하, 함수 ${LIMITS.fnLines}줄 이하다`],
  ['렌더링', 'render', '렌더링 성공', '다섯 위치에서 예외, 캔버스 밖 노드, 겹친 글자, 좁은 칸이 없다'],
  ['렌더링', 'exact', '화면 값 대조 통과', '게이트 C 를 통과했고, 실행 값과 대조한 뷰가 하나 이상이며 모두 일치했다(키트 기록은 실행에서 바로 기록한 값이라 통과로 센다)'],
  ['렌더링', 'answer', '정답 표시', '마지막 장면에 기대 출력의 마지막 값이 보인다'],
  ['가시성', 'full', '등급 FULL', '주 상태가 모두 화면에 있다'],
  ['가시성', 'views', '기대 구조가 화면에 있음', '문제 파일의 기대 뷰 유형이 그려졌다'],
  ['가시성', 'quality', '재생 품질 통과', '재생 품질 점검을 통과했다'],
  ['가시성', 'mainMoves', '주 구조가 단계마다 바뀜', `첫 예제에서 값 판(변수 판 제외)이 바뀌는 프레임이 ${LIMITS.mainChange * 100}% 이상이다`],
  ['설명', 'whyHalf', '근거 문장 절반 이상', `첫 예제 프레임의 ${LIMITS.whyShare * 100}% 이상에 값이 든 근거 문장이 있다`],
  ['설명', 'fromAny', '근거 칸 있음', '근거 칸이 붙은 프레임이 하나 이상이고 모든 근거 칸이 기록된 값의 범위 안이다'],
  ['설명', 'idea', '풀이 설명 네 항목', '발상, 규칙, 칸의 뜻, 답의 자리가 모두 채워졌다'],
  ['설명', 'anyText', '문장 없는 단계 없음', '첫 예제의 모든 프레임에 근거 문장이나 줄 설명이 있다'],
  ['진행', 'frames', '단계 수 적정', `첫 예제의 단계 수가 ${LIMITS.framesMin}~${LIMITS.framesMax} 이다`],
  ['진행', 'noBulk', '한 번에 많이 바뀌는 단계 적음', `처음 기록을 뺀 단계 중 ${LIMITS.bulkCells}칸 넘게 바뀌는 단계가 ${LIMITS.bulkShare * 100}% 이하다`],
]

function parseArgs(argv) {
  const o = { dir: null, config: null, out: null, label: null, append: null, set: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--config') o.config = argv[++i]
    else if (a === '--out') o.out = path.resolve(argv[++i])
    else if (a === '--label') o.label = argv[++i]
    else if (a === '--append') o.append = path.resolve(argv[++i])
    else if (a === '--set') o.set = argv[++i]
    else if (!a.startsWith('--')) o.dir = path.resolve(a)
  }
  return o
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))

/* 풀이 코드의 모양: 줄 수, 가장 깊은 블록 깊이, 가장 긴 함수의 줄 수. 파싱하지 못하면 null */
export function codeShape(code) {
  if (typeof code !== 'string' || !code.trim()) return null
  let ast
  try { ast = parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true }) } catch { return null }
  const loc = code.split('\n').filter((l) => l.trim()).length
  let depth = 0, fnLines = 0
  const NEST = new Set(['IfStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement', 'SwitchStatement', 'TryStatement'])
  const FN = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
  const walk = (node, d) => {
    if (!node || typeof node.type !== 'string') return
    // else if 는 같은 깊이로 센다
    const here = NEST.has(node.type) ? d + 1 : d
    if (here > depth) depth = here
    if (FN.has(node.type) && node.loc) fnLines = Math.max(fnLines, node.loc.end.line - node.loc.start.line + 1)
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      const nextDepth = node.type === 'IfStatement' && k === 'alternate' && v && v.type === 'IfStatement' ? d : here
      if (Array.isArray(v)) for (const c of v) walk(c, nextDepth)
      else if (v && typeof v === 'object') walk(v, nextDepth)
    }
  }
  walk(ast, 0)
  return { loc, depth, fnLines }
}

const dig = (value, p) => { let cur = value; for (const i of p) { if (!Array.isArray(cur)) return undefined; cur = cur[i] } return cur }

/* 봉투 하나(첫 예제)의 설명과 진행 수치 */
export function envelopeStats(env, notes) {
  const frames = Array.isArray(env && env.frames) ? env.frames : []
  const noteLines = new Set((Array.isArray(notes) ? notes : []).map((n) => n && n.afterLine))
  const replay = createReplay(env)
  let why = 0, valued = 0, from = 0, fromBad = 0, anyText = 0, bulk = 0, counted = 0
  const texts = new Set()
  const seen = new Set()
  for (let k = 1; k <= frames.length; k++) {
    const f = frames[k - 1]
    const prev = new Map(replay.at(k - 1).values)
    const w = f.why && typeof f.why.text === 'string' ? f.why : null
    if (w) {
      why++
      texts.add(w.text)
      if (/\d/.test(w.text)) valued++
      if (w.from) {
        from++
        const cur = replay.at(k).values
        for (const [name, list] of Object.entries(w.from)) {
          const v = cur.get(name)
          if (!v || list.some((p) => dig(v.value, p) === undefined)) { fromBad++; break }
        }
      }
    }
    if (w || noteLines.has(f.line)) anyText++
    // 한 번에 많이 바뀌는 단계: 그 이름의 첫 기록(전체 기록)은 세지 않는다
    const ops = f.op === 'group' && f.args && Array.isArray(f.args.ops) ? f.args.ops : [f]
    const names = ops.flatMap((o) => (o.op === 'rec' ? Object.keys((o.args && o.args.set) || {}) : o.args && o.args.v !== undefined ? [String(o.args.v)] : []))
    const fresh = names.length > 0 && names.every((n) => !seen.has(n))
    for (const n of names) seen.add(n)
    if (!fresh) {
      counted++
      const cells = f.op === 'rec' || ops.some((o) => o.op === 'rec') ? stepChanges(f, prev).length : ops.length
      if (cells > LIMITS.bulkCells) bulk++
    }
  }
  return { frames: frames.length, why, valued, distinct: texts.size, from, fromBad, anyText, bulk, counted }
}

function median(list) {
  const a = list.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((x, y) => x - y)
  if (!a.length) return null
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2
}

/* 결과 행 하나를 지표 행으로. envelope 는 첫 예제의 봉투 또는 null */
export function scoreRow(row, envelope) {
  const res = row.result || {}
  const g = res.gates || {}
  const art = res.artifacts || {}
  const pass = !!(row.judge && row.judge.pass)
  const bOk = !!(g.B && g.B.ok)
  const comp = art.composition || null
  const kit = res.record === 'kit'
  const shape = codeShape(art.solution && art.solution.code)
  // 줄 설명: 키트 기록은 구성 산출물, 옛 방식 기록은 마지막 계측 산출물(trail)에 있다
  const lastIns = Array.isArray(res.trail) ? res.trail.filter((x) => x && x.artifact && x.artifact.stage === 'insertions' && x.artifact.data).pop() : null
  const notes = kit && comp ? comp.notes : lastIns ? lastIns.artifact.data.notes : res.notes
  const es = envelope ? envelopeStats(envelope, notes) : null
  // 실행 값과 대조한 뷰(meta.verify)와 대조하지 못한 뷰. 키트 기록은 값을 실행에서 바로 기록하므로 대조 대상이 아니다
  const meta = (envelope && envelope.meta) || {}
  const verified = Array.isArray(meta.verify) ? meta.verify : []
  const unverified = Array.isArray(meta.unverifiedViews) ? meta.unverifiedViews : []
  const vs = Array.isArray(res.viewStats) && res.viewStats[0] ? res.viewStats[0] : null
  let mainShare = null
  if (vs && vs.frames > 0) {
    const main = (vs.views || []).filter((v) => v.type !== 'scalars' && v.type !== 'log')
    mainShare = main.length ? Math.max(...main.map((v) => (v.valueChanges ?? v.changes ?? 0) / vs.frames)) : 0
  }
  const idea = comp && comp.idea && typeof comp.idea === 'object' ? comp.idea : null
  const t = (v) => typeof v === 'string' && v.trim().length > 0
  const planCats = art.plan && Array.isArray(art.plan.categories) ? art.plan.categories : []
  const onlyIfPass = (v) => (pass ? v : false)
  const out = {
    id: row.id, category: row.category || '?', record: res.record || null, grade: res.grade || null,
    gen: pass,
    solve: bOk,
    solveStress: bOk && !!res.solutionStats && !res.solutionStats.examplesOnly,
    solveFirst: bOk && !((res.repairs && res.repairs.solve) > 0) && !res.escalated,
    algoType: planCats.length ? planCats.includes(row.category) : null,
    codeShape: shape ? shape.loc <= LIMITS.loc && shape.depth <= LIMITS.depth && shape.fnLines <= LIMITS.fnLines : null,
    render: row.render ? (row.render.pass === null || row.render.pass === undefined ? null : !!row.render.pass) : null,
    exact: onlyIfPass(!!(g.C && g.C.ok) && (kit || (verified.length > 0 && verified.every((v) => v && v.ok)))),
    answer: row.quality && typeof row.quality.answer === 'boolean' ? onlyIfPass(row.quality.answer) : pass ? null : false,
    full: onlyIfPass(res.grade === 'FULL'),
    // 저장된 row.viewsMatch 는 쓰지 않고 다시 센다(2026-12-31 전의 결과는 a|b 대안을 실패로, 빈 기대 뷰를 통과로 적었다). 기대 뷰가 비었으면 판정하지 않는다
    views: (() => { const v = viewsMatchOf(row.expected && row.expected.views, res.viewTypes); return v === null ? null : onlyIfPass(v) })(),
    quality: row.quality ? onlyIfPass(!!row.quality.pass) : pass ? null : false,
    mainMoves: mainShare === null ? (pass ? null : false) : onlyIfPass(mainShare >= LIMITS.mainChange),
    whyHalf: es ? onlyIfPass(es.frames > 0 && es.valued / es.frames >= LIMITS.whyShare) : pass ? null : false,
    fromAny: es ? onlyIfPass(es.from > 0 && es.fromBad === 0) : pass ? null : false,
    idea: onlyIfPass(!!idea && t(idea.gist) && t(idea.rule) && t(idea.answer) && Array.isArray(idea.defs) && idea.defs.length > 0),
    anyText: es ? onlyIfPass(es.frames > 0 && es.anyText === es.frames) : pass ? null : false,
    frames: es ? onlyIfPass(es.frames >= LIMITS.framesMin && es.frames <= LIMITS.framesMax) : pass ? null : false,
    noBulk: es ? onlyIfPass(es.counted === 0 || es.bulk / es.counted <= LIMITS.bulkShare) : pass ? null : false,
    // 수치
    n: {
      frames: es ? es.frames : null,
      whyShare: es && es.frames ? es.why / es.frames : null,
      valuedShare: es && es.frames ? es.valued / es.frames : null,
      distinctShare: es && es.why ? es.distinct / es.why : null,
      fromShare: es && es.frames ? es.from / es.frames : null,
      textShare: es && es.frames ? es.anyText / es.frames : null,
      bulkShare: es && es.counted ? es.bulk / es.counted : null,
      mainShare,
      verifiedShare: kit ? 1 : verified.length + unverified.length ? verified.filter((v) => v && v.ok).length / (verified.length + unverified.length) : null,
      loc: shape ? shape.loc : null, depth: shape ? shape.depth : null, fnLines: shape ? shape.fnLines : null,
      stress: res.solutionStats && res.solutionStats.stats ? res.solutionStats.stats.stressExecuted : null,
      repairs: res.repairs ? (res.repairs.analyze || 0) + (res.repairs.solve || 0) + (res.repairs.instrument || 0) : null,
      sec: typeof res.ms === 'number' ? res.ms / 1000 : null,
      usd: row.cost && row.cost.pipeline ? row.cost.pipeline.usd : null,
    },
  }
  return out
}

function tally(rows) {
  const out = {}
  for (const [, key] of METRICS) {
    const pass = rows.filter((r) => r[key] === true).length
    const unknown = rows.filter((r) => r[key] === null || r[key] === undefined).length
    out[key] = { pass, unknown, n: rows.length, rate: rows.length ? Math.round((pass / rows.length) * 10000) / 10000 : 0 }
  }
  const num = (k) => median(rows.map((r) => r.n[k]))
  out.medians = Object.fromEntries(['frames', 'whyShare', 'valuedShare', 'distinctShare', 'fromShare', 'textShare', 'bulkShare', 'mainShare', 'verifiedShare', 'loc', 'depth', 'fnLines', 'stress', 'sec', 'usd'].map((k) => [k, num(k)]))
  out.kit = rows.filter((r) => r.record === 'kit').length
  out.repairs = rows.reduce((s, r) => s + (r.n.repairs || 0), 0)
  return out
}

export function scorecard(results, configName, envelopeOf) {
  const cfg = configName ? results.configs.find((c) => (c.label || c.name) === configName) : results.configs[0]
  if (!cfg) throw new Error(`config ${configName} not found`)
  const rows = cfg.rows.filter((r) => r.category !== 'negative' && r.category !== 'retired').map((r) => scoreRow(r, envelopeOf(r.id)))
  const cats = [...new Set(rows.map((r) => r.category))].sort()
  return { config: cfg.label || cfg.name || 'baseline', n: rows.length, all: tally(rows), byCategory: Object.fromEntries(cats.map((c) => [c, tally(rows.filter((r) => r.category === c))])), rows }
}

/*
 * 실행 하나의 이력 행. 지표마다 { pass, unknown, n, rate }, 중앙값, 그리고 문제 유형이 25개 유형에 드는 묶음(typed)과
 * 그 밖의 묶음(other)의 같은 집계(두 묶음이 모두 있을 때만). judge, predict 는 그 실행 폴더에 채점·예측 결과가 있으면 요약을 싣는다
 */
export function historyRow(card, meta, { runId, label, set, judge = null, predict = null }) {
  const pick = (t) => ({ n: t.gen.n, kit: t.kit, repairs: t.repairs, metrics: Object.fromEntries(METRICS.map(([, key]) => [key, { pass: t[key].pass, unknown: t[key].unknown, rate: t[key].rate }])), medians: t.medians })
  const typed = card.rows.filter((r) => r.category !== 'other')
  const other = card.rows.filter((r) => r.category === 'other')
  return {
    runId, label, at: meta.startedAt || null, set: set || (Array.isArray(meta.sets) && meta.sets.length ? meta.sets.join(',') : null),
    scene: meta.scene || null, modelSource: meta.modelSource || null, feHead: meta.feHead || null, aiHead: meta.aiHead || null,
    ...pick(card.all),
    groups: typed.length && other.length ? { typed: pick(tally(typed)), other: pick(tally(other)) } : null,
    judge, predict,
  }
}

/* 이력 파일 { updatedAt, metrics, runs } 에 행을 더한다. 같은 runId 의 행은 바꾸고 시각 순으로 둔다 */
export function appendHistory(file, row) {
  const cur = existsSync(file) ? readJson(file) : { runs: [] }
  const runs = (Array.isArray(cur.runs) ? cur.runs : []).filter((r) => r.runId !== row.runId)
  runs.push(row)
  runs.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.runId).localeCompare(String(b.runId)))
  const out = { updatedAt: new Date().toISOString(), metrics: METRICS.map(([group, key, name, rule]) => ({ group, key, name, rule })), runs }
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`, 'utf8')
  return out
}

const pct = (v) => (v === null || v === undefined ? '-' : `${Math.round(v * 1000) / 10}%`)
const num = (v, d = 1) => (v === null || v === undefined ? '-' : String(Math.round(v * 10 ** d) / 10 ** d))

export function toMarkdown(card, label) {
  const L = []
  const a = card.all
  L.push(`# 지표표: ${label}`, '', `문제 ${card.n}개, 키트 방식 기록 ${a.kit}개, 수정 요청 합 ${a.repairs}회. 통과하지 못한 문제는 풀이 묶음 밖의 모든 지표에서 실패로 센다. "모름" 은 통과했지만 판정하지 못한 문제 수다.`, '')
  L.push('## 항목별', '', '| 묶음 | 지표 | 통과 | 비율 | 모름 | 문제 하나의 통과 조건 |', '| --- | --- | --- | --- | --- | --- |')
  for (const [group, key, name, rule] of METRICS) L.push(`| ${group} | ${name} | ${a[key].pass}/${a[key].n} | ${pct(a[key].rate)} | ${a[key].unknown} | ${rule} |`)
  const m = a.medians
  L.push('', '## 중앙값', '', '| 값 | 중앙값 |', '| --- | --- |',
    `| 첫 예제의 단계 수 | ${num(m.frames, 0)} |`,
    `| 근거 문장이 붙은 프레임 비율 | ${pct(m.whyShare)} |`,
    `| 값(숫자)이 든 근거 문장의 프레임 비율 | ${pct(m.valuedShare)} |`,
    `| 근거 문장 중 서로 다른 문장의 비율 | ${pct(m.distinctShare)} |`,
    `| 근거 칸이 붙은 프레임 비율 | ${pct(m.fromShare)} |`,
    `| 문장(근거 또는 줄 설명)이 있는 프레임 비율 | ${pct(m.textShare)} |`,
    `| 한 번에 ${LIMITS.bulkCells}칸 넘게 바뀌는 단계 비율 | ${pct(m.bulkShare)} |`,
    `| 주 구조가 바뀌는 프레임 비율 | ${pct(m.mainShare)} |`,
    `| 실행 값과 대조한 뷰의 비율 | ${pct(m.verifiedShare)} |`,
    `| 풀이 줄 수 / 블록 깊이 / 가장 긴 함수 | ${num(m.loc, 0)} / ${num(m.depth, 0)} / ${num(m.fnLines, 0)} |`,
    `| 무작위 대조 입력 수 | ${num(m.stress, 0)} |`,
    `| 문제당 시간(초) / 금액($) | ${num(m.sec, 0)} / ${num(m.usd, 3)} |`)
  const cols = ['gen', 'solveFirst', 'render', 'quality', 'full', 'views', 'mainMoves', 'whyHalf', 'idea', 'noBulk']
  const nameOf = Object.fromEntries(METRICS.map(([, k, n]) => [k, n]))
  L.push('', '## 유형별', '', `| 유형 | 문제 | 키트 | ${cols.map((c) => nameOf[c]).join(' | ')} |`, `| --- | --- | --- | ${cols.map(() => '---').join(' | ')} |`)
  for (const [cat, t] of Object.entries(card.byCategory)) L.push(`| ${cat} | ${t.gen.n} | ${t.kit} | ${cols.map((c) => `${t[c].pass}`).join(' | ')} |`)
  const bad = (key) => card.rows.filter((r) => r[key] === false).map((r) => r.id)
  L.push('', '## 실패한 문제', '')
  for (const [, key, name] of METRICS) { const ids = bad(key); if (ids.length && ids.length <= 40) L.push(`- ${name}(${ids.length}): ${ids.join(', ')}`) ; else if (ids.length) L.push(`- ${name}: ${ids.length}문제`) }
  return `${L.join('\n')}\n`
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (!o.dir) { console.log('usage: node scripts/ai-scorecard.mjs <결과 폴더> [--config 이름] [--out 파일.md] [--label 이름]'); return }
  const results = readJson(path.join(o.dir, 'results.json'))
  const cfgName = o.config || (results.configs[0] && results.configs[0].name) || 'baseline'
  const envelopeOf = (id) => {
    for (const f of [path.join(o.dir, cfgName, 'envelopes', `${id}.json`), path.join(o.dir, 'baseline', 'envelopes', `${id}.json`)]) {
      if (existsSync(f)) { const e = readJson(f); return Array.isArray(e) ? e[0] : e }
    }
    return null
  }
  const card = scorecard(results, o.config, envelopeOf)
  const label = o.label || path.basename(o.dir)
  const out = o.out || path.join(o.dir, 'scorecard.md')
  writeFileSync(out, toMarkdown(card, label), 'utf8')
  writeFileSync(out.replace(/\.md$/i, '.json'), `${JSON.stringify({ label, limits: LIMITS, metrics: METRICS.map(([group, key, name, rule]) => ({ group, key, name, rule })), ...card }, null, 2)}\n`, 'utf8')
  console.log(`scorecard: ${out}`)
  if (o.append) {
    // 같은 폴더의 기록 채점(judge.json)과 예측(predict.json) 요약을 함께 싣는다
    const side = (name, f) => { const p = path.join(o.dir, name); return existsSync(p) ? f(readJson(p)) : null }
    const judge = side('judge.json', (j) => ({ model: j.model, judged: j.summary.judged, items: j.summary.items.map((it) => ({ key: it.key, name: it.name, n: it.n, mean: it.mean, low: it.low })) }))
    const predict = side('predict.json', (p) => p.summary || null)
    appendHistory(o.append, historyRow(card, results.meta || {}, { runId: path.basename(o.dir), label, set: o.set, judge, predict }))
    console.log(`history: ${o.append}`)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) main()
