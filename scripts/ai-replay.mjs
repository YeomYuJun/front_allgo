// 저장 결과 재실행·비교 도구. 평가 결과 폴더(results.json)의 통과 행(--all 이면 모든 행)을 헤드리스 chromium 의 실제 게이트 C 와
// sandbox 로 다시 실행하고, 등록된 렌더러마다 정해진 프레임을 PNG 로 저장한다. 모든 행에 과정 보고서(process.html)를 쓴다. Claude API 를 부르지 않는다.
// 사용법과 옵션은 eval/README.md 의 "저장 결과 재실행".

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeRow, usedVizSolution } from './ai-eval.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 그릴 프레임 위치(프레임 수에 대한 비율). 0 은 1 프레임으로 올린다
export const FRACS = [0, 0.25, 0.5, 0.75, 1]
const ROW_TIMEOUT_MS = 180000

function parseArgs(argv) {
  const o = { results: null, problems: null, out: null, only: null, renderers: null, port: 5176, chromium: process.env.AGM_EVAL_CHROMIUM || null, W: 960, H: 540, help: false, all: false, gpu: false }
  const need = (i) => {
    if (argv[i + 1] == null) throw new Error(`${argv[i]} needs a value`)
    return argv[i + 1]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') o.help = true
    else if (a === '--all') o.all = true
    else if (a === '--problems') o.problems = path.resolve(need(i++))
    else if (a === '--out') o.out = path.resolve(need(i++))
    else if (a === '--only') o.only = new Set(need(i++).split(',').map((s) => s.trim()).filter(Boolean))
    else if (a === '--renderers') o.renderers = need(i++).split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--port') o.port = Number(need(i++))
    else if (a === '--chromium') o.chromium = need(i++)
    else if (a === '--gpu') o.gpu = true
    else if (a === '--size') {
      const m = /^(\d+)x(\d+)$/.exec(need(i++))
      if (!m) throw new Error('--size needs WxH, e.g. 960x540')
      o.W = Number(m[1]); o.H = Number(m[2])
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else o.results = path.resolve(a)
  }
  return o
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))
}

/* 문제 폴더의 *.json 을 id 로 찾는 표 */
function loadProblems(dir) {
  const byId = new Map()
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    try {
      const p = readJson(path.join(dir, f))
      if (p && p.id) byId.set(p.id, p)
    } catch {
      // 읽지 못한 파일은 건너뛴다
    }
  }
  return byId
}

const isTruncated = (d) => !d || typeof d !== 'object' || 'truncated' in d || 'unserializable' in d

/*
 * 키트 기록 행의 구성 { scene, insertions, notes, notShown, claims, custom }. artifacts.composition 을 먼저 쓰고,
 * 없으면 trail 에서 versions.composition 버전의 composition 작업 산출물을 쓴다. 쓸 수 없으면 null
 */
export function kitCompositionOf(r) {
  const ok = (c) => c && !isTruncated(c) && Array.isArray(c.scene) && c.scene.length && Array.isArray(c.insertions)
  const a = r.artifacts && r.artifacts.composition
  if (ok(a)) return a
  const ver = r.versions && r.versions.composition
  const job = (r.trail || []).filter((e) => e.kind === 'job' && e.artifact && e.artifact.stage === 'composition' && e.artifact.ver === ver).pop()
  return job && ok(job.artifact.data) ? job.artifact.data : null
}

/*
 * 불변식을 무작위 입력으로 검사할 때 쓰는 IR. artifacts.ir 를 먼저 쓰고, 없으면 trail 에서 versions.ir 버전(없으면 마지막)의 ir 산출물을 쓴다. 쓸 수 없으면 null
 */
export function irOf(r) {
  const ok = (x) => x && !isTruncated(x) && Array.isArray(x.vars) && Array.isArray(x.input)
  const a = r.artifacts && r.artifacts.ir
  if (ok(a)) return a
  const jobs = (r.trail || []).filter((e) => e.kind === 'job' && e.artifact && e.artifact.stage === 'ir' && ok(e.artifact.data))
  const ver = r.versions && r.versions.ir
  const job = jobs.filter((e) => e.artifact.ver === ver).pop() || jobs[jobs.length - 1]
  return job ? job.artifact.data : null
}

/*
 * 키트 게이트에 넘길 required(역할 목록). trail 의 composition 작업 기록(versions.composition 버전)에서
 * artifact.required, 없으면 그 기록의 required 를 읽는다. 하네스가 남기지 않은 옛 결과면 null(빈 목록으로 돌려 sceneMoves 를 검사한다)
 */
export function kitRequiredOf(r) {
  const ver = r.versions && r.versions.composition
  const jobs = (r.trail || []).filter((e) => e.kind === 'job' && e.artifact && e.artifact.stage === 'composition')
  const job = jobs.filter((e) => e.artifact.ver === ver).pop() || jobs[jobs.length - 1]
  if (!job) return null
  if (Array.isArray(job.artifact.required)) return job.artifact.required
  if (Array.isArray(job.required)) return job.required
  return null
}

/*
 * 결과 행과 문제 파일에서 재실행 입력을 꺼낸다.
 * 반환: { solutionCode, plan, insertionsList: [{ ver, data }], examples, seed, target } 또는 { skip: 사유 }.
 * 키트 기록 행(result.record 'kit')은 insertionsList 대신 { record: 'kit', composition, required, ir } 를 담는다(ir 는 irOf, 없으면 null).
 * 시각화용 풀이 행은 trail 의 viz-solution 작업 산출물을 풀이로 쓰고, 삽입 목록은 같은 대상으로 요청한 것만
 * versions.insertions 버전부터, 그 뒤 나머지를 최근 것부터 담는다.
 */
export function replayInputOf(row, problem) {
  const r = row && row.result
  if (!r || !r.artifacts) return { skip: 'no-result' }
  if (!problem) return { skip: 'no-problem-file' }
  if (!Array.isArray(problem.samples) || !problem.samples.length) return { skip: 'no-samples' }
  const plan = r.artifacts.plan
  if (!plan || isTruncated(plan)) return { skip: 'no-plan' }
  const trail = r.trail || []
  const versions = r.versions || {}
  const viz = usedVizSolution(r)
  const target = viz ? 'viz-solution' : 'solution'
  let solutionCode = null
  if (viz) {
    const job = trail.find((e) => e.kind === 'job' && e.artifact && e.artifact.stage === 'viz-solution' && e.artifact.ver === versions['viz-solution'])
    if (!job) return { skip: 'no-viz-solution' }
    if (isTruncated(job.artifact.data)) return { skip: 'viz-solution-truncated' }
    solutionCode = job.artifact.data.code
  } else {
    solutionCode = r.artifacts.solution && r.artifacts.solution.code
  }
  if (!solutionCode) return { skip: 'no-solution' }
  if (r.record === 'kit') {
    const comp = kitCompositionOf(r)
    if (!comp) return { skip: 'no-composition' }
    const required = kitRequiredOf(r)
    return { record: 'kit', solutionCode, plan, composition: comp, required: required || [], requiredFound: !!required, ir: irOf(r), examples: problem.samples, seed: `${r.hash}:C`, target }
  }
  const targetOf = new Map()
  for (const e of trail) if (e.kind === 'request') for (const j of e.jobs || []) targetOf.set(j.jobId, e.target || 'solution')
  const jobs = trail.filter((e) => e.kind === 'job' && e.status === 'done' && e.artifact && e.artifact.stage === 'insertions' && (targetOf.get(e.jobId) || 'solution') === target)
  if (!jobs.length) return { skip: 'no-insertions' }
  const usable = jobs.filter((e) => !isTruncated(e.artifact.data) && Array.isArray(e.artifact.data.insertions)).reverse()
  if (!usable.length) return { skip: 'insertions-truncated' }
  const first = usable.filter((e) => e.artifact.ver === versions.insertions)
  const ordered = [...first, ...usable.filter((e) => !first.includes(e))]
  return {
    solutionCode,
    plan,
    insertionsList: ordered.map((e) => ({ ver: e.artifact.ver, data: e.artifact.data })),
    examples: problem.samples,
    seed: `${r.hash}:C`,
    target,
  }
}

/*
 * 문제 하나의 렌더러별 결과. images: { 이름: [{ head, metrics }] 또는 { error } }.
 * 반환: { 이름: { error } 또는 { outside, overlaps } } (지표는 그린 위치 중 가장 큰 값, 지표가 없는 렌더러는 null)
 */
export function rendererStats(images) {
  const out = {}
  for (const [name, list] of Object.entries(images || {})) {
    if (list && list.na) { out[name] = { na: true }; continue }
    if (!Array.isArray(list)) { out[name] = { error: (list && list.error) || 'no image' }; continue }
    const ms = list.map((im) => im.metrics).filter(Boolean)
    out[name] = ms.length
      ? { outside: Math.max(...ms.map((m) => m.outside)), overlaps: Math.max(...ms.map((m) => m.overlaps)) }
      : { outside: null, overlaps: null }
    // 3차원 무대 렌더러: 쓴 백엔드, 멈추기 전에 뜬 위치 수, 뜨지 못한 위치의 사유
    const bk = list.find((im) => im.backend)
    if (bk) {
      out[name].backend = bk.backend
      out[name].unsettled = list.filter((im) => im.settled === false).length
    }
    const errs = list.filter((im) => im.error).map((im) => im.error)
    if (errs.length) out[name].errors = errs
  }
  return out
}

/* 렌더러별로 예외가 난 문제, 캔버스 밖 노드가 있는 문제, 겹친 글자가 있는 문제의 id 목록 */
export function metricSummary(items, renderers) {
  const out = {}
  for (const name of renderers) {
    const m = { errors: [], outside: [], overlaps: [] }
    for (const it of items) {
      const r = it.ok && it.renderers ? it.renderers[name] : null
      if (!r || r.na) continue
      if (r.error) m.errors.push(it.id)
      if (r.outside > 0) m.outside.push(it.id)
      if (r.overlaps > 0) m.overlaps.push(it.id)
    }
    out[name] = m
  }
  return out
}

const judgeRowPass = (row) => !!(row.judge || judgeRow(row)).pass

/* 결과 행 중 재실행할 것: 저장된 판정(없으면 지금 기준)이 통과인 행 */
export function passRows(rows) {
  return rows.filter((row) => (row.judge || judgeRow(row)).pass)
}

async function startVite(o) {
  const { createServer } = await import('vite')
  const server = await createServer({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.js'),
    logLevel: 'warn',
    clearScreen: false,
    server: { host: 'localhost', port: o.port, strictPort: true, hmr: false },
  })
  await server.listen()
  return server
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// ---------- 과정 보고서 ----------

const NONE_TEXT = '기록 없음'
const CLIP = 6000

/* 결과 폴더의 감사 로그 줄. 설정 폴더 이름은 ai-eval.mjs 와 같이 label 의 특수 문자를 _ 로 바꾼 것이다 */
export function readAuditLines(resultsDir, label) {
  const dir = path.join(resultsDir, String(label || 'baseline').replace(/[^\w.-]+/g, '_'), 'logs')
  if (!existsSync(dir)) return []
  const out = []
  for (const f of readdirSync(dir).filter((n) => /^ai-audit-.*\.jsonl$/.test(n)).sort()) {
    for (const line of readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue
      try { out.push(JSON.parse(line)) } catch { /* 잘린 줄은 건너뛴다 */ }
    }
  }
  return out
}

/*
 * 감사 로그를 찾기 쉽게 나눈다: 작업 id 별 호출(stage)과 입력 목록(prompt, 계획 보정처럼 한 작업에 여러 줄일 수 있다),
 * 문제 hash 별 게이트 신호(signals), 선별(screen), 작업 id 가 없는 입력(접수 선별의 prompt)
 */
export function auditIndex(lines) {
  const stageByJob = new Map(), promptByJob = new Map(), signalsByHash = new Map(), screenByHash = new Map(), promptByHash = new Map()
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v) }
  for (const x of lines) {
    if (!x || typeof x !== 'object') continue
    if (x.event === 'stage' && x.jobId) stageByJob.set(x.jobId, x)
    else if (x.event === 'prompt' && x.jobId) push(promptByJob, x.jobId, x)
    else if (x.event === 'prompt' && x.hash) push(promptByHash, x.hash, x)
    else if (x.event === 'signals' && x.hash) push(signalsByHash, x.hash, x)
    else if (x.event === 'screen' && x.hash) push(screenByHash, x.hash, x)
  }
  return { stageByJob, promptByJob, signalsByHash, screenByHash, promptByHash }
}

/* 문제 하나의 최종 구성이 쓴 custom 구성 요소 [{ name, why }]. 키트 기록이 아니거나 없으면 빈 배열 */
export function customOf(row) {
  const r = row && row.result
  const c = r && r.record === 'kit' ? kitCompositionOf(r) : null
  return c && Array.isArray(c.custom) ? c.custom.filter((x) => x && typeof x.name === 'string').map((x) => ({ name: x.name, why: x.why || '' })) : []
}

/*
 * 문제 하나의 gaps(구성 요소로 그리지 못한 상태). 최종 구성(artifacts.composition)과 trail 의 composition 산출물 전부에서
 * 모으고 state, why 가 같은 것은 하나로. 반환: [{ ver, state, why, closest }]. ver 는 처음 나온 구성 버전(최종 구성은 null)
 */
export function gapsOf(row) {
  const r = row && row.result
  if (!r) return []
  const out = []
  const seen = new Set()
  const add = (list, ver) => {
    for (const g of Array.isArray(list) ? list : []) {
      if (!g || typeof g !== 'object') continue
      const k = `${g.state}\u0000${g.why}`
      if (seen.has(k)) continue
      seen.add(k)
      out.push({ ver, state: g.state ?? null, why: g.why ?? null, closest: g.closest ?? null })
    }
  }
  for (const e of r.trail || []) {
    if (e.kind === 'job' && e.artifact && e.artifact.stage === 'composition' && e.artifact.data && !isTruncated(e.artifact.data)) add(e.artifact.data.gaps, e.artifact.ver)
  }
  add(r.artifacts && r.artifacts.composition && r.artifacts.composition.gaps, null)
  return out
}

const clipText = (s, n = CLIP) => { const t = typeof s === 'string' ? s : JSON.stringify(s, null, 2); return t && t.length > n ? `${t.slice(0, n)}\n... (${t.length - n}자 생략)` : (t ?? '') }
const pre = (s) => `<pre>${esc(clipText(s))}</pre>`
const details = (label, body) => `<details><summary>${esc(label)}</summary>${body}</details>`
const usd = (x) => (typeof x === 'number' ? `$${x.toFixed(4)}` : '-')
const table = (head, rows) => (rows.length ? `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : `<p class="none">${NONE_TEXT}</p>`)

/* 입력 기록 목록(한 작업의 prompt 줄들). 비었으면 기록 없음 */
function promptsHtml(list) {
  if (!Array.isArray(list) || !list.length) return `<p class="none">입력: ${NONE_TEXT}</p>`
  return list.map(promptHtml).join('')
}

function promptHtml(p) {
  const blocks = table(['블록', '바이트', '캐시'], (p.blocks || []).map((b) => [esc(b.name), esc(b.bytes ?? ''), b.cached ? '예' : '']))
  const cats = Array.isArray(p.categories) && p.categories.length ? esc(p.categories.join(', ')) : NONE_TEXT
  return `<div class="in"><b>입력</b>${p.task ? ` (${esc(p.task)}, ${esc(p.model || '-')})` : ''} 유형 문서: ${cats}${blocks}${p.user ? details('사용자 메시지', pre(p.user)) : ''}</div>`
}

function compositionHtml(c, required) {
  const list = (label, items, fmtItem) => `<p><b>${label}</b></p>${Array.isArray(items) && items.length ? `<ul>${items.map((x) => `<li>${fmtItem(x)}</li>`).join('')}</ul>` : `<p class="none">${NONE_TEXT}</p>`}`
  return [
    list('구성 줄', c.scene, (s) => `<code>${esc(s)}</code>`),
    list('삽입', c.insertions, (x) => `${esc(x.afterLine)}줄 뒤 <code>${esc(x.call)}</code>`),
    list('보이지 않는 것(notShown)', c.notShown, (s) => esc(s)),
    list('불변식(claims)', c.claims, (x) => `<code>${esc(x.expr)}</code> ${esc(x.text)}`),
    list('근거(rationale)', c.rationale, (x) => `${esc(x.line)}번 줄: ${esc(x.text)}`),
    list('그리지 못한 상태(gaps)', c.gaps, (x) => `${esc(x.state)} - ${esc(x.why)}${x.closest ? ` (가장 가까운 구성 요소: ${esc(x.closest)})` : ''}`),
    list('모델이 쓴 구성 요소(custom)', c.custom, (x) => `<code>${esc(x.name)}</code> ${esc(x.why)}${details('코드', pre(x.code))}`),
    required ? list('역할(required)', required, (x) => `${esc(x.role)}: ${esc((x.types || []).join(', '))}`) : '',
  ].join('')
}

const DROP_TEXT = { invalid: '식 검사 위반', false: '거짓 또는 평가 예외', unchecked: '한 번도 평가되지 않음' }

/* 재실행에서 게이트가 거른 불변식. claims: { kept, dropped, inputs } 또는 null(구성에 불변식이 없음) */
export function claimsHtml(claims) {
  if (!claims) return `<p class="none">불변식: ${NONE_TEXT}</p>`
  const n = claims.inputs || {}
  const drop = (d) => {
    const det = d.detail || {}
    const where = det.first ? `, 입력 ${esc(det.first.run)} 프레임 ${esc(det.first.frame)} 줄 ${esc(det.first.line)}` : ''
    const why = det.code ? `, ${esc(det.code)}: ${esc(det.message)}` : det.error ? `, ${esc(det.error)}` : ''
    return [`<code>${esc(d.expr)}</code>`, esc(d.text), `${esc(DROP_TEXT[d.reason] || d.reason)}${where}${why}`]
  }
  return `<p><b>불변식</b> 검사한 입력: 예제 ${esc(n.examples ?? 0)}개, 무작위 ${esc(n.random ?? 0)}개</p>`
    + `<p>남음</p>${table(['식', '문장', '평가한 프레임'], (claims.kept || []).map((k) => [`<code>${esc(k.expr)}</code>`, esc(k.text), esc(k.checked)]))}`
    + `<p>버림</p>${table(['식', '문장', '사유'], (claims.dropped || []).map(drop))}`
}

/* 목록에 쓰는 불변식 한 줄 요약. claims 가 없으면 빈 문자열 */
export function claimsLine(claims) {
  if (!claims) return ''
  const n = claims.inputs || {}
  return `불변식 남음 ${(claims.kept || []).length}, 버림 ${(claims.dropped || []).length} (예제 ${n.examples ?? 0}, 무작위 ${n.random ?? 0})`
}

function outputHtml(a) {
  if (!a) return `<p class="none">출력: ${NONE_TEXT}</p>`
  const d = a.data
  if (isTruncated(d) && d && d.truncated) return `<p>출력이 하네스 기록 한도에서 잘렸다</p>${details('잘린 출력', pre(d.truncated))}`
  if (a.stage === 'composition') return `<div class="out"><b>출력</b>${compositionHtml(d || {}, a.required)}${details('JSON', pre(d))}</div>`
  if (a.stage === 'plan' && d) {
    const views = (d.views || []).map((v) => `${v.id}:${v.type}`).join(', ')
    return `<div class="out"><b>출력</b> 등급 ${esc(d.grade)}, 뷰 ${esc(views || '-')}${d.structureMissing ? `, 대표 자료구조 없음 ${esc(JSON.stringify(d.structureMissing))}` : ''}${details('JSON', pre(d))}</div>`
  }
  if (d && typeof d.code === 'string') return `<div class="out"><b>출력</b>${details(`코드 ${d.code.split('\n').length}줄`, pre(d.code))}${details('JSON', pre(d))}</div>`
  return `<div class="out"><b>출력</b>${details('JSON', pre(d))}</div>`
}

function gateHtml(name, g) {
  if (!g) return `<li>${esc(name)}: 돌지 않음</li>`
  const bad = (g.checks || []).filter((c) => !c.ok)
  return `<li>${esc(name)}: ${g.ok ? '통과' : `실패(${esc(g.failed)})`}${bad.map((c) => details(c.check, pre(c.detail))).join('')}</li>`
}

/*
 * 문제 하나의 과정 보고서 HTML. ctx: { audit(auditIndex 결과), item(재실행 결과 또는 null), label }.
 * trail 순서대로 요청과 작업(입력 기록, 출력, 호출 비용)을 놓고, 게이트 결과, 게이트 신호, 재실행 결과와 그림을 붙인다
 */
export function processHtml(row, ctx = {}) {
  const r = row.result || {}
  const audit = ctx.audit || auditIndex([])
  const item = ctx.item || null
  const judge = row.judge || null
  const steps = (r.trail || []).map((e) => {
    if (e.kind === 'request') {
      const f = e.failure ? `<p>수정 요청에 넣은 실패: <b>${esc(e.failure.kind)}</b></p>${pre(e.failure.detail)}` : ''
      return `<section class="req"><h3>요청 ${esc(e.stage)} / ${esc(e.mode)}${e.format ? ` / ${esc(e.format)}` : ''}${e.target ? ` / ${esc(e.target)}` : ''}</h3>${f}</section>`
    }
    if (e.kind === 'job') {
      const s = audit.stageByJob.get(e.jobId)
      const cost = s ? `입력 ${s.inputTokens ?? 0}, 출력 ${s.outputTokens ?? 0}, 캐시 읽기 ${s.cacheReadTokens ?? 0}, 캐시 쓰기 ${s.cacheWriteTokens ?? 0} 토큰, ${usd(s.costUsd)}` : `비용: ${NONE_TEXT}`
      const head = `작업 ${esc(e.task)}${e.artifact ? ` -> ${esc(e.artifact.stage)} v${esc(e.artifact.ver)}` : ''} (${esc((e.artifact && e.artifact.model) || (s && s.model) || '-')}) ${esc(e.status)}${Number.isInteger(e.ms) ? `, ${e.ms}ms` : ''}`
      const err = e.error ? pre(e.error) : ''
      return `<section class="job"><h4>${head}</h4><p class="cost">${cost}</p>${promptsHtml(audit.promptByJob.get(e.jobId))}${err}${e.status === 'done' ? outputHtml(e.artifact) : ''}</section>`
    }
    if (e.kind === 'apiError') return `<section class="err"><h4>API 거절 ${esc(e.method)}: ${esc(e.status)} ${esc(e.code)}${e.retryAfterSec ? `, ${esc(e.retryAfterSec)}초 뒤 재시도` : ''}</h4></section>`
    return `<section>${pre(e)}</section>`
  }).join('\n')
  const gates = r.gates ? `<ul>${['A', 'B', 'C'].map((k) => gateHtml(`게이트 ${k}`, r.gates[k])).join('')}</ul>` : `<p class="none">${NONE_TEXT}</p>`
  const signals = (audit.signalsByHash.get(r.hash) || []).flatMap((x) => x.gates || [])
  const sigTable = table(['게이트', '검사', '결과', '산출물', '시도', '코드'], signals.map((g) => [esc(g.gate), esc(g.check), esc(g.result), esc(`${g.stage ?? ''} v${g.ver ?? ''}`), esc(g.attempt ?? ''), esc(g.code ?? '')]))
  const calls = (row.cost && row.cost.pipeline && row.cost.pipeline.calls) || []
  const costTable = table(['작업', '모델', '입력', '출력', '캐시 읽기', '금액'], calls.map((c) => [esc(c.task), esc(c.model), esc(c.inputTokens), esc(c.outputTokens), esc(c.cacheReadTokens), usd(c.usd)]))
    + (calls.length ? `<p>합계 ${usd(calls.reduce((a, c) => a + (c.usd || 0), 0))}</p>` : '')
  let replay = `<p class="none">재실행하지 않았다</p>`
  if (item && item.stage === 'extract') replay = `<p>재실행할 입력을 꺼내지 못했다(${esc(item.reason)}). 키트 기록이 아니면 게이트 C 를 통과한 삽입 목록이, 키트 기록이면 구성이 있어야 한다</p>`
  else if (item && item.skipped) replay = `<p class="none">재실행하지 않았다(${esc(item.reason)})</p>`
  else if (item && !item.ok) replay = `<p class="fail">재실행 실패: ${esc(item.reason)}</p>${(item.attempts || []).map((a) => details(`시도 ${a.ver}: ${a.gate.failed || '통과'}`, pre(a.gate))).join('')}`
  else if (item) {
    const imgs = Object.entries(item.images || {}).filter(([, l]) => Array.isArray(l)).map(([name, l]) => `<tr><th>${esc(name)}</th>${l.map((im) => `<td><img src="${esc(path.basename(im.file))}" alt=""><span>${im.head}/${item.total}</span></td>`).join('')}</tr>`).join('')
    replay = `<p>${esc(item.record)} 기록, 돈 검사: ${esc((item.checks || []).join(', '))}${item.record === 'kit' ? `, 역할: ${item.required ? esc(item.required.map((x) => x.role).join(', ')) : '기록 없음(sceneMoves 로 검사)'}` : ''}</p>${item.record === 'kit' ? claimsHtml(item.claims) : ''}<table>${imgs}</table>`
  }
  const end = r.end ? `${esc(r.end.title || '')} ${esc(r.end.message || '')}` : ''
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(row.id)} 과정</title>
<style>body{font:13px system-ui,sans-serif;margin:16px;max-width:1100px}pre{background:#f4f4f4;padding:6px;white-space:pre-wrap;max-height:360px;overflow:auto}
section{border-left:3px solid #ccc;padding:2px 10px;margin:8px 0}.req{border-color:#68a}.job{border-color:#8a6}.err{border-color:#b55}
table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 6px;vertical-align:top}img{width:240px;display:block}.none{color:#888}.fail{color:#b00}.cost{color:#555}</style></head><body>
<p><a href="../index.html#${esc(row.id)}">재실행 목록으로</a></p>
<h1>${esc(row.id)}</h1>
<p>판정 ${judge ? (judge.pass ? '통과' : `실패(${esc(judge.reason)})`) : '-'}, 단계 ${esc(r.phase ?? '-')}, 등급 ${esc(r.grade ?? '-')}, 기록 ${esc(r.record || 'verbs')}${row.error ? `, 하네스 오류 ${esc(row.error)}` : ''}${end ? `<br>끝: ${end}` : ''}</p>
<h2>접수 선별 입력</h2>${promptsHtml(audit.promptByHash.get(r.hash))}
<h2>단계</h2>${steps || `<p class="none">${NONE_TEXT}</p>`}
<h2>게이트 결과(원래 실행)</h2>${gates}
<h2>게이트 신호(감사 로그)</h2>${sigTable}
<h2>호출 비용</h2>${costTable}
<h2>재실행</h2>${replay}
</body></html>
`
}

function renderIndex(meta, items, renderers) {
  const proc = (id) => ` <a href="${esc(id)}/process.html">과정</a>`
  const lists = Object.entries(meta.metrics || {}).map(([name, m]) => {
    const ids = (label, list) => (list.length ? `<li>${esc(name)} ${label}: ${list.map((id) => `<a href="#${esc(id)}">${esc(id)}</a>`).join(', ')}</li>` : '')
    return ids('예외', m.errors) + ids('캔버스 밖 노드', m.outside) + ids('겹친 글자', m.overlaps)
  }).join('')
  const head = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>replay ${esc(meta.results)}</title>
<style>body{font:13px system-ui,sans-serif;margin:16px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px;vertical-align:top}
img{width:240px;display:block}h2{margin:24px 0 8px}.fail{color:#b00}</style></head><body>
<h1>재실행 ${esc(path.basename(meta.results))}</h1><p>${esc(meta.summary)}</p>${lists ? `<ul>${lists}</ul>` : ''}`
  const body = items.map((it) => {
    if (it.skipped) return `<h2 id="${esc(it.id)}">${esc(it.id)}${proc(it.id)}</h2><p>재실행하지 않음(${esc(it.reason)})</p>`
    if (!it.ok) return `<h2 id="${esc(it.id)}">${esc(it.id)}${proc(it.id)}</h2><p class="fail">${esc(it.reason)}</p>`
    const rows = renderers.map((name) => {
      const imgs = it.images[name]
      if (imgs && imgs.na) return `<tr><th>${esc(name)}</th><td colspan="${FRACS.length}">해당 없음(키트 기록은 이 렌더러로 그리지 않는다)</td></tr>`
      if (!Array.isArray(imgs)) return `<tr><th>${esc(name)}</th><td colspan="${FRACS.length}" class="fail">${esc((imgs && imgs.error) || 'no image')}</td></tr>`
      const m = (im) => (im.metrics ? ` 밖 ${im.metrics.outside}, 겹침 ${im.metrics.overlaps}` : '')
      const bad = (im) => im.metrics && (im.metrics.outside || im.metrics.overlaps)
      return `<tr><th>${esc(name)}</th>${imgs.map((im) => `<td><img src="${esc(im.file)}" alt=""><span${bad(im) ? ' class="fail"' : ''}>${im.head}/${it.total}${m(im)}</span></td>`).join('')}</tr>`
    }).join('')
    const cl = it.record === 'kit' ? claimsLine(it.claims) : ''
    return `<h2 id="${esc(it.id)}">${esc(it.id)}${proc(it.id)}</h2><p>${esc(it.record)} 기록, ${esc(it.target)}, ${it.record === 'kit' ? `구성 ${esc(it.scene.join(' / '))}` : `insertions v${it.used}`}, 예제 ${it.sample}, 프레임 ${it.total}${cl ? `<br>${esc(cl)}` : ''}</p><table>${rows}</table>`
  }).join('\n')
  return `${head}${body}</body></html>\n`
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help || !o.results) {
    console.log('usage: node scripts/ai-replay.mjs <results folder> [--all] [--only ids] [--renderers legacy] [--problems dir] [--out dir] [--size 960x540] [--port 5176] [--chromium path] [--gpu]')
    return
  }
  const data = readJson(path.join(o.results, 'results.json'))
  const problemsDir = o.problems || (data.meta && data.meta.problemsDir && existsSync(data.meta.problemsDir) ? data.meta.problemsDir : path.join(ROOT, 'eval', 'problems'))
  const problems = loadProblems(problemsDir)
  let allRows = data.configs[0].rows
  if (o.only) allRows = allRows.filter((r) => o.only.has(r.id))
  const rows = o.all ? allRows : passRows(allRows)
  if (!allRows.length) throw new Error('no rows')
  const audit = auditIndex(readAuditLines(o.results, data.configs[0].label))
  const outDir = o.out || path.join(o.results, 'replay')
  mkdirSync(outDir, { recursive: true })

  const { chromium } = await import('playwright')
  let vite = null
  let browser = null
  const items = []
  try {
    vite = await startVite(o)
    // --gpu: 시스템 Chrome 을 GPU 인자로 띄운다(3차원 무대 렌더러가 WebGPU 로 그린다)
    const gpu = o.gpu ? { channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } : {}
    browser = await chromium.launch({ headless: true, ...gpu, ...(o.chromium ? { executablePath: o.chromium } : {}) })
    const page = await browser.newPage({ viewport: { width: Math.max(1280, o.W + 40), height: Math.max(720, o.H + 40) }, deviceScaleFactor: 1 })
    // 3차원 무대 렌더러의 그림은 페이지가 부르는 이 함수가 상자를 스크린숏으로 떠서 data URL 로 돌려준다
    await page.exposeFunction('agmShot', async (id) => `data:image/png;base64,${(await page.locator(`#${id}`).screenshot()).toString('base64')}`)
    page.on('pageerror', (e) => console.error(`[page] ${e.message}`))
    await page.goto(`http://localhost:${o.port}/eval/replay.html`, { timeout: 180000 })
    await page.waitForFunction(() => window.__agmReplay && window.__agmReplay.ready, null, { timeout: 60000 })
    const available = await page.evaluate(() => window.__agmReplay.renderers)
    const renderers = o.renderers || available
    console.log(`replay: ${rows.length} ${o.all ? '' : 'passing '}row(s) from ${o.results}, renderers ${renderers.join(',')}, problems ${problemsDir}`)

    for (const row of rows) {
      const input = replayInputOf(row, problems.get(row.id))
      if (input.skip) {
        items.push({ id: row.id, ok: false, record: (row.result && row.result.record) || 'verbs', stage: 'extract', reason: input.skip })
        console.log(`  ${row.id}: skip ${input.skip}`)
        continue
      }
      const job = { ...input, renderers, fracs: FRACS, W: o.W, H: o.H }
      // 3차원 무대 렌더러는 위치마다 GPU 렌더러를 새로 만든다. 한 페이지에 쌓이면 그림이 비거나 WebGL2 로 내려가므로 행마다 페이지를 새로 연다
      if (renderers.some((n) => n.startsWith('stage')) && items.length) {
        await page.reload()
        await page.waitForFunction(() => window.__agmReplay && window.__agmReplay.ready, null, { timeout: 60000 })
      }
      let res
      try {
        res = await Promise.race([
          page.evaluate(([j]) => window.__agmReplay.replayRow(j), [job]),
          new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ROW_TIMEOUT_MS}ms`)), ROW_TIMEOUT_MS)),
        ])
      } catch (e) {
        items.push({ id: row.id, ok: false, record: (row.result && row.result.record) || 'verbs', stage: 'error', reason: e.message })
        console.log(`  ${row.id}: error ${e.message}`)
        // 멈춘 페이지는 버리고 새로 연다
        await page.reload()
        await page.waitForFunction(() => window.__agmReplay && window.__agmReplay.ready, null, { timeout: 60000 })
        continue
      }
      if (!res.ok) {
        const last = res.attempts[res.attempts.length - 1]
        const failed = last ? last.gate.failed : 'unknown'
        items.push({ id: row.id, ok: false, record: input.record || 'verbs', stage: 'gateC', failed, reason: `gate C failed: ${failed}`, attempts: res.attempts })
        console.log(`  ${row.id}: gate C failed (${res.attempts.map((a) => `v${a.ver}:${a.gate.failed}`).join(', ')})`)
        continue
      }
      const dir = path.join(outDir, row.id)
      mkdirSync(dir, { recursive: true })
      const total = res.envelope ? res.envelope.frames.length : 0
      const sample = res.envelope && res.envelope.meta && Number.isInteger(res.envelope.meta.sample) ? res.envelope.meta.sample : 0
      if (res.envelope) writeFileSync(path.join(dir, 'envelope.json'), JSON.stringify(res.envelope), 'utf8')
      const images = {}
      for (const [name, list] of Object.entries(res.images || {})) {
        if (!Array.isArray(list)) { images[name] = list; continue }
        images[name] = list.map((im, k) => {
          if (!im.png) return { head: im.head, error: im.error || 'no image', metrics: null }
          const file = `${name}-${String(Math.round(FRACS[k] * 100)).padStart(3, '0')}.png`
          writeFileSync(path.join(dir, file), Buffer.from(im.png.split(',')[1], 'base64'))
          return { head: im.head, file: `${row.id}/${file}`, metrics: im.metrics || null, ...(im.backend ? { backend: im.backend, settled: im.settled } : {}) }
        })
      }
      items.push({ id: row.id, ok: true, record: input.record || 'verbs', scene: input.record === 'kit' ? input.composition.scene : null, required: input.record === 'kit' && input.requiredFound ? input.required : null, claims: input.record === 'kit' ? res.claims || null : null, irFound: input.record === 'kit' ? !!input.ir : null, checks: res.attempts.length ? res.attempts[res.attempts.length - 1].gate.ran : [], target: input.target, used: res.used, sample, total, images, renderers: rendererStats(images), attempts: res.attempts })
      console.log(`  ${row.id}: ok ${input.record === 'kit' ? 'kit composition' : `insertions v${res.used}`}, ${total} frame(s)`)
    }

    const ok = items.filter((x) => x.ok).length
    const byReason = {}
    for (const x of items.filter((i) => !i.ok)) byReason[`${x.stage}:${x.failed || x.reason}`] = (byReason[`${x.stage}:${x.failed || x.reason}`] || 0) + 1
    const metrics = metricSummary(items, renderers)
    const metricText = Object.entries(metrics).map(([name, m]) => `${name}: 예외 ${m.errors.length}, 캔버스 밖 노드가 있는 문제 ${m.outside.length}, 겹친 글자가 있는 문제 ${m.overlaps.length}`).join(' / ')
    const byRecord = {}
    for (const x of items) byRecord[x.record || 'verbs'] = (byRecord[x.record || 'verbs'] || 0) + 1
    const summary = `${o.all ? '재실행한 행' : '통과 행'} ${rows.length}개(${Object.entries(byRecord).map(([k, n]) => `${k} ${n}`).join(', ')}) 중 그림 ${ok}개, 실패 ${rows.length - ok}개${Object.keys(byReason).length ? ` (${Object.entries(byReason).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}${metricText ? `. ${metricText}` : ''}`
    // 과정 보고서: 재실행 여부와 무관하게 모든 행
    const byId = new Map(items.map((x) => [x.id, x]))
    const entries = allRows.map((row) => byId.get(row.id) || { id: row.id, ok: false, skipped: true, record: (row.result && row.result.record) || 'verbs', reason: judgeRowPass(row) ? '선택되지 않음' : '통과 행이 아님(--all 로 재실행)' })
    const gaps = []
    for (const row of allRows) {
      const dir = path.join(outDir, row.id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'process.html'), processHtml(row, { audit, item: entries.find((x) => x.id === row.id) }), 'utf8')
      const g = gapsOf(row)
      const it = entries.find((x) => x.id === row.id)
      it.gaps = g
      gaps.push({ id: row.id, gaps: g })
    }
    const claims = items.filter((x) => x.ok && x.record === 'kit').map((x) => ({ id: x.id, claims: x.claims }))
    // 모델이 쓴 구성 요소 목록(승격 후보). scripts/kit-promote.mjs 가 이 id 와 name 으로 초안을 쓴다
    const custom = allRows.map((row) => ({ id: row.id, custom: customOf(row) })).filter((x) => x.custom.length)
    writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ results: o.results, problemsDir, renderers, fracs: FRACS, size: [o.W, o.H], total: rows.length, ok, byRecord, byReason, metrics, gaps, claims, custom, items: entries.map(({ images, ...rest }) => rest) }, null, 2), 'utf8')
    writeFileSync(path.join(outDir, 'index.html'), renderIndex({ results: o.results, summary, metrics }, entries, renderers), 'utf8')
    console.log(summary)
    console.log(`index: ${path.join(outDir, 'index.html')}`)
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (vite) await vite.close().catch(() => {})
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
