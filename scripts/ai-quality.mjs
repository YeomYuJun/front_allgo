// 재생 품질 판정 도구. 평가 결과 폴더(results.json)와 그 폴더를 ai-replay.mjs 로 다시 돌린 출력(<문제>/envelope.json, summary.json)을 읽어
// 문제마다 ai-record.mjs 의 점검(analyse)을 돌리고, 기존 통과 기준과 재생 품질 기준을 나란히 유형별로 집계한다. Claude API 를 부르지 않는다.
// 사용법과 기준은 eval/README.md 의 "재생 품질 판정". 판정 함수(replayQuality)는 ai-eval.mjs 도 쓴다.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeRow } from './ai-eval.mjs'
import { replayInputOf } from './ai-replay.mjs'
import { analyse } from './ai-record.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 재생 품질 실패로 보는 점검
export const FAILING = ['dead', 'invisible', 'stale', 'active', 'cramped']
// 세기만 하는 점검. skip, pointer 는 눈 검토에서 볼 만하다고 본 문제에도 나와 실패에서 뺐다(eval/README.md 의 "재생 품질 판정").
// answer 는 정답 표시율로 따로 집계한다(답이 화면에 없는 것만으로는 재생 품질 실패로 두지 않는다)
export const COUNTED = ['answer', 'skip', 'pointer', 'lag', 'same', 'line']
// 보이지 않는 단계가 이 비율을 넘으면 실패
export const INVISIBLE_MAX = 0.1

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))

function parseArgs(argv) {
  const o = { results: null, replay: null, problems: null, out: null, exportDir: null, only: null, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const need = () => { if (argv[i + 1] == null) throw new Error(`${a} needs a value`); return argv[++i] }
    if (a === '--help' || a === '-h') o.help = true
    else if (a === '--replay') o.replay = path.resolve(need())
    else if (a === '--problems') o.problems = path.resolve(need())
    else if (a === '--out') o.out = path.resolve(need())
    else if (a === '--export-records') o.exportDir = path.resolve(need())
    else if (a === '--only') o.only = new Set(need().split(',').map((x) => x.trim()).filter(Boolean))
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else o.results = path.resolve(a)
  }
  return o
}

function loadProblems(dir) {
  const byId = new Map()
  if (!dir || !existsSync(dir)) return byId
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    try { const p = readJson(path.join(dir, f)); if (p && p.id) byId.set(p.id, p) } catch { /* 읽지 못한 파일은 건너뛴다 */ }
  }
  return byId
}

/* 점검 결과에서 품질 실패 사유. invisible 은 비율이 INVISIBLE_MAX 를 넘을 때만 */
export function qualityFails(findings, total) {
  const out = []
  for (const f of findings) {
    if (!FAILING.includes(f.kind)) continue
    if (f.kind === 'invisible') {
      const m = /중 (\d+)단계는/.exec(f.msg)
      if (!m || Number(m[1]) / Math.max(1, total) <= INVISIBLE_MAX) continue
    }
    if (!out.includes(f.kind)) out.push(f.kind)
  }
  return out
}

/*
 * 결과 행 하나의 재생 품질. env 는 그 행의 재생 봉투(프레임이 있는 예제 하나), used 는 verbs 기록에서 그 봉투를 만든 삽입 목록의 버전(없으면 첫 번째).
 * 반환: { pass, why, steps, kinds, findings, rec, answer }. pass 는 true, false, 또는 판정하지 못하면 null(봉투 없음 no-envelope, 입력을 꺼내지 못함 extract:<사유>).
 * answer 는 마지막 장면에 기대 출력이 보이면 true, 없으면 false, 판정하지 않았으면 null 이다.
 * rec 은 점검에 쓴 기록(저장 기록과 같은 모양의 일부)이고 판정하지 못하면 없다
 */
export function replayQuality(row, problem, env, used) {
  if (!env || !Array.isArray(env.frames) || !env.frames.length) return { pass: null, why: ['no-envelope'] }
  const input = replayInputOf(row, problem || { samples: [{ input: '', output: '' }] })
  if (input.skip) return { pass: null, why: [`extract:${input.skip}`] }
  const base = { problem: { samples: (problem && problem.samples) || [] }, plan: input.plan, solution: { code: input.solutionCode } }
  let rec
  if (input.record === 'kit') rec = { ...base, record: 'kit', composition: input.composition, insertions: [], notes: [] }
  else {
    const ins = input.insertionsList.find((x) => x.ver === used) || input.insertionsList[0]
    rec = { ...base, record: 'verbs', composition: null, insertions: ins.data.insertions, notes: ins.data.notes || [] }
  }
  const r = analyse(rec, env, 0)
  const why = qualityFails(r.findings, r.rows.length)
  return { pass: !why.length, why, steps: r.rows.length, kinds: [...new Set(r.findings.map((f) => f.kind))], findings: r.findings.map((f) => `[${f.kind}] ${f.msg}`), rec, answer: r.answer ? r.answer.ok : null }
}

function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help || !o.results || !o.replay) {
    console.log('usage: node scripts/ai-quality.mjs <results folder> --replay <ai-replay output folder> [--problems dir] [--out file.md] [--only ids] [--export-records dir]')
    return
  }
  const data = readJson(path.join(o.results, 'results.json'))
  const problemsDir = o.problems || (data.meta && data.meta.problemsDir && existsSync(data.meta.problemsDir) ? data.meta.problemsDir : path.join(ROOT, 'eval', 'problems'))
  const problems = loadProblems(problemsDir)
  const summary = existsSync(path.join(o.replay, 'summary.json')) ? readJson(path.join(o.replay, 'summary.json')) : { items: [] }
  const usedOf = new Map((summary.items || []).map((x) => [x.id, x.used]))
  const rows = []
  for (const row of data.configs[0].rows.filter((r) => !o.only || o.only.has(r.id))) {
    const problem = problems.get(row.id)
    const category = (problem && problem.category) || 'unknown'
    const pass = (row.judge || judgeRow(row)).pass
    const envFile = path.join(o.replay, row.id, 'envelope.json')
    const base = { id: row.id, category, pass, record: (row.result && row.result.record) || 'verbs' }
    if (!pass) { rows.push({ ...base, quality: false, why: ['not-pass'] }); continue }
    if (!existsSync(envFile)) { rows.push({ ...base, quality: false, why: ['no-replay'] }); continue }
    const env = readJson(envFile)
    const q = replayQuality(row, problem, env, usedOf.get(row.id))
    if (q.pass === null) { rows.push({ ...base, quality: false, why: q.why }); continue }
    if (o.exportDir) {
      mkdirSync(o.exportDir, { recursive: true })
      const p = problem || {}
      const out = {
        kind: 'allgomath-ai-record', version: 1, savedAt: new Date().toISOString(), page: `eval:${path.basename(o.results)}`,
        hash: row.result.hash || row.id, runId: null, cache: null, versions: row.result.versions || {}, grade: row.result.grade || null,
        reasons: [], notShown: row.result.notShown || [], warnings: [], unverifiedViews: [], ...q.rec,
        problem: { site: p.site || null, number: p.number || null, title: p.title || row.id, statement: p.statement || null, samples: p.samples || [] },
        envelopes: [env], custom: null, view: { sample: 0, frame: 0 },
      }
      writeFileSync(path.join(o.exportDir, `${row.id}.json`), JSON.stringify(out), 'utf8')
    }
    rows.push({ ...base, quality: q.pass, why: q.why, steps: q.steps, kinds: q.kinds, findings: q.findings, answer: q.answer })
  }

  const cats = new Map()
  for (const r of rows) {
    if (!cats.has(r.category)) cats.set(r.category, [])
    cats.get(r.category).push(r)
  }
  const count = (list, f) => list.filter(f).length
  const has = (list, k) => count(list, (r) => r.why.includes(k))
  const seen = (list, k) => count(list, (r) => (r.kinds || []).includes(k))
  const line = (name, list) => `| ${name} | ${list.length} | ${count(list, (r) => r.pass)} | ${count(list, (r) => r.quality)} | ${FAILING.map((k) => has(list, k)).join(' | ')} | ${COUNTED.map((k) => seen(list, k)).join(' | ')} |`
  const md = [
    '# 재생 품질 판정',
    '',
    `- 결과 폴더: ${o.results}`,
    `- 재생 출력: ${o.replay}`,
    `- 기존 통과: 평가 도구의 통과 기준. 재생 품질 통과: 기존 통과이면서 실행되지 않는 기록(dead), 보이지 않는 단계 비율 ${INVISIBLE_MAX * 100}% 초과(invisible), 포인터 잔류(stale), 현재 표시 누적(active), 읽을 수 없이 좁은 칸(cramped)이 없다.`,
    `- 정답 표시: 기존 통과이면서 마지막 장면에 기대 출력의 마지막 값이 보이는 문제 ${count(rows, (r) => r.answer === true)}, 보이지 않는 문제 ${count(rows, (r) => r.answer === false)}, 판정하지 않은 문제 ${count(rows, (r) => r.pass && r.answer !== true && r.answer !== false)}. 재생 품질 통과와 따로 센다.`,
    `- 세기만 하는 점검: 마지막 장면에 기대 출력 없음(answer), 반복 한 바퀴의 시작 단계 누락(skip), 읽는 칸 표시 없음(pointer), 길이가 바뀐 배열의 포인터 미갱신(lag), 값이 그대로라 빠진 단계(same), 기록 줄과 값을 쓴 줄이 다름(line). 이 칸의 수는 그 점검이 나온 문제 수다.`,
    '',
    `| 유형 | 문제 | 기존 통과 | 재생 품질 통과 | ${FAILING.join(' | ')} | ${COUNTED.join(' | ')} |`,
    `|---|---|---|---|${[...FAILING, ...COUNTED].map(() => '---').join('|')}|`,
    line('전체', rows),
    ...[...cats.keys()].sort().map((c) => line(c, cats.get(c))),
    '',
    '## 문제별',
    '',
    ...rows.filter((r) => r.pass && !r.quality).map((r) => `- ${r.id} (${r.category}, ${r.record}, ${r.steps ?? '-'}단계): ${r.why.join(', ')}\n${(r.findings || []).filter((f) => r.why.some((k) => f.startsWith(`[${k}]`))).map((f) => `  - ${f}`).join('\n')}`),
  ].join('\n')
  const out = o.out || path.join(o.replay, 'quality.md')
  writeFileSync(out, `${md}\n`, 'utf8')
  writeFileSync(out.replace(/\.md$/, '.json'), JSON.stringify(rows, null, 1), 'utf8')
  console.log(`rows ${rows.length}, pass ${count(rows, (r) => r.pass)}, quality pass ${count(rows, (r) => r.quality)}, answer shown ${count(rows, (r) => r.answer === true)} (${FAILING.map((k) => `${k} ${has(rows, k)}`).join(', ')})`)
  console.log(`report: ${out}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main() } catch (e) { console.error(e.message); process.exit(1) }
}
