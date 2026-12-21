// 재생 단계 그림 비전 판정 도구(평가 전용, 운영 경로에 넣지 않는다).
// ai-record.mjs --render 가 만든 단계 그림(<steps>/<id>/sample-1/stage-NNN.png)에서 4~8장(첫 단계, 변화가 큰 중간, 마지막)을 골라
// steps.md 와 함께 Claude 에 보내고, 눈 검토 점검표 항목마다 { 항목, 판정, 근거 프레임 } 을 구조화 출력으로 받는다.
//
// node scripts/ai-vision-judge.mjs <steps 폴더> [--only id,...] [--labels labels.json] [--out 폴더]
//   [--model claude-opus-5-5] [--effort medium] [--frames 8] [--max-usd 2] [--ai-dir ../allgomath-ai] [--env-file <.env>]
//   [--exclude A,F] [--score-only] [--dry-run]
// --labels 를 주면 사람 판정(labels.json)과 항목별 일치율을 낸다. --score-only 는 API 를 부르지 않고 저장된 판정만 다시 집계한다.
// --dry-run 은 고른 프레임과 예상 금액만 쓴다. 출력: <out>/<id>.json, <out>/summary.json, <out>/vision.md

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inflateSync } from 'node:zlib'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 점검표(docs 의 눈 검토와 같은 항목). F(전환)는 정지 그림으로 볼 수 없어 판정하지 않는다
export const ITEMS = {
  A: '핵심 구조: 알고리즘이 실제로 다루는 자료 구조(dp 표, 그래프, 힙, 창 등)가 뷰로 보인다',
  B: '단계마다 보이는 변화: 단계마다 그 줄의 코드와 맞는 변화가 보이고, 핵심 과정이 기록돼 결과가 갑자기 나타나지 않는다',
  C: '읽고 쓰는 칸 강조: 읽거나 쓰는 칸·노드가 강조되고, 포인터·색인이 지금 자리를 가리키며(이전 자리에 남으면 실패), 현재 표시는 지금 것 하나, path 는 답에만 쓴다',
  D: '값과 최종 답: 보이는 값이 맞고 읽히며, 마지막 단계에 기대 출력(최종 답)이 화면에 있다',
  E: '가독성: 글자가 읽히고 겹치지 않으며, 숫자가 잘리지 않고(보초값이 100000.. 로 잘림 등), 칸이 너무 작지 않다',
  G: '기타: 위에 없는 잘못',
}
// 판정에서 빼는 항목. F 는 정지 그림으로 볼 수 없고, G 는 사람 판정과 맞지 않아 뺐다(측정은 --labels 를 준 실행의 summary.json agreement)
export const DEFAULT_EXCLUDED = ['F', 'G']

// 단가($/1M 토큰). allgomath-ai config/ai-guard.yml 의 pricing 과 같은 값
const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
}
// Opus 5.5 는 thinking 을 끌 수 없고 thinking 토큰도 이 상한에 든다
const MAX_TOKENS = 16000
// 1920x1080 그림 한 장의 입력 토큰 상한 추정(예약액 계산용). 실제 금액은 응답의 usage 로 계산한다
const IMAGE_TOKENS_EST = 2800

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))

/* 저장소 옆의 allgomath-ai. 워크트리(wt/<이름>)에서 돌리면 한 단계 위의 allgomath-ai 를 쓴다 */
function defaultAiDir() {
  const near = path.resolve(ROOT, '..', 'allgomath-ai')
  const far = path.resolve(ROOT, '..', '..', 'allgomath-ai')
  return existsSync(path.join(near, 'package.json')) || !existsSync(path.join(far, 'package.json')) ? near : far
}

/* 판정 입력에서 steps.md 의 결정론 점검 결과("점검:" 절)와 그림 경로 절을 뺀다. 비전 판정이 점검 결과를 따라 쓰지 않게 한다 */
export function stripChecks(md) {
  const out = []; let skip = false
  for (const line of md.split('\n')) {
    if (/^점검:\s*$/.test(line) || /^## 단계 그림/.test(line)) { skip = true; continue }
    if (skip && /^## /.test(line)) skip = false
    if (!skip) out.push(line)
  }
  return out.join('\n')
}

function parseArgs(argv) {
  const o = {
    steps: null, only: null, labels: null, out: null, model: 'claude-opus-5-5', effort: 'medium', frames: 8, maxUsd: 2,
    aiDir: process.env.ALLGOMATH_AI_DIR || defaultAiDir(), envFile: null,
    exclude: null, scoreOnly: false, dryRun: false, help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const need = () => { if (argv[i + 1] == null) throw new Error(`${a} needs a value`); return argv[++i] }
    if (a === '--help' || a === '-h') o.help = true
    else if (a === '--only') o.only = new Set(need().split(',').map((x) => x.trim()).filter(Boolean))
    else if (a === '--labels') o.labels = path.resolve(need())
    else if (a === '--out') o.out = path.resolve(need())
    else if (a === '--model') o.model = need()
    else if (a === '--effort') o.effort = need()
    else if (a === '--frames') o.frames = Math.max(4, Math.min(8, Number(need()) || 8))
    else if (a === '--max-usd') o.maxUsd = Number(need())
    else if (a === '--ai-dir') o.aiDir = path.resolve(need())
    else if (a === '--env-file') o.envFile = path.resolve(need())
    else if (a === '--exclude') o.exclude = need().split(',').map((x) => x.trim()).filter(Boolean)
    else if (a === '--score-only') o.scoreOnly = true
    else if (a === '--dry-run') o.dryRun = true
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else o.steps = path.resolve(a)
  }
  if (!o.envFile) o.envFile = path.join(o.aiDir, '.env')
  if (!o.out && o.steps) o.out = path.join(path.dirname(o.steps), 'vision')
  if (!o.exclude) o.exclude = DEFAULT_EXCLUDED
  return o
}

/* 8비트 RGB/RGBA, 비인터레이스 PNG 를 화소 배열로 푼다. 단계 그림 비교에만 쓴다 */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png')
  let pos = 8; let width = 0; let height = 0; let channels = 0; const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString('ascii', pos + 4, pos + 8); const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      const depth = data[8]; const color = data[9]; const interlace = data[12]
      if (depth !== 8 || interlace !== 0 || (color !== 2 && color !== 6)) throw new Error('unsupported png format')
      channels = color === 2 ? 3 : 4
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat)); const stride = width * channels; const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x]; const a = x >= channels ? out[dst + x - channels] : 0; const b = y ? out[dst + x - stride] : 0
      const c = y && x >= channels ? out[dst + x - stride - channels] : 0
      let p
      if (f === 0) p = 0
      else if (f === 1) p = a
      else if (f === 2) p = b
      else if (f === 3) p = (a + b) >> 1
      else { const q = a + b - c; const pa = Math.abs(q - a); const pb = Math.abs(q - b); const pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      out[dst + x] = (v + p) & 255
    }
  }
  return { width, height, channels, data: out }
}

/* 두 그림에서 4화소 간격으로 표본을 떠 색이 달라진 표본의 비율 */
export function changeRatio(p, q) {
  if (!p || !q || p.width !== q.width || p.height !== q.height) return 1
  let diff = 0; let n = 0
  for (let y = 0; y < p.height; y += 4) {
    for (let x = 0; x < p.width; x += 4) {
      const i = (y * p.width + x) * p.channels; const j = (y * q.width + x) * q.channels
      n++
      if (Math.abs(p.data[i] - q.data[j]) + Math.abs(p.data[i + 1] - q.data[j + 1]) + Math.abs(p.data[i + 2] - q.data[j + 2]) > 30) diff++
    }
  }
  return n ? diff / n : 0
}

/* 첫 단계(stage-001, 없으면 000), 마지막, 직전 그림과 차이가 큰 중간 그림을 골라 번호 순으로 돌려준다 */
export function pickFrames(ratios, count) {
  const last = ratios.length - 1
  if (last <= 0) return [0]
  const first = last >= 1 ? 1 : 0
  const chosen = new Set([first, last])
  const mid = []
  for (let k = first + 1; k < last; k++) mid.push([k, ratios[k]])
  mid.sort((x, y) => y[1] - x[1] || x[0] - y[0])
  // 첫 순회는 이미 고른 그림의 바로 옆 번호를 건너뛰어 앞쪽 단계에 몰리지 않게 하고, 남은 자리는 둘째 순회로 채운다
  for (const [k] of mid) { if (chosen.size >= count) break; if (!chosen.has(k - 1) && !chosen.has(k + 1)) chosen.add(k) }
  for (const [k] of mid) { if (chosen.size >= count) break; chosen.add(k) }
  return [...chosen].sort((x, y) => x - y)
}

function stageFiles(dir) {
  const sampleDir = path.join(dir, 'sample-1')
  if (!existsSync(sampleDir)) return []
  return readdirSync(sampleDir).filter((n) => /^stage-\d{3}\.png$/.test(n)).sort().map((n) => path.join(sampleDir, n))
}

export function outputSchema() {
  const ids = Object.keys(ITEMS)
  return {
    type: 'object',
    additionalProperties: false,
    required: ['items', 'verdict'],
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['item', 'verdict', 'severity', 'frames', 'reason'],
          properties: {
            item: { type: 'string', enum: ids },
            verdict: { type: 'string', enum: ['pass', 'fail'] },
            severity: { type: 'string', enum: ['none', 'low', 'mid', 'high'] },
            frames: { type: 'array', items: { type: 'integer' } },
            reason: { type: 'string' },
          },
        },
      },
      verdict: { type: 'string', enum: ['ok', 'defect'] },
    },
  }
}

export function systemPrompt() {
  return [
    '당신은 알고리즘 재생 화면을 검토한다. 단계 그림 몇 장과 단계 표(steps.md)를 받고 점검표 항목마다 판정한다.',
    '점검표:',
    ...Object.entries(ITEMS).map(([k, v]) => `- ${k} ${v}`),
    '심각도: high = 보는 사람이 잘못 이해하거나 알고리즘을 따라갈 수 없다. mid = 눈에 띄지만 알고리즘은 따라갈 수 있다. low = 겉모양만의 문제. none = 문제 없음.',
    '항목 판정은 high 나 mid 문제가 있으면 fail, 아니면 pass 다. 전체 판정은 high 가 하나라도 있으면 defect, 아니면 ok 다.',
    '받은 그림은 전체 단계의 일부다. 그림 사이 단계는 단계 표로만 안다. 그림에서 확인할 수 없는 것은 단계 표로 추정하지 말고 pass 로 두고 reason 에 확인할 수 없다고 적는다.',
    'frames 에는 근거가 된 그림의 단계 번호(stage-NNN 의 NNN)를 적는다. reason 은 어느 뷰의 어느 칸이 몇 단계에서 어떤지 한국어 한두 문장으로 쓴다.',
    '모든 항목(A, B, C, D, E, G)을 한 번씩 낸다.',
  ].join('\n')
}

function priceOf(model) { return PRICES[model] || PRICES['claude-opus-5-5'] }

export function usdOf(model, usage) {
  const p = priceOf(model)
  return ((usage.input_tokens || 0) * p.input + (usage.output_tokens || 0) * p.output
    + (usage.cache_read_input_tokens || 0) * p.cacheRead + (usage.cache_creation_input_tokens || 0) * p.cacheWrite) / 1e6
}

function reserveOf(model, textBytes, nImages) {
  const p = priceOf(model)
  return ((textBytes / 3 + nImages * IMAGE_TOKENS_EST) * p.input + MAX_TOKENS * p.output) / 1e6
}

async function loadSdk(aiDir, envFile) {
  const req = createRequire(path.join(aiDir, 'package.json'))
  const mod = await import(pathToFileURL(req.resolve('@anthropic-ai/sdk')).href)
  if (!process.env.ANTHROPIC_API_KEY) {
    if (!existsSync(envFile)) throw new Error(`${envFile} not found. Give the file with ANTHROPIC_API_KEY by --env-file`)
    process.loadEnvFile(envFile)
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is empty')
  return new mod.default()
}

/* 항목별 판정을 { A: {...} } 형태로 바꾸고, 뺀 항목을 제외한 전체 판정을 다시 계산한다 */
export function normalizeJudgement(raw, exclude) {
  const items = {}
  for (const it of raw.items || []) {
    if (!ITEMS[it.item] || items[it.item]) continue
    items[it.item] = { verdict: it.verdict, severity: it.severity === 'none' ? null : it.severity, frames: it.frames, reason: it.reason }
  }
  const kept = Object.entries(items).filter(([k]) => !exclude.includes(k))
  const verdict = kept.some(([, v]) => v.verdict === 'fail' && v.severity === 'high') ? 'defect' : 'ok'
  return { items, verdict, modelVerdict: raw.verdict }
}

/* 사람 판정(labels.json)과 항목별·문제별 일치 */
export function agreement(judged, labels, exclude) {
  const byId = new Map((labels.problems || []).map((p) => [p.id, p]))
  const items = {}
  for (const k of Object.keys(ITEMS)) items[k] = { n: 0, agree: 0, humanFail: 0, judgeFail: 0, bothFail: 0 }
  const problem = { n: 0, agree: 0, rows: [] }
  for (const j of judged) {
    const h = byId.get(j.id)
    if (!h) continue
    for (const k of Object.keys(ITEMS)) {
      const hv = h.items?.[k]?.verdict; const jv = j.items?.[k]?.verdict
      if (!hv || !jv) continue
      const s = items[k]; s.n++
      if (hv === jv) s.agree++
      if (hv === 'fail') s.humanFail++
      if (jv === 'fail') s.judgeFail++
      if (hv === 'fail' && jv === 'fail') s.bothFail++
    }
    problem.n++
    if (h.verdict === j.verdict) problem.agree++
    problem.rows.push({ id: j.id, human: h.verdict, judge: j.verdict })
  }
  for (const s of Object.values(items)) s.rate = s.n ? s.agree / s.n : null
  problem.rate = problem.n ? problem.agree / problem.n : null
  return { items, problem, excluded: exclude }
}

function pct(x) { return x == null ? '-' : `${Math.round(x * 100)}%` }

function writeReport(o, judged, agree, totals) {
  const lines = ['# 비전 판정', '', `- 단계 그림: ${o.steps}`, `- 모델: ${o.model}, effort ${o.effort}, 그림 최대 ${o.frames}장`,
    `- 판정에서 뺀 항목: ${o.exclude.join(', ') || '없음'}`,
    `- 금액: 합계 $${totals.usd.toFixed(4)}, 문제당 $${(totals.usd / Math.max(1, judged.length)).toFixed(4)}, 문제 ${judged.length}`, '',
    '| 문제 | 판정 | 실패 항목 | 그림 | 금액 | 시간(초) |', '|---|---|---|---|---|---|']
  for (const j of judged) {
    const fails = Object.entries(j.items).filter(([, v]) => v.verdict === 'fail').map(([k, v]) => `${k}(${v.severity})`).join(' ')
    lines.push(`| ${j.id} | ${j.verdict} | ${fails || '-'} | ${j.frames.join(',')} | $${(j.usd || 0).toFixed(4)} | ${((j.ms || 0) / 1000).toFixed(1)} |`)
  }
  if (agree) {
    lines.push('', '## 사람 판정과 일치', '', `- 문제 판정(ok/defect) 일치: ${agree.problem.agree}/${agree.problem.n} (${pct(agree.problem.rate)})`, '',
      '| 항목 | 비교 수 | 일치 | 일치율 | 사람 fail | 판정 fail | 둘 다 fail |', '|---|---|---|---|---|---|---|')
    for (const [k, s] of Object.entries(agree.items)) lines.push(`| ${k} | ${s.n} | ${s.agree} | ${pct(s.rate)} | ${s.humanFail} | ${s.judgeFail} | ${s.bothFail} |`)
  }
  writeFileSync(path.join(o.out, 'vision.md'), lines.join('\n') + '\n')
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help || !o.steps) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 9).join('\n')); return }
  mkdirSync(o.out, { recursive: true })
  const ids = readdirSync(o.steps).filter((n) => existsSync(path.join(o.steps, n, 'steps.md')) && (!o.only || o.only.has(n))).sort()
  const labels = o.labels ? readJson(o.labels) : null
  const judged = []; const totals = { usd: 0 }
  let client = null
  for (const id of ids) {
    const outFile = path.join(o.out, `${id}.json`)
    if (o.scoreOnly) {
      if (existsSync(outFile)) { const j = readJson(outFile); Object.assign(j, normalizeJudgement({ items: Object.entries(j.items).map(([item, v]) => ({ item, ...v, severity: v.severity || 'none' })), verdict: j.modelVerdict }, o.exclude)); judged.push(j); totals.usd += j.usd || 0 }
      continue
    }
    const files = stageFiles(path.join(o.steps, id))
    if (!files.length) { console.log(`${id}: no stage images, skipped`); continue }
    const pngs = files.map((f) => decodePng(readFileSync(f)))
    const ratios = pngs.map((p, k) => (k ? changeRatio(pngs[k - 1], p) : 1))
    const frames = pickFrames(ratios, o.frames)
    const stepsMd = stripChecks(readFileSync(path.join(o.steps, id, 'steps.md'), 'utf8'))
    const reserve = reserveOf(o.model, Buffer.byteLength(stepsMd) + 2000, frames.length)
    if (o.dryRun) { console.log(`${id}: frames ${frames.join(',')} of ${files.length - 1}, reserve $${reserve.toFixed(4)}`); continue }
    if (totals.usd + reserve > o.maxUsd) { console.log(`${id}: stop, spent $${totals.usd.toFixed(4)} + reserve $${reserve.toFixed(4)} > --max-usd ${o.maxUsd}`); break }
    client ??= await loadSdk(o.aiDir, o.envFile)
    const content = [{ type: 'text', text: `<steps_md>\n${stepsMd.replaceAll('</', '&lt;/')}\n</steps_md>\n아래는 단계 그림 ${frames.length}장이다(전체 ${files.length - 1}단계, stage-000 은 시작 전).` }]
    for (const k of frames) {
      content.push({ type: 'text', text: `stage-${String(k).padStart(3, '0')}` })
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: readFileSync(files[k]).toString('base64') } })
    }
    const t0 = Date.now()
    const stream = client.beta.messages.stream({
      model: o.model, max_tokens: MAX_TOKENS, system: systemPrompt(), messages: [{ role: 'user', content }],
      output_config: { effort: o.effort, format: { type: 'json_schema', schema: outputSchema() } },
      ...(o.model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    })
    const msg = await stream.finalMessage()
    const ms = Date.now() - t0
    const usd = usdOf(msg.model || o.model, msg.usage)
    totals.usd += usd
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') { console.log(`${id}: ${msg.stop_reason}, $${usd.toFixed(4)}`); continue }
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
    const j = { id, model: msg.model || o.model, effort: o.effort, frames, steps: files.length - 1, ...normalizeJudgement(JSON.parse(text), o.exclude),
      usage: msg.usage, usd, ms }
    writeFileSync(outFile, JSON.stringify(j, null, 2) + '\n')
    judged.push(j)
    console.log(`${id}: ${j.verdict}, $${usd.toFixed(4)}, ${(ms / 1000).toFixed(1)}s`)
  }
  if (o.dryRun) return
  const agree = labels ? agreement(judged, labels, o.exclude) : null
  const summary = { steps: o.steps, model: o.model, effort: o.effort, frames: o.frames, excluded: o.exclude, problems: judged.length,
    usd: totals.usd, usdPerProblem: totals.usd / Math.max(1, judged.length),
    passRate: judged.length ? judged.filter((j) => j.verdict === 'ok').length / judged.length : null,
    results: judged.map((j) => ({ id: j.id, verdict: j.verdict, fails: Object.keys(j.items).filter((k) => j.items[k].verdict === 'fail' && !o.exclude.includes(k)), usd: j.usd, ms: j.ms })),
    agreement: agree }
  writeFileSync(path.join(o.out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
  writeReport(o, judged, agree, totals)
  console.log(`total $${totals.usd.toFixed(4)}, ${judged.length} problems -> ${o.out}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e?.message || e); process.exitCode = 1 })
}
