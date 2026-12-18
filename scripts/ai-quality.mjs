// 재생 품질 판정 도구. 평가 결과 폴더(results.json)와 그 폴더를 ai-replay.mjs 로 다시 돌린 출력(<문제>/envelope.json, summary.json)을 읽어
// 문제마다 ai-record.mjs 의 점검(analyse)을 돌리고, 기존 통과 기준과 재생 품질 기준을 나란히 유형별로 집계한다. Claude API 를 부르지 않는다.
// 사용법과 기준은 eval/README.md 의 "재생 품질 판정".

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeRow } from './ai-eval.mjs'
import { replayInputOf, kitCompositionOf } from './ai-replay.mjs'
import { analyse } from './ai-record.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 재생 품질 실패로 보는 점검. line(재생 화면이 값을 쓴 줄을 보인다)과 same(값이 그대로라 빠진 단계)은 정보로만 센다
const FAILING = ['dead', 'skip', 'pointer', 'invisible']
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
    const input = replayInputOf(row, problem || { samples: [{ input: '', output: '' }] })
    if (input.skip) { rows.push({ ...base, quality: false, why: [`extract:${input.skip}`] }); continue }
    const env = readJson(envFile)
    let rec
    if (base.record === 'kit') rec = { record: 'kit', composition: kitCompositionOf(row.result), solution: { code: input.solutionCode }, insertions: [], notes: [] }
    else {
      const used = usedOf.get(row.id)
      const ins = input.insertionsList.find((x) => x.ver === used) || input.insertionsList[0]
      rec = { record: 'verbs', composition: null, solution: { code: input.solutionCode }, insertions: ins.data.insertions, notes: ins.data.notes || [] }
    }
    const r = analyse(rec, env, 0)
    if (o.exportDir) {
      mkdirSync(o.exportDir, { recursive: true })
      const p = problem || {}
      const out = {
        kind: 'allgomath-ai-record', version: 1, savedAt: new Date().toISOString(), page: `eval:${path.basename(o.results)}`,
        problem: { site: p.site || null, number: p.number || null, title: p.title || row.id, statement: p.statement || null, samples: p.samples || [] },
        hash: row.result.hash || row.id, runId: null, cache: null, versions: row.result.versions || {}, grade: row.result.grade || null,
        reasons: [], notShown: row.result.notShown || [], warnings: [], unverifiedViews: [], plan: input.plan, ...rec,
        envelopes: [env], custom: null, view: { sample: 0, frame: 0 },
      }
      writeFileSync(path.join(o.exportDir, `${row.id}.json`), JSON.stringify(out), 'utf8')
    }
    const why = qualityFails(r.findings, r.rows.length)
    rows.push({ ...base, quality: !why.length, why, steps: r.rows.length, kinds: [...new Set(r.findings.map((f) => f.kind))], findings: r.findings.map((f) => `[${f.kind}] ${f.msg}`) })
  }

  const cats = new Map()
  for (const r of rows) {
    if (!cats.has(r.category)) cats.set(r.category, [])
    cats.get(r.category).push(r)
  }
  const count = (list, f) => list.filter(f).length
  const has = (list, k) => count(list, (r) => r.why.includes(k))
  const line = (name, list) => `| ${name} | ${list.length} | ${count(list, (r) => r.pass)} | ${count(list, (r) => r.quality)} | ${has(list, 'dead')} | ${has(list, 'skip')} | ${has(list, 'pointer')} | ${has(list, 'invisible')} | ${count(list, (r) => (r.kinds || []).includes('same'))} | ${count(list, (r) => (r.kinds || []).includes('line'))} |`
  const md = [
    '# 재생 품질 판정',
    '',
    `- 결과 폴더: ${o.results}`,
    `- 재생 출력: ${o.replay}`,
    `- 기존 통과: 평가 도구의 통과 기준. 재생 품질 통과: 기존 통과이면서 실행되지 않는 기록(dead), 반복 한 바퀴의 시작 단계 누락(skip), 읽는 칸 표시 없음(pointer), 보이지 않는 단계 비율 ${INVISIBLE_MAX * 100}% 초과(invisible)가 없다. same(값이 그대로라 빠진 단계)과 line(기록 줄과 값을 쓴 줄이 다름, 재생 화면이 고쳐 보인다)은 세기만 한다.`,
    '',
    '| 유형 | 문제 | 기존 통과 | 재생 품질 통과 | dead | skip | pointer | invisible | same | line |',
    '|---|---|---|---|---|---|---|---|---|---|',
    line('전체', rows),
    ...[...cats.keys()].sort().map((c) => line(c, cats.get(c))),
    '',
    '## 문제별',
    '',
    ...rows.filter((r) => r.pass && !r.quality).map((r) => `- ${r.id} (${r.category}, ${r.record}, ${r.steps}단계): ${r.why.join(', ')}\n${r.findings.filter((f) => r.why.some((k) => f.startsWith(`[${k}]`))).map((f) => `  - ${f}`).join('\n')}`),
  ].join('\n')
  const out = o.out || path.join(o.replay, 'quality.md')
  writeFileSync(out, `${md}\n`, 'utf8')
  writeFileSync(out.replace(/\.md$/, '.json'), JSON.stringify(rows, null, 1), 'utf8')
  console.log(`rows ${rows.length}, pass ${count(rows, (r) => r.pass)}, quality pass ${count(rows, (r) => r.quality)} (dead ${has(rows, 'dead')}, skip ${has(rows, 'skip')}, pointer ${has(rows, 'pointer')}, invisible ${has(rows, 'invisible')})`)
  console.log(`report: ${out}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main() } catch (e) { console.error(e.message); process.exit(1) }
}
