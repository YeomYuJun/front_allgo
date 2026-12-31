// AI Problem Lab 평가 도구(docs/10 6.5절). 평가 세트(eval/problems/*.json) 전체를 로컬 평가 서버
// (allgomath-ai 의 dist/eval/main.js)와 헤드리스 chromium 의 실제 게이트·sandbox 로 돌리고 결과를 eval/out/ 에 쓴다.
// 사용법과 옵션은 eval/README.md.

import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyRow, classifySummary, classifyText, splitNotShown, kitGrade, CLASSES, ITEM_CLASSES } from '../src/lib/evalClassify.js'
import { replayQuality } from './ai-quality.mjs'
import { FRACS, kitCompositionOf } from './ai-replay.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GRADES = ['FULL', 'PARTIAL', 'NONE']
const RANK = { NONE: 0, PARTIAL: 1, FULL: 2 }
const VIEW_TYPES = ['array1d', 'array2d', 'graph', 'tree', 'stack', 'queue', 'heap', 'map', 'scalars', 'intervals', 'log']
export const CATEGORIES = [
  'impl-sim', 'sorting', 'binary-search', 'parametric-search', 'two-pointers', 'sliding-window', 'prefix-sum',
  'greedy', 'dp-1d', 'dp-2d', 'dp-knapsack', 'dp-interval', 'grid-search', 'graph-traversal', 'shortest-path',
  'mst', 'topo-sort', 'union-find', 'range-tree', 'stack', 'queue-deque', 'heap', 'string', 'number-theory', 'backtracking',
]
const NEGATIVE = 'negative'
// 25개 유형에 들지 않는 문제(검증 세트의 그 밖의 유형). 세트 목록의 dir 폴더에만 두므로 주 세트 집계와 카탈로그의 유형 목록에는 들어가지 않는다
const OTHER = 'other'
// 교체해 평가 세트에서 뺀 문제. 실행과 집계에서 빼고 카탈로그 이력에만 남긴다
const RETIRED = 'retired'
const SOURCES = ['operator', 'licensed', 'boj']
const BOJ_INTERVAL_MS = 2000
const TIERS = ['easy', 'medium', 'hard']
// 키트 경로 설정(--scene). 하네스가 useAiPipeline 의 scene 옵션으로 넘긴다
export const SCENES = ['off', 'fallback', 'prefer']
// 틀린 변형 설정(--mistake). 하네스가 useAiPipeline 의 mistake 옵션으로 넘긴다
export const MISTAKES = ['off', 'on']
// 실행 규모(--scale). 기준은 eval/README.md 의 "실행 규모"
export const SCALES = ['smoke', 'sample', 'full']
// 표본 규모가 읽는 세트 목록 파일(eval/sets/<이름>.txt)
const SAMPLE_SETS = ['sample-main', 'sample-hard']
// 같은 규모 직전 실행보다 지표가 이 폭(비율)보다 더 내려가면 종료 코드 2
const TOLERANCE = 0.02
// 실제 API 총액 상한(금액 원장 eval/out/spend-YYYY-MM.md 의 누계 기준). --total-cap 으로 바꾼다
const TOTAL_CAP_USD = 80
// 통과 목표: 전체(negative 제외) 95%, 분류마다 75%(4문제 중 3)
const TARGET_ALL = 0.95
const TARGET_CATEGORY = 0.75

// ---------- 인자 ----------

function parseArgs(argv) {
  const o = {
    problems: path.join(ROOT, 'eval', 'problems'),
    aiDir: process.env.ALLGOMATH_AI_DIR || path.resolve(ROOT, '..', 'allgomath-ai'),
    dryRun: false,
    // 모델 호출을 구독으로 로그인한 Claude Code CLI(claude -p)로 대신한다(--model-source cli). API 금액이 들지 않는다
    cli: false,
    limit: null,
    maxUsd: null,
    routing: null,
    compare: [],
    only: null,
    audit: true,
    out: null,
    port: 5175,
    aiPort: 8091,
    adminPort: 9191,
    chromium: process.env.AGM_EVAL_CHROMIUM || null,
    category: null,
    tier: null,
    baseline: null,
    rescore: null,
    qualityReplay: [],
    feRoot: ROOT,
    envFile: null,
    totalCap: TOTAL_CAP_USD,
    importBoj: null,
    concurrency: 1,
    scene: 'off',
    mistake: 'off',
    custom: 'off',
    catalog: path.resolve(ROOT, '..', 'docs', 'ai-eval-catalog.md'),
    scale: null,
    sets: [],
    tolerance: TOLERANCE,
    smokeResults: [],
    render: true,
    replayGates: 'off',
    vision: [],
    problemsGiven: false,
  }
  const list = (s) => new Set(s.split(',').map((x) => x.trim()).filter(Boolean))
  const need = (i) => {
    if (argv[i + 1] == null) throw new Error(`${argv[i]} needs a value`)
    return argv[i + 1]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run') o.dryRun = true
    else if (a === '--model-source') {
      const v = need(i++)
      if (v !== 'api' && v !== 'cli') throw new Error('--model-source must be api or cli')
      o.cli = v === 'cli'
    }
    else if (a === '--no-audit') o.audit = false
    else if (a === '--problems') { o.problems = path.resolve(need(i++)); o.problemsGiven = true }
    else if (a === '--scale') o.scale = need(i++)
    else if (a === '--set') o.sets = need(i++).split(',').map((x) => x.trim()).filter(Boolean)
    else if (a === '--tolerance') o.tolerance = Number(need(i++))
    else if (a === '--smoke-results') o.smokeResults = need(i++).split(',').map((x) => path.resolve(x.trim())).filter(Boolean)
    else if (a === '--no-render') o.render = false
    else if (a === '--replay-gates') o.replayGates = need(i++)
    else if (a === '--vision') o.vision = need(i++).split(',').map((x) => path.resolve(x.trim())).filter(Boolean)
    else if (a === '--ai-dir') o.aiDir = path.resolve(need(i++))
    else if (a === '--limit') o.limit = Number(need(i++))
    else if (a === '--max-usd') o.maxUsd = Number(need(i++))
    else if (a === '--routing') o.routing = need(i++)
    else if (a === '--compare') o.compare = need(i++).split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--only') o.only = new Set(need(i++).split(',').map((s) => s.trim()))
    else if (a === '--out') o.out = path.resolve(need(i++))
    else if (a === '--port') o.port = Number(need(i++))
    else if (a === '--ai-port') o.aiPort = Number(need(i++))
    else if (a === '--admin-port') o.adminPort = Number(need(i++))
    else if (a === '--chromium') o.chromium = need(i++)
    else if (a === '--category') o.category = list(need(i++))
    else if (a === '--tier') o.tier = list(need(i++))
    else if (a === '--baseline') o.baseline = path.resolve(need(i++))
    else if (a === '--rescore') o.rescore = path.resolve(need(i++))
    else if (a === '--quality-replay') o.qualityReplay = need(i++).split(',').map((x) => path.resolve(x.trim()))
    else if (a === '--fe-root') o.feRoot = path.resolve(need(i++))
    else if (a === '--env-file') o.envFile = path.resolve(need(i++))
    else if (a === '--total-cap') o.totalCap = Number(need(i++))
    else if (a === '--concurrency') o.concurrency = Number(need(i++))
    else if (a === '--scene') o.scene = need(i++)
    else if (a === '--mistake') o.mistake = need(i++)
    else if (a === '--custom') o.custom = need(i++)
    else if (a === '--code') o.code = need(i++)
    else if (a === '--replay') o.replay = path.resolve(need(i++))
    else if (a === '--extract-exemplars') o.extractExemplars = need(i++).split(',').map((s) => path.resolve(s.trim()))
    else if (a === '--import-boj') o.importBoj = need(i++).split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--catalog') o.catalog = path.resolve(need(i++))
    else if (a === '--no-catalog') o.catalog = null
    else if (a === '--rebuild-catalog') {
      // 뒤따르는 값이 옵션이 아니면 결과 폴더 목록(쉼표)이다
      o.rebuildCatalog = argv[i + 1] && !argv[i + 1].startsWith('--') ? need(i++).split(',').map((s) => path.resolve(s.trim())) : []
    }
    else if (a === '--help' || a === '-h') o.help = true
    else throw new Error(`unknown option ${a}`)
  }
  if (o.limit != null && !(Number.isInteger(o.limit) && o.limit > 0)) throw new Error('--limit must be a positive integer')
  if (o.maxUsd != null && !(o.maxUsd > 0)) throw new Error('--max-usd must be positive')
  if (o.cli && o.dryRun) throw new Error('--model-source cli cannot be used with --dry-run')
  if (!(o.totalCap > 0)) throw new Error('--total-cap must be positive')
  if (!(Number.isInteger(o.concurrency) && o.concurrency >= 1 && o.concurrency <= 16)) throw new Error('--concurrency must be an integer from 1 to 16')
  if (o.code != null && o.code !== 'baseline' && o.code !== 'branch') throw new Error('--code must be baseline or branch')
  if (!SCENES.includes(o.scene)) throw new Error(`--scene must be ${SCENES.join(', ')}`)
  if (o.scale != null && !SCALES.includes(o.scale)) throw new Error(`--scale must be ${SCALES.join(', ')}`)
  if (!/^(off|all|[a-z]+(,[a-z]+)*)$/.test(o.replayGates)) throw new Error('--replay-gates must be off, all or a comma list of answer, dead, stale, place')
  if (!(o.tolerance >= 0 && o.tolerance < 1)) throw new Error('--tolerance must be a ratio from 0 to less than 1')
  if (o.smokeResults.length && o.scale !== 'smoke') throw new Error('--smoke-results needs --scale smoke')
  for (const s of o.sets) if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(s)) throw new Error(`set name ${s} must match ^[a-z0-9][a-z0-9-]{0,40}$`)
  if (!MISTAKES.includes(o.mistake)) throw new Error(`--mistake must be ${MISTAKES.join(', ')}`)
  if (o.custom !== 'off' && o.custom !== 'on') throw new Error('--custom must be off or on')
  for (const c of o.category || []) if (c !== NEGATIVE && c !== OTHER && !CATEGORIES.includes(c)) throw new Error(`unknown category ${c}`)
  for (const t of o.tier || []) if (!TIERS.includes(t)) throw new Error(`--tier must be ${TIERS.join(' or ')}`)
  if (o.importBoj) {
    if (!o.importBoj.every((n) => /^\d{1,6}$/.test(n))) throw new Error('--import-boj takes problem numbers separated by commas')
    if (!o.category || o.category.size !== 1 || o.category.has(NEGATIVE)) throw new Error('--import-boj needs one --category id')
    if (!o.tier || o.tier.size !== 1) throw new Error('--import-boj needs one --tier (easy, medium or hard)')
  }
  if (!o.envFile) o.envFile = path.join(o.aiDir, '.env')
  return o
}

// ---------- 평가 세트 ----------

/* 문제 파일 형식은 eval/README.md. 형식 오류는 파일 이름과 함께 모아 던진다 */
export function checkProblem(p, file) {
  const errs = []
  if (!p || typeof p !== 'object') return [`${file}: not an object`]
  if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(p.id)) errs.push(`${file}: id must match ^[a-z0-9][a-z0-9-]{0,40}$`)
  if (!SOURCES.includes(p.source)) errs.push(`${file}: source must be one of ${SOURCES.join(', ')}`)
  if (p.source === 'boj' && (typeof p.url !== 'string' || !/^https:\/\/www\.acmicpc\.net\/problem\/\d+$/.test(p.url))) errs.push(`${file}: boj problems need url https://www.acmicpc.net/problem/<number>`)
  if (p.summary != null && typeof p.summary !== 'string') errs.push(`${file}: summary must be a string`)
  if (typeof p.statement !== 'string' || !p.statement.trim()) errs.push(`${file}: statement is empty`)
  if (!Array.isArray(p.samples) || p.samples.length < 1 || p.samples.length > 5) errs.push(`${file}: samples must have 1-5 items`)
  else p.samples.forEach((s, i) => {
    if (!s || typeof s.input !== 'string' || typeof s.output !== 'string') errs.push(`${file}: samples[${i}] needs input and output strings`)
  })
  const e = p.expected || {}
  if (!GRADES.includes(e.grade)) errs.push(`${file}: expected.grade must be one of ${GRADES.join(', ')}`)
  if (!Array.isArray(e.views) || e.views.some((v) => typeof v !== 'string' || !v.split('|').every((x) => VIEW_TYPES.includes(x)))) errs.push(`${file}: expected.views must list view types (${VIEW_TYPES.join(', ')}), alternatives joined by |`)
  if (p.category != null && p.category !== NEGATIVE && p.category !== RETIRED && p.category !== OTHER && !CATEGORIES.includes(p.category)) errs.push(`${file}: category must be one of the category ids, "${OTHER}", "${NEGATIVE}" or "${RETIRED}"`)
  if (p.tier != null && !TIERS.includes(p.tier)) errs.push(`${file}: tier must be ${TIERS.join(' or ')}`)
  return errs
}

function loadProblems(dir) {
  if (!existsSync(dir)) throw new Error(`problem folder not found: ${dir}`)
  const out = []
  const errs = []
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    let p
    try {
      p = JSON.parse(readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, ''))
    } catch (e) {
      errs.push(`${f}: ${e.message}`)
      continue
    }
    const es = checkProblem(p, f)
    if (es.length) errs.push(...es)
    else out.push(p)
  }
  const ids = new Set()
  for (const p of out) {
    if (ids.has(p.id)) errs.push(`duplicate id ${p.id}`)
    ids.add(p.id)
  }
  if (errs.length) throw new Error(`problem files are invalid:\n  ${errs.join('\n  ')}`)
  return out
}

// ---------- 프로세스 ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitHealth(url, proc, timeoutMs = 30000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if (proc.exitCode != null) throw new Error(`eval server exited with code ${proc.exitCode}`)
    try {
      const r = await fetch(url)
      if (r.ok) return r.json()
    } catch {
      // 아직 열리지 않았다
    }
    await sleep(300)
  }
  throw new Error(`eval server did not answer ${url} within ${timeoutMs} ms`)
}

/* allgomath-ai 평가 서버를 띄운다. 반환: { proc, logDir, stop() } */
async function startEvalServer(o, { label, routingOverlay, budgetUsd, secret, outDir }) {
  const entry = path.join(o.aiDir, 'dist', 'eval', 'main.js')
  if (!existsSync(entry)) throw new Error(`${entry} not found. Run npm run build in ${o.aiDir}`)
  const logDir = path.join(outDir, label, 'logs')
  mkdirSync(logDir, { recursive: true })
  const args = []
  if (!o.dryRun && !o.cli) {
    if (!existsSync(o.envFile)) throw new Error(`${o.envFile} not found. Give the file with ANTHROPIC_API_KEY by --env-file`)
    args.push(`--env-file=${o.envFile}`)
  }
  args.push(entry)
  const env = {
    ...process.env,
    PORT: String(o.aiPort),
    ADMIN_PORT: String(o.adminPort),
    ALLGOMATH_AI_ENABLED: 'true',
    ALLGOMATH_AI_ORIGIN_SECRET: secret,
    ALLGOMATH_AI_DAILY_BUDGET_USD: budgetUsd.toFixed(4),
    ALLGOMATH_AI_LOG_DIR: logDir,
    ALLGOMATH_AI_GUARD_FILE: path.join(o.aiDir, 'config', 'eval', 'guard.yml'),
    ALLGOMATH_AI_ROUTING_FILE: routingOverlay ? path.resolve(o.aiDir, routingOverlay) : '',
    ALLGOMATH_AI_EVAL_FAKE_DIR: o.dryRun ? o.problems : '',
    ALLGOMATH_AI_EVAL_SEED_FILE: o.seedFile || '',
    ALLGOMATH_AI_EVAL_CLI: o.cli ? '1' : '',
    LOG_LEVEL: 'warn',
  }
  // 가짜 게이트웨이와 구독 CLI 실행은 API 키를 쓰지 않는다. 환경에 키가 있어도 서버와 그 자식 프로세스에 넘기지 않는다
  if (o.dryRun || o.cli) env.ANTHROPIC_API_KEY = ''
  const proc = spawn(process.execPath, args, { cwd: o.aiDir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const tail = []
  const keep = (d) => {
    tail.push(String(d))
    if (tail.length > 40) tail.shift()
  }
  proc.stdout.on('data', keep)
  proc.stderr.on('data', keep)
  let health
  try {
    health = await waitHealth(`http://127.0.0.1:${o.adminPort}/health`, proc)
  } catch (e) {
    proc.kill()
    throw new Error(`${e.message}\n${tail.join('')}`)
  }
  if (!health.enabled) {
    proc.kill()
    throw new Error(`eval server is disabled; missing ${JSON.stringify(health.missing)}`)
  }
  return {
    proc,
    logDir,
    tail,
    async metrics() {
      try {
        return await (await fetch(`http://127.0.0.1:${o.adminPort}/metrics`)).text()
      } catch {
        return ''
      }
    },
    async stop() {
      if (proc.exitCode != null) return
      proc.kill()
      await Promise.race([new Promise((r) => proc.once('exit', r)), sleep(5000)])
    },
  }
}

async function startVite(o, secret) {
  // vite.config.js 의 /api/ai 프록시가 이 값을 출처 비밀 헤더로 붙인다. target 만 평가 서버로 바꾼다
  process.env.ALLGOMATH_AI_ORIGIN_SECRET = secret
  // 다른 FE 폴더로 돌릴 때는 이 도구의 하네스를 그 폴더의 eval/ 에 복사해 같은 결과 형식을 얻는다
  if (path.resolve(o.feRoot) !== ROOT) {
    mkdirSync(path.join(o.feRoot, 'eval'), { recursive: true })
    for (const f of ['harness.html', 'harness.js']) copyFileSync(path.join(ROOT, 'eval', f), path.join(o.feRoot, 'eval', f))
  }
  const { createServer } = await import('vite')
  const server = await createServer({
    root: o.feRoot,
    configFile: path.join(o.feRoot, 'vite.config.js'),
    logLevel: 'warn',
    clearScreen: false,
    server: {
      host: 'localhost',
      port: o.port,
      strictPort: true,
      // 실행 중 다른 작업이 src 를 고쳐도 페이지를 다시 불러오지 않게 한다
      hmr: false,
      proxy: {
        '/api/ai': {
          target: `http://127.0.0.1:${o.aiPort}`,
          changeOrigin: true,
          headers: { 'x-allgomath-origin-secret': secret },
        },
      },
    },
  })
  await server.listen()
  return server
}

// ---------- 비전 판정 ----------

/*
 * scripts/ai-vision-judge.mjs 출력 폴더들의 summary.json 에서 문제별 판정을 읽는다. 반환: Map(id -> { pass, verdict, fails })
 * verdict 가 ok 면 pass true, defect 면 false. 같은 id 는 뒤 폴더가 덮는다. 폴더나 파일이 없으면 사유를 찍고 건너뛴다
 */
export function readVision(dirs) {
  const out = new Map()
  for (const d of dirs) {
    const f = path.join(d, 'summary.json')
    if (!existsSync(f)) { console.log(`vision: ${f} not found`); continue }
    const j = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
    for (const r of j.results || []) if (r && r.id && (r.verdict === 'ok' || r.verdict === 'defect')) out.set(r.id, { pass: r.verdict === 'ok', verdict: r.verdict, fails: r.fails || [] })
  }
  return out
}

/* 행에 비전 판정을 붙인다. 통과하지 못한 행은 붙이지 않는다(지표에서 이미 실패로 센다) */
function applyVision(rows, vision) {
  if (!vision || !vision.size) return
  for (const r of rows) {
    const v = vision.get(r.id)
    if (v && (r.judge || judgeRow(r)).pass) r.vision = v
  }
}

// ---------- 렌더링 ----------

// 렌더링 판정의 그림 크기(ai-replay.mjs 의 기본값과 같다)
const RENDER_W = 960
const RENDER_H = 540

/*
 * 이 Vite 서버의 eval/replay.html 을 연다. 열지 못하면(다른 FE 폴더에 재실행 페이지가 없는 경우 등) 사유를 찍고 null.
 * 하네스와 같은 브라우저를 쓴다
 */
async function openReplayPage(o, browser) {
  if (!existsSync(path.join(o.feRoot, 'eval', 'replay.html'))) {
    console.log(`render: ${path.join(o.feRoot, 'eval', 'replay.html')} not found, rendering is not judged`)
    return null
  }
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(`[replay page] ${e.message}`))
  try {
    await page.goto(`http://localhost:${o.port}/eval/replay.html`, { timeout: 180000 })
    await page.waitForFunction(() => window.__agmReplay && window.__agmReplay.ready, null, { timeout: 60000 })
    return page
  } catch (e) {
    console.log(`render: replay page did not load (${e.message}), rendering is not judged`)
    await page.close().catch(() => {})
    return null
  }
}

/*
 * 재생 봉투 하나를 kit 렌더러로 FRACS 위치마다 그려(replay.html 의 drawRecord) { error, outside, overlaps } 를 돌려준다.
 * 지표는 위치 중 가장 큰 값, error 는 처음 난 예외. 키트 기록은 구성(kitCompositionOf)을 넘긴다
 */
export async function drawEnvelope(page, env, row) {
  const total = env.frames.length
  const heads = [...new Set(FRACS.map((f) => Math.max(1, Math.min(total, Math.round(f * total)))))]
  const r = row.result || {}
  const input = r.record === 'kit' ? { record: 'kit', composition: kitCompositionOf(r) } : null
  if (input && !input.composition) return { error: 'no-composition', outside: null, overlaps: null }
  try {
    return await page.evaluate(async (job) => {
      const res = await window.__agmReplay.drawRecord(job)
      const list = res.images.kit
      if (!Array.isArray(list)) return { error: (list && list.error) || 'no image', outside: null, overlaps: null }
      const errs = list.filter((x) => x.error).map((x) => x.error)
      const ms = list.map((x) => x.metrics).filter(Boolean)
      return {
        error: errs[0] || null,
        outside: ms.length ? Math.max(...ms.map((m) => m.outside)) : null,
        overlaps: ms.length ? Math.max(...ms.map((m) => m.overlaps)) : null,
      }
    }, { envelope: env, input, renderers: ['kit'], heads, W: RENDER_W, H: RENDER_H })
  } catch (e) {
    return { error: String(e && e.message).slice(0, 300), outside: null, overlaps: null }
  }
}

/* 행마다 봉투를 그려 row.render 를 채운다. page 가 없으면 그리지 않은 것으로 둔다. envOf(행) 은 그 행의 봉투(없으면 null) */
async function renderRows(page, rows, envOf) {
  for (const row of rows) {
    const j = row.judge || judgeRow(row)
    const env = j.pass && page ? envOf(row) : null
    const drawn = env && Array.isArray(env.frames) && env.frames.length ? await drawEnvelope(page, env, row) : null
    row.render = rowRender(row, row.quality, drawn)
  }
}

// ---------- 비용 ----------

function readAudit(logDir) {
  if (!existsSync(logDir)) return []
  const rows = []
  for (const f of readdirSync(logDir).filter((n) => /^ai-audit-.*\.jsonl$/.test(n))) {
    for (const line of readFileSync(path.join(logDir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        rows.push(JSON.parse(line))
      } catch {
        // 잘린 줄은 건너뛴다
      }
    }
  }
  return rows
}

// 금액이 드는 감사 로그 항목: 단계 호출과 접수 선별
const BILLED_EVENTS = new Set(['stage', 'screen'])

/* 감사 로그의 단계·선별 항목을 실행 id 기준으로 나눈다(선별은 실행 id 가 없어 pipeline 에 든다). 반환: { pipeline, audit } 각각 { usd, calls: [...] } */
function costsFor(rows, hash, auditRunId) {
  const pick = (pred) => {
    const calls = rows
      .filter((x) => BILLED_EVENTS.has(x.event) && x.hash === hash && pred(x))
      .map((x) => ({ task: x.task, model: x.model, inputTokens: x.inputTokens || 0, outputTokens: x.outputTokens || 0, cacheReadTokens: x.cacheReadTokens || 0, cacheWriteTokens: x.cacheWriteTokens || 0, usd: x.costUsd || 0, outcome: x.outcome }))
    return { usd: calls.reduce((s, c) => s + c.usd, 0), calls }
  }
  return {
    pipeline: pick((x) => !auditRunId || x.runId !== auditRunId),
    audit: auditRunId ? pick((x) => x.runId === auditRunId) : { usd: 0, calls: [] },
  }
}

// ---------- 금액 원장 ----------

function kstMonth(ms = Date.now()) {
  return new Date(ms + 9 * 3600000).toISOString().slice(0, 7)
}

export function ledgerPath(month = kstMonth()) {
  return path.join(ROOT, 'eval', 'out', `spend-${month}.md`)
}

/* 원장 표 행의 넷째 칸(금액 $x)을 더한다. 표 열: 시각, 명령, 문제 수, 금액, 누계 */
export function ledgerTotal(text) {
  let sum = 0
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    if (!line.startsWith('|') || /^\|\s*-/.test(line)) continue
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    const m = /^\$([0-9]+(?:\.[0-9]+)?)$/.exec(cells[3] || '')
    if (m) sum += Number(m[1])
  }
  return sum
}

function readLedger(file) {
  return existsSync(file) ? ledgerTotal(readFileSync(file, 'utf8')) : 0
}

function appendLedger(file, { at, command, problems, usdSpent }) {
  mkdirSync(path.dirname(file), { recursive: true })
  if (!existsSync(file)) writeFileSync(file, `# 평가 실제 API 금액 ${path.basename(file).slice(6, 13)}\n\n| 시각 | 명령 | 문제 수 | 금액 | 누계 |\n|---|---|---|---|---|\n`, 'utf8')
  const total = readLedger(file) + usdSpent
  appendFileSync(file, `| ${at} | \`${command.replace(/\|/g, '/')}\` | ${problems} | $${usdSpent.toFixed(4)} | $${total.toFixed(4)} |\n`, 'utf8')
  return total
}

/* 실행 금액 요약: 문제당 평균과 최댓값, 단계별 금액, 100문제 1회 예상 금액, 남은 금액 */
export function spendSummary(rows, { ledgerTotalUsd = null, totalCap = TOTAL_CAP_USD } = {}) {
  const per = rows.map((r) => r.cost.pipeline.usd + r.cost.audit.usd)
  const sum = per.reduce((a, b) => a + b, 0)
  const avg = per.length ? sum / per.length : 0
  const byTask = new Map()
  const truncated = new Map()
  // 작업별 호출 수, 입력 토큰, 캐시 읽기·쓰기 토큰
  const cache = new Map()
  for (const r of rows) {
    for (const c of [...r.cost.pipeline.calls, ...r.cost.audit.calls]) {
      byTask.set(c.task, (byTask.get(c.task) || 0) + c.usd)
      const e = cache.get(c.task) || { task: c.task, calls: 0, hits: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
      e.calls++
      if (c.cacheReadTokens > 0) e.hits++
      e.inputTokens += c.inputTokens || 0
      e.cacheReadTokens += c.cacheReadTokens || 0
      e.cacheWriteTokens += c.cacheWriteTokens || 0
      cache.set(c.task, e)
      if (c.outcome === 'TRUNCATED') truncated.set(c.task, (truncated.get(c.task) || 0) + 1)
    }
  }
  const remaining = ledgerTotalUsd == null ? null : totalCap - ledgerTotalUsd
  const full = avg * 100
  return {
    problems: per.length, usd: sum, avg, max: per.length ? Math.max(...per) : 0,
    byTask: [...byTask.entries()].sort((a, b) => b[1] - a[1]),
    cache: [...cache.values()].filter((e) => e.cacheReadTokens || e.cacheWriteTokens).sort((a, b) => b.cacheReadTokens - a.cacheReadTokens),
    truncated: [...truncated.entries()],
    fullRunEstimate: full, ledgerTotal: ledgerTotalUsd, remaining,
    fullRunsLeft: remaining != null && full > 0 ? Math.floor(remaining / full) : null,
  }
}

const quantile = (xs, q) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}

/* 동시 실행 부하 자료: 작업별 호출 지연(하네스 기준), 상류 오류 상태별 수, 서버 거절 코드별 수, 문제 단위 재시도 */
export function loadSummary(rows, auditRows) {
  const byTask = new Map()
  const rejects = new Map()
  for (const r of rows) {
    for (const t of (r.result && r.result.trail) || []) {
      if (t.kind === 'job' && Number.isFinite(t.ms)) {
        if (!byTask.has(t.task)) byTask.set(t.task, [])
        byTask.get(t.task).push(t.ms)
      }
      if (t.kind === 'apiError') rejects.set(t.code || `HTTP_${t.status}`, (rejects.get(t.code || `HTTP_${t.status}`) || 0) + 1)
    }
  }
  const stageCalls = auditRows.filter((x) => x.event === 'stage').length
  const upstream = new Map()
  for (const x of auditRows) if (x.upstream) upstream.set(String(x.upstream.status), (upstream.get(String(x.upstream.status)) || 0) + 1)
  const upstream429 = upstream.get('429') || 0
  return {
    tasks: [...byTask.entries()].map(([task, ms]) => ({ task, calls: ms.length, p50: quantile(ms, 0.5), p90: quantile(ms, 0.9), max: Math.max(...ms) })).sort((a, b) => b.calls - a.calls),
    stageCalls, upstream: [...upstream.entries()], upstream429,
    upstream429Rate: stageCalls + upstream429 ? upstream429 / (stageCalls + upstream429) : null,
    rejects: [...rejects.entries()], problemRetries: rows.reduce((s, r) => s + (r.retries || 0), 0),
  }
}

function renderLoad(l, concurrency) {
  const lines = ['## 호출 지연과 거절', '', `동시 실행 ${concurrency}. 지연은 하네스가 작업 접수부터 완료를 본 시각까지 잰 값이다(폴링 간격 단위, 서버 대기열 시간 포함).`, '']
  lines.push(`- 상류(Claude API) 오류: ${l.upstream.map(([k, n]) => `${k} ${n}건`).join(', ') || '없음'}. 429 비율 ${l.upstream429Rate == null ? '-' : pct(l.upstream429, l.stageCalls + l.upstream429)} (429 ${l.upstream429} / 성공한 단계 호출 ${l.stageCalls} + 429)`)
  lines.push(`- 서버 거절: ${l.rejects.map(([k, n]) => `${k} ${n}건`).join(', ') || '없음'}. 문제 단위 재시도 ${l.problemRetries}회`)
  lines.push('', '| 작업 | 호출 | 중앙값(s) | 90%(s) | 최대(s) |', '|---|---|---|---|---|')
  for (const t of l.tasks) lines.push(`| ${t.task} | ${t.calls} | ${(t.p50 / 1000).toFixed(1)} | ${(t.p90 / 1000).toFixed(1)} | ${(t.max / 1000).toFixed(1)} |`)
  lines.push('')
  return lines.join('\n')
}

function auditRowsIn(outDir) {
  const rows = []
  if (!existsSync(outDir)) return rows
  for (const d of readdirSync(outDir, { withFileTypes: true })) if (d.isDirectory()) rows.push(...readAudit(path.join(outDir, d.name, 'logs')))
  return rows
}

function renderSpend(s) {
  const lines = ['## 금액', '']
  lines.push(`- 이번 실행: ${usd(s.usd)} / ${s.problems}문제, 문제당 평균 ${usd(s.avg)}, 최대 ${usd(s.max)}`)
  lines.push(`- 100문제 전체 실행 1회 예상: ${usd(s.fullRunEstimate)}`)
  if (s.ledgerTotal != null) lines.push(`- 누계 ${usd(s.ledgerTotal)}, 상한까지 남은 금액 ${usd(s.remaining)}, 남은 금액으로 가능한 전체 실행 ${s.fullRunsLeft ?? '-'}회`)
  lines.push(`- 출력 상한에 걸려 잘린 호출(TRUNCATED): ${s.truncated.map(([k, n]) => `${k} ${n}`).join(', ') || '없음'}`)
  if (s.cache && s.cache.length) {
    lines.push('', '| 작업 | 호출 | 캐시 읽은 호출 | 입력 토큰 | 캐시 읽기 토큰 | 캐시 쓰기 토큰 |', '|---|---|---|---|---|---|')
    for (const e of s.cache) lines.push(`| ${e.task} | ${e.calls} | ${e.hits} | ${e.inputTokens} | ${e.cacheReadTokens} | ${e.cacheWriteTokens} |`)
  } else lines.push('- 프롬프트 캐시: 감사 로그에 캐시 읽기·쓰기 토큰이 없다')
  lines.push('', '| 작업 | 금액 |', '|---|---|')
  for (const [k, v] of s.byTask) lines.push(`| ${k} | ${usd(v)} |`)
  lines.push('')
  return lines.join('\n')
}

/* 결과 폴더 아래 모든 감사 로그의 단계·선별 금액 합(실행이 중간에 죽어도 쓴 금액을 센다) */
function spentIn(outDir) {
  let sum = 0
  if (!existsSync(outDir)) return 0
  for (const d of readdirSync(outDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    for (const x of readAudit(path.join(outDir, d.name, 'logs'))) if (BILLED_EVENTS.has(x.event)) sum += x.costUsd || 0
  }
  return sum
}

// ---------- 통과 판정 ----------

const CODE_RE = /^[A-Z][A-Z0-9_]{2,}$/

/* 값 안의 위반 코드(code 필드, 또는 문자열 속 "code":"X")를 모은다. 게이트 detail 모양에 기대지 않는다 */
export function collectCodes(x, out = [], depth = 0) {
  if (x == null || depth > 8) return out
  if (typeof x === 'string') {
    for (const m of x.matchAll(/"code"\s*:\s*"([A-Z][A-Z0-9_]{2,})"/g)) out.push(m[1])
    return out
  }
  if (Array.isArray(x)) {
    for (const v of x) collectCodes(v, out, depth + 1)
    return out
  }
  if (typeof x === 'object') {
    if (typeof x.code === 'string' && CODE_RE.test(x.code)) out.push(x.code)
    for (const [k, v] of Object.entries(x)) if (k !== 'code') collectCodes(v, out, depth + 1)
  }
  return out
}

function failedChecks(g) {
  return g && !g.ok ? (g.checks || []).filter((c) => !c.ok) : []
}

/* 마지막 게이트 결과의 위반 코드와, 수정 요청에 보낸 실패 정보의 위반 코드 */
export function violationCodes(r) {
  if (!r) return { final: [], repairs: [] }
  const final = []
  for (const k of ['A', 'B', 'C']) for (const c of failedChecks(r.gates && r.gates[k])) collectCodes(c.detail, final)
  const repairs = []
  for (const t of r.trail || []) if (t.kind === 'request' && t.failure) collectCodes(t.failure, repairs)
  return { final: [...new Set(final)], repairs }
}

function endedReason(r) {
  const g = ['A', 'B', 'C'].find((k) => r.gates && r.gates[k] && !r.gates[k].ok)
  if (g) return `${g}.${r.gates[g].failed}`
  return `ended.${r.end ? r.end.kind : r.phase}`
}

export function randomCompared(r) {
  if (!r) return false
  const s = r.solutionStats && r.solutionStats.stats
  if (s && s.stressExecuted > 0) return true
  return !!(r.gates && r.gates.B && (r.gates.B.checks || []).some((c) => c.check === 'stress' && c.ok))
}

// negative 분류와, 분류 없이 기대 등급이 NONE 인 문제는 등급 일치만 본다
function isNegative(row) {
  return row.category === NEGATIVE || (row.category == null && row.expected.grade === 'NONE')
}

/*
 * 기대 뷰 유형이 그려졌는가. 원소 "a|b" 는 대안 중 하나가 있으면 된다. 기대 뷰가 비어 있으면 판정하지 않는다(null).
 * types 는 결과의 뷰 유형 목록(result.viewTypes). 결과가 없으면 false
 */
export function viewsMatchOf(expectedViews, types) {
  if (!Array.isArray(expectedViews) || !expectedViews.length) return null
  if (!Array.isArray(types)) return false
  return expectedViews.every((v) => String(v).split('|').some((x) => types.includes(x)))
}

// 문제 하나의 통과 판정 { pass, reason, undetermined }. 기준은 eval/README.md 의 "통과 기준".
// negative 분류는 끝까지 돌고 등급이 기대와 같으면 통과.
export function judgeRow(row) {
  const r = row.result
  const exp = row.expected
  if (!r) return { pass: false, reason: 'harness-error' }
  if (isNegative(row)) {
    if (r.phase !== 'done') return { pass: false, reason: endedReason(r) }
    return r.grade === exp.grade ? { pass: true, reason: null } : { pass: false, reason: `grade.${r.grade}!=${exp.grade}` }
  }
  if (r.phase !== 'done') return { pass: false, reason: endedReason(r) }
  if (!r.gates.B || !r.gates.B.ok) return { pass: false, reason: `B.${r.gates.B ? r.gates.B.failed : 'notRun'}` }
  if (!r.gates.C || !r.gates.C.ok) return { pass: false, reason: `C.${r.gates.C ? r.gates.C.failed : 'notRun'}` }
  const stats = Array.isArray(r.viewStats) ? r.viewStats.filter((s) => s.frames > 0) : null
  const playable = stats ? stats.length : (r.frames || []).filter((n) => n > 0).length
  if (!playable) return { pass: false, reason: 'C.noRecord' }
  if ((RANK[r.grade] ?? -1) < RANK[exp.grade]) return { pass: false, reason: `grade.${r.grade}<${exp.grade}` }
  if (!stats) return { pass: false, reason: 'views.undetermined', undetermined: true }
  // 기대 뷰가 비었으면 scalars, log 가 아닌 뷰 하나 이상이 움직여야 한다
  if (!exp.views.length) {
    const moved = stats.some((s) => s.views.some((v) => v.type !== 'scalars' && v.type !== 'log' && v.changes >= 2))
    return moved ? { pass: true, reason: null } : { pass: false, reason: 'views.noStructure' }
  }
  // 원소 "graph|array2d" 는 대안 중 하나라도 조건을 만족하면 된다
  for (const t of exp.views) {
    const alts = new Set(t.split('|'))
    const best = new Map()
    for (const s of stats) for (const v of s.views) if (alts.has(v.type)) best.set(v.id, Math.max(best.get(v.id) || 0, v.changes))
    if (!best.size) return { pass: false, reason: `views.missing.${t}` }
    if (![...best.values()].some((n) => n >= 2)) return { pass: false, reason: `views.static.${t}` }
  }
  return { pass: true, reason: null }
}

/*
 * 행의 재생 품질 { pass, why, kinds, steps }. 기준은 eval/README.md 의 "재생 품질 판정". 통과 판정은 바꾸지 않는다.
 * env 는 그 행의 재생 봉투(프레임이 있는 첫 예제). 통과하지 못한 행은 pass false(not-pass), 봉투가 없거나 입력을 꺼내지 못하면 pass null,
 * negative 문제는 재생이 없으므로 null 을 돌려준다
 */
export function rowQuality(row, problem, env) {
  if (isNegative(row)) return null
  const j = row.judge || judgeRow(row)
  if (!j.pass) return { pass: false, why: ['not-pass'], kinds: [], steps: null, answer: null }
  const q = replayQuality(row, problem, env)
  return { pass: q.pass, why: q.why, kinds: q.kinds || [], steps: q.steps ?? null, answer: q.answer ?? null }
}

/* 재생 품질 칸의 글자: O, X(사유), 판정하지 못했으면 ?, 해당 없으면 - */
export function qualityText(q) {
  if (!q) return '-'
  if (q.pass === null) return '?'
  if (q.pass) return 'O'
  return q.why.includes('not-pass') ? 'X' : `X(${q.why.join(', ')})`
}

/* 통과한 행 중 재생 품질 통과 수 { pass, judged, unknown, why }. unknown 은 판정하지 못한 행, why 는 실패 사유별 문제 수 */
export function qualitySummary(rows) {
  const passed = rows.filter((r) => !isNegative(r) && (r.judge || judgeRow(r)).pass)
  const known = passed.filter((r) => r.quality && r.quality.pass !== null)
  const why = new Map()
  for (const r of known) if (!r.quality.pass) for (const k of r.quality.why) why.set(k, (why.get(k) || 0) + 1)
  return { pass: known.filter((r) => r.quality.pass).length, judged: known.length, unknown: passed.length - known.length, why: [...why.entries()].sort((a, b) => b[1] - a[1]) }
}

/*
 * 행의 렌더링 결과 { pass, why, error, outside, overlaps }. 기준은 eval/README.md 의 "지표".
 * drawn 은 재생 봉투를 kit 렌더러로 그린 결과({ error, outside, overlaps }, drawEnvelope). 그리지 않았으면 null.
 * 통과하지 못한 행은 pass false(not-pass), 그리지 못한 행은 pass null(not-drawn), negative 문제는 null
 */
export function rowRender(row, quality, drawn) {
  if (isNegative(row)) return null
  const j = row.judge || judgeRow(row)
  if (!j.pass) return { pass: false, why: ['not-pass'] }
  if (!drawn) return { pass: null, why: ['not-drawn'] }
  const why = []
  if (drawn.error) why.push('error')
  if (drawn.outside > 0) why.push('outside')
  if (drawn.overlaps > 0) why.push('overlaps')
  if (quality && (quality.kinds || []).includes('cramped')) why.push('cramped')
  if (!why.length && (drawn.outside == null || drawn.overlaps == null)) return { pass: null, why: ['no-metrics'], error: null, outside: drawn.outside, overlaps: drawn.overlaps }
  return { pass: !why.length, why, error: drawn.error || null, outside: drawn.outside, overlaps: drawn.overlaps }
}

/* 렌더링 칸의 글자: O, X(사유), 판정하지 못했으면 ?, 해당 없으면 - */
export function renderText(x) {
  if (!x) return '-'
  if (x.pass === null) return '?'
  if (x.pass) return 'O'
  return x.why.includes('not-pass') ? 'X' : `X(${x.why.join(', ')})`
}

/* 정답 표시 칸의 글자: 보임 O, 없음 X, 판정하지 않음 ?, 해당 없으면 - */
export function answerText(q) {
  if (!q) return '-'
  if (q.why && q.why.includes('not-pass')) return 'X'
  return q.answer === true ? 'O' : q.answer === false ? 'X' : '?'
}

const rate4 = (a, n) => (n ? Math.round((10000 * a) / n) / 10000 : null)

/*
 * 지표 다섯 개와 문제당 금액·시간. 분모 n 은 통과 집계와 같다(negative, retired 제외). 기준은 eval/README.md 의 "지표".
 * 통과하지 못한 문제는 렌더링·재생 품질·정답 표시·비전 판정에서도 실패로 센다. 판정하지 못한 문제는 unknown 으로 따로 세고 분모에는 남는다.
 * 비전 판정은 행의 vision({ pass }, --vision 으로 읽은 ai-vision-judge.mjs 결과)이 있을 때만 센다
 */
export function metricsSummary(rows) {
  const main = rows.filter((r) => r.category !== RETIRED && !isNegative(r))
  const n = main.length
  const passed = main.filter((r) => (r.judge || judgeRow(r)).pass)
  const tri = (get, whyOf = null) => {
    let pass = 0
    let judged = 0
    const why = new Map()
    for (const r of passed) {
      const v = get(r)
      if (v === true) pass++
      if (v === true || v === false) judged++
      if (v === false && whyOf) for (const k of whyOf(r)) why.set(k, (why.get(k) || 0) + 1)
    }
    return { pass, judged, unknown: passed.length - judged, rate: rate4(pass, n), ...(whyOf ? { why: [...why.entries()].sort((a, b) => b[1] - a[1]) } : {}) }
  }
  const usdSum = main.reduce((t, r) => t + ((r.cost && r.cost.pipeline && r.cost.pipeline.usd) || 0), 0)
  const timed = main.filter((r) => r.result && Number.isFinite(r.result.ms))
  return {
    n,
    generation: { pass: passed.length, rate: rate4(passed.length, n) },
    render: tri((r) => (r.render ? r.render.pass : null), (r) => r.render.why),
    quality: tri((r) => (r.quality ? r.quality.pass : null), (r) => r.quality.why),
    answer: tri((r) => (r.quality ? r.quality.answer ?? null : null)),
    vision: tri((r) => (r.vision ? r.vision.pass ?? null : null)),
    usdPerProblem: n ? Math.round((1e6 * usdSum) / n) / 1e6 : null,
    secPerProblem: timed.length ? Math.round(timed.reduce((t, r) => t + r.result.ms, 0) / timed.length / 100) / 10 : null,
  }
}

// 직전 실행과 비교하는 비율 지표. 비전 판정은 표본 일부만 판정해 비교하지 않는다
export const METRIC_KEYS = ['generation', 'render', 'quality', 'answer']
export const METRIC_LABEL = { generation: '생성 성공률', render: '렌더링 성공률', quality: '재생 품질 통과율', answer: '정답 표시율', vision: '비전 판정 통과율' }

/*
 * 기준(base) 대비 이번(cur) 지표가 tolerance 보다 더 내려간 것 [{ key, before, now }].
 * 렌더링·재생 품질·정답 표시는 두 실행 모두 판정한 문제가 있을 때만 비교한다(--no-render 로 그리지 않은 실행을 퇴행으로 보지 않는다)
 */
export function metricDrops(base, cur, tolerance = TOLERANCE) {
  const out = []
  if (!base || !cur) return out
  for (const k of METRIC_KEYS) {
    const b = base[k]
    const c = cur[k]
    if (!b || !c || b.rate == null || c.rate == null) continue
    if (k !== 'generation' && (!b.judged || !c.judged)) continue
    if (c.rate < b.rate - tolerance - 1e-9) out.push({ key: k, before: b.rate, now: c.rate })
  }
  return out
}

/*
 * 재생을 시각화용 풀이로 만들었는지. 하네스의 vizSolution 이 없는 옛 결과는 trail 에서 본다:
 * 마지막 계획 버전을 만든 plan 요청의 basedOn 에 viz-solution 이 있으면 시각화용 풀이 경로다
 */
export function usedVizSolution(r) {
  if (!r) return false
  if (typeof r.vizSolution === 'boolean') return r.vizSolution
  const planVer = r.versions && r.versions.plan
  if (!Number.isInteger(planVer) || !(r.versions && Number.isInteger(r.versions['viz-solution']))) return false
  const trail = r.trail || []
  const job = trail.find((e) => e.kind === 'job' && e.artifact && e.artifact.stage === 'plan' && e.artifact.ver === planVer)
  if (!job) return false
  const req = trail.find((e) => e.kind === 'request' && (e.jobs || []).some((j) => j.jobId === job.jobId))
  return !!(req && (req.target === 'viz-solution' || (req.basedOn && req.basedOn['viz-solution'] != null)))
}

/* 그때 시각화에 쓴 풀이 코드: 시각화용 풀이 경로면 trail 의 viz-solution 산출물, 아니면 제출용 풀이 */
export function solutionCodeOf(r) {
  if (!r) return ''
  if (usedVizSolution(r)) {
    const ver = r.versions && r.versions['viz-solution']
    const jobs = (r.trail || []).filter((e) => e.kind === 'job' && e.artifact && e.artifact.stage === 'viz-solution' && e.artifact.data && typeof e.artifact.data.code === 'string')
    const job = jobs.filter((e) => e.artifact.ver === ver).pop() || jobs[jobs.length - 1]
    if (job) return job.artifact.data.code
  }
  return (r.artifacts && r.artifacts.solution && typeof r.artifacts.solution.code === 'string') ? r.artifacts.solution.code : ''
}

/*
 * 키트 기록으로 끝까지 간 행의 등급을 지금 규칙(splitNotShown, kitGrade)으로 다시 계산한다.
 * 구성의 notShown 원문과 그때 시각화에 쓴 풀이 코드로 계산하고, 등급이 바뀌면 원래 값을 gradeBefore 에 남긴다
 */
export function regradeKit(r) {
  if (!r || r.record !== 'kit' || r.phase !== 'done') return
  const comp = r.artifacts && r.artifacts.composition
  if (!comp || !Array.isArray(comp.notShown) || (r.grade !== 'FULL' && r.grade !== 'PARTIAL')) return
  const { counted, ignored } = splitNotShown(comp.notShown, solutionCodeOf(r), comp.gaps)
  const g = kitGrade(counted)
  if (g.grade !== r.grade && r.gradeBefore === undefined) r.gradeBefore = r.grade
  r.grade = g.grade
  r.reasons = g.reasons.map((x) => x.code)
  r.notShown = counted
  r.notShownIgnored = ignored
}

/* 판정이 붙은 행의 실패 분류(src/lib/evalClassify.js) */
export function classifyOf(row) {
  return classifyRow(row, { judge: row.judge || judgeRow(row), solutionCode: solutionCodeOf(row.result), codes: violationCodes(row.result).final })
}

/*
 * 제공 단계(1~5). 통과 판정 j 를 받아 정한다. 기준은 eval/README.md 의 "제공 단계".
 * 1 제출용 풀이로 통과, 2 시각화용 풀이로 통과, 3 게이트 B 를 통과하고 끝까지 갔지만 통과 못함,
 * 4 검증하지 못한 풀이로 끝남, 5 그 밖(거절, 분석 실패, 오류)
 */
export function tierOf(row, j = row.judge || judgeRow(row)) {
  const r = row.result
  if (!r) return 5
  if (j.pass) return usedVizSolution(r) ? 2 : 1
  if (r.phase === 'done' && r.gates && r.gates.B && r.gates.B.ok) return 3
  if (r.phase === 'ended' && r.end && r.end.kind === 'unverified') return 4
  return 5
}

/* 제공 단계별 문제 수와 1~2, 1~3 단계 비율. rows 는 negative 와 retired 를 뺀 행 */
export function tierSummary(rows) {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  for (const row of rows) counts[tierOf(row)]++
  const n = rows.length
  const rate = (k) => (n ? Math.round((10000 * k) / n) / 10000 : null)
  return { n, counts, upTo2: rate(counts[1] + counts[2]), upTo3: rate(counts[1] + counts[2] + counts[3]) }
}

/* 통과 집계: 분류별, 전체(negative 제외), negative, 실패 사유와 위반 코드 분포, 무작위 대조 수 */
export function passSummary(rows) {
  const judged = rows.map((row) => ({ row, j: row.judge || judgeRow(row) }))
  const live = judged.filter((x) => x.row.category !== RETIRED)
  const main = live.filter((x) => !isNegative(x.row))
  const neg = live.filter((x) => isNegative(x.row))
  const cats = new Map()
  for (const x of main) {
    const k = x.row.category || '(none)'
    const e = cats.get(k) || { category: k, n: 0, pass: 0, quality: 0 }
    e.n++
    if (x.j.pass) e.pass++
    if (x.j.pass && x.row.quality && x.row.quality.pass) e.quality++
    cats.set(k, e)
  }
  for (const e of cats.values()) e.targetMet = e.pass >= Math.ceil(TARGET_CATEGORY * e.n)
  const count = (arr) => {
    const m = new Map()
    for (const k of arr) m.set(k, (m.get(k) || 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const fails = judged.filter((x) => !x.j.pass)
  const passN = main.filter((x) => x.j.pass).length
  return {
    total: main.length,
    pass: passN,
    targetMet: main.length > 0 && passN >= Math.ceil(TARGET_ALL * main.length),
    categories: [...cats.values()].sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)),
    negative: { n: neg.length, pass: neg.filter((x) => x.j.pass).length },
    tiers: tierSummary(main.map((x) => x.row)),
    quality: qualitySummary(main.map((x) => x.row)),
    metrics: metricsSummary(live.map((x) => x.row)),
    undetermined: judged.filter((x) => x.j.undetermined).length,
    reasons: count(fails.map((x) => x.j.reason)),
    codes: count(fails.flatMap((x) => violationCodes(x.row.result).final)),
    repairCodes: count(judged.flatMap((x) => violationCodes(x.row.result).repairs)),
    randomCompared: judged.filter((x) => randomCompared(x.row.result)).length,
    escalated: judged.filter((x) => x.row.result && x.row.result.escalated).length,
    legacyServer: judged.filter((x) => x.row.result && x.row.result.legacyServer).length,
  }
}

/* 이전 실행(base)과 이번 실행(cur)의 문제별 통과 비교 */
export function compareRuns(baseRows, curRows) {
  const base = new Map(baseRows.map((r) => [r.id, r]))
  const out = []
  for (const r of curRows) {
    const b = base.get(r.id)
    const now = (r.judge || judgeRow(r)).pass
    const before = b ? (b.judge || judgeRow(b)).pass : null
    out.push({ id: r.id, category: r.category || null, before, now, regressed: before === true && now === false })
  }
  return out
}

// ---------- 요약 ----------

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-')
const usd = (n) => `$${n.toFixed(4)}`

/*
 * 정의(eval/README.md 와 같다)
 * - 게이트 통과: 파이프라인이 끝까지 돌고 게이트 A, B 가 통과했으며, 게이트 C 를 돌린 경우 그것도 통과
 * - 기대 등급 일치: 끝까지 돈 문제 중 판정 등급이 기대 등급과 같은 비율
 * - 거짓 거절률: 상위 모델 계획이 게이트 C 를 통과한 건수 / 감사 대상(끝까지 돌았고 판정이 NONE·PARTIAL)
 *   중간에 끝난 문제(게이트 A 실패, 풀이 검증 실패 등)는 계획이 없어 분모에서 빼고 따로 센다
 */
export function summarize(rows) {
  const n = rows.length
  const done = rows.filter((r) => r.result && r.result.phase === 'done')
  const gatesPassed = rows.filter((r) => r.gatesPassed).length
  const match = done.filter((r) => r.result.grade === r.expected.grade).length
  const audited = rows.filter((r) => r.audit && r.audit.status !== 'skipped')
  const falseRef = audited.filter((r) => r.audit.status === 'falseRefusal').length
  const auditErr = audited.filter((r) => r.audit.status === 'error').length
  const pipelineUsd = rows.reduce((s, r) => s + r.cost.pipeline.usd, 0)
  const auditUsd = rows.reduce((s, r) => s + r.cost.audit.usd, 0)
  return {
    problems: n,
    completed: done.length,
    endedEarly: n - done.length,
    gatesPassed,
    gatePassRate: n ? gatesPassed / n : null,
    gradeMatch: match,
    gradeMatchRate: done.length ? match / done.length : null,
    auditable: audited.length - auditErr,
    falseRefusals: falseRef,
    falseRefusalRate: audited.length - auditErr ? falseRef / (audited.length - auditErr) : null,
    auditErrors: auditErr,
    pipelineUsd,
    auditUsd,
    avgPipelineUsd: n ? pipelineUsd / n : null,
  }
}

function byStageModel(rows) {
  const m = new Map()
  for (const r of rows) {
    for (const [part, c] of [['pipeline', r.cost.pipeline], ['audit', r.cost.audit]]) {
      for (const call of c.calls) {
        const k = `${part}|${call.task}|${call.model}`
        const e = m.get(k) || { part, task: call.task, model: call.model, calls: 0, inputTokens: 0, outputTokens: 0, usd: 0 }
        e.calls++
        e.inputTokens += call.inputTokens
        e.outputTokens += call.outputTokens
        e.usd += call.usd
        m.set(k, e)
      }
    }
  }
  return [...m.values()].sort((a, b) => a.part.localeCompare(b.part) || a.task.localeCompare(b.task) || a.model.localeCompare(b.model))
}

function verdictText(r) {
  if (!r.result) return `error: ${r.error}`
  if (r.result.phase === 'done') return r.result.grade
  return `ended: ${r.result.end ? r.result.end.kind : r.result.phase}`
}

/* 불변식 남음/버림 수. 결과 행에 claims 가 없으면 - */
export function claimsText(res) {
  const c = res && res.claims
  return c ? `${(c.kept || []).length}/${(c.dropped || []).length}` : '-'
}

function gateText(g) {
  if (!g) return '-'
  return g.ok ? 'pass' : `fail(${g.failed})`
}

function auditText(a) {
  if (!a || a.status === 'skipped') return '-'
  if (a.status === 'error') return `error(${a.error && a.error.code})`
  if (a.status === 'falseRefusal') return `false refusal (${a.auditGrade})`
  return `confirmed (${a.auditGrade})`
}

function oneLine(x, n = 600) {
  const s = (typeof x === 'string' ? x : JSON.stringify(x)) || ''
  const t = s.replace(/\s+/g, ' ')
  return t.length > n ? `${t.slice(0, n)}...` : t
}

/* 문제별 실패한 게이트 검사의 detail, 수정 요청에 보낸 실패 정보, 감사 계측 시도의 실패를 목록으로 */
function failureLines(rows) {
  const out = []
  for (const r of rows) {
    const res = r.result
    if (r.error) out.push(`- ${r.id}: 하네스 오류 ${oneLine(r.error)}`)
    if (!res) continue
    if (res.end) out.push(`- ${r.id}: 종료 ${res.end.kind} - ${oneLine(`${res.end.title} ${res.end.message || ''}`)}`)
    for (const [gate, g] of Object.entries(res.gates || {})) {
      if (!g || g.ok) continue
      for (const c of g.checks.filter((x) => !x.ok)) out.push(`- ${r.id}: 게이트 ${gate} ${c.check} 실패 - ${oneLine(c.detail)}`)
    }
    for (const t of res.trail || []) {
      if (t.kind === 'request' && t.failure) out.push(`- ${r.id}: ${t.stage}/${t.mode} 요청에 보낸 실패 ${oneLine(t.failure)}`)
      if (t.kind === 'job' && t.status === 'failed') out.push(`- ${r.id}: 작업 ${t.task} 실패 ${oneLine(t.error)}`)
    }
    const a = r.audit || {}
    for (const [i, at] of (a.attempts || []).entries()) {
      if (at.gate && !at.gate.ok) {
        for (const c of at.gate.checks.filter((x) => !x.ok)) out.push(`- ${r.id}: 감사 계측 ${i + 1}회차 게이트 C ${c.check} 실패 - ${oneLine(c.detail)}`)
      }
    }
    if (a.status === 'error') out.push(`- ${r.id}: 감사 오류 ${oneLine(a.error)}`)
  }
  return out
}

function renderConfig(cfg) {
  const s = cfg.summary
  const lines = []
  lines.push(`## ${cfg.label}`, '')
  lines.push(`라우팅 덧씌우기: ${cfg.routing || '없음(config/ai-routing.yml 그대로)'}${cfg.stoppedByCap ? ` / 비용 상한으로 ${cfg.rows.length}문제에서 멈춤` : ''}`, '')
  lines.push('| 문제 | 기대 | 판정 | 등급 일치 | 기대 뷰 | 판정 뷰 | A | B | C | 수정(분석/풀이/계측) | 불변식(남음/버림) | 감사 | 파이프라인 비용 | 감사 비용 | 시간(s) |')
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of cfg.rows) {
    const res = r.result
    const g = res ? res.gates : {}
    lines.push(
      `| ${r.id} | ${r.expected.grade} | ${verdictText(r)} | ${res && res.phase === 'done' ? (res.grade === r.expected.grade ? 'O' : 'X') : '-'} | ${r.expected.views.join(', ') || '-'} | ${res ? res.viewTypes.join(', ') || '-' : '-'} | ${gateText(g.A)} | ${gateText(g.B)} | ${gateText(g.C)} | ${res ? `${res.repairs.analyze}/${res.repairs.solve}/${res.repairs.instrument}` : '-'} | ${claimsText(res)} | ${auditText(r.audit)} | ${usd(r.cost.pipeline.usd)} | ${usd(r.cost.audit.usd)} | ${res ? (res.ms / 1000).toFixed(1) : '-'} |`,
    )
  }
  lines.push('')
  lines.push('| 지표 | 값 |', '|---|---|')
  lines.push(`| 문제 수 | ${s.problems} (끝까지 ${s.completed}, 중간 종료 ${s.endedEarly}) |`)
  lines.push(`| 게이트 통과율 | ${pct(s.gatesPassed, s.problems)} (${s.gatesPassed}/${s.problems}) |`)
  lines.push(`| 기대 등급 일치율 | ${pct(s.gradeMatch, s.completed)} (${s.gradeMatch}/${s.completed}, 끝까지 돈 문제 기준) |`)
  lines.push(`| 거짓 거절률 | ${pct(s.falseRefusals, s.auditable)} (${s.falseRefusals}/${s.auditable}${s.auditErrors ? `, 감사 오류 ${s.auditErrors}건 제외` : ''}) |`)
  lines.push(`| 건당 평균 비용(파이프라인) | ${s.avgPipelineUsd == null ? '-' : usd(s.avgPipelineUsd)} |`)
  lines.push(`| 비용 합계 | 파이프라인 ${usd(s.pipelineUsd)}, 감사 ${usd(s.auditUsd)} |`)
  lines.push('')
  lines.push('| 구분 | 작업 | 모델 | 호출 | 입력 토큰 | 출력 토큰 | 비용 |', '|---|---|---|---|---|---|---|')
  for (const e of byStageModel(cfg.rows)) {
    lines.push(`| ${e.part} | ${e.task} | ${e.model} | ${e.calls} | ${e.inputTokens} | ${e.outputTokens} | ${usd(e.usd)} |`)
  }
  lines.push('')
  if (cfg.pass) lines.push(renderPass(cfg))
  const fails = failureLines(cfg.rows)
  if (fails.length) lines.push('### 실패 상세', '', '전체 내용은 results.json 의 gates, trail, audit.attempts 에 있다.', '', ...fails, '')
  return lines.join('\n')
}

/* 지표 표. m 은 metricsSummary 의 값 */
export function renderMetrics(m, title = '지표') {
  const lines = [`#### ${title}`, '', `분모는 negative·retired 를 뺀 ${m.n}문제다. 통과하지 못한 문제는 아래 모든 지표에서 실패로 센다. 판정하지 못한 문제는 분모에 남기고 따로 적는다.`, '']
  lines.push('| 지표 | 값 | 판정하지 못함 | 실패 사유별 문제 수 |', '|---|---|---|---|')
  lines.push(`| ${METRIC_LABEL.generation} | ${m.generation.pass}/${m.n} ${pct(m.generation.pass, m.n)} | - | - |`)
  for (const k of ['render', 'quality', 'answer', 'vision']) {
    const x = m[k]
    if (k === 'vision' && !x.judged) { lines.push(`| ${METRIC_LABEL.vision} | 미측정 | - | - |`); continue }
    const why = (x.why || []).filter(([w]) => w !== 'not-pass').map(([w, c]) => `${w} ${c}`).join(', ')
    lines.push(`| ${METRIC_LABEL[k]} | ${x.pass}/${m.n} ${pct(x.pass, m.n)} | ${x.unknown} | ${why || '-'} |`)
  }
  lines.push(`| 문제당 금액(파이프라인) | ${m.usdPerProblem == null ? '-' : usd(m.usdPerProblem)} | - | - |`)
  lines.push(`| 문제당 시간 | ${m.secPerProblem == null ? '-' : `${m.secPerProblem}s`} | - | - |`)
  lines.push('')
  return lines.join('\n')
}

function renderPass(cfg) {
  const p = cfg.pass
  const lines = [`### 통과 기준 (${cfg.label})`, '']
  lines.push(`- 전체(negative 제외): ${p.pass}/${p.total} ${pct(p.pass, p.total)} / 목표 ${Math.round(TARGET_ALL * 100)}% ${p.targetMet ? '충족' : '미달'}`)
  lines.push(`- 분류별 목표(${Math.round(TARGET_CATEGORY * 100)}%) 미달: ${p.categories.filter((c) => !c.targetMet).map((c) => `${c.category} ${c.pass}/${c.n}`).join(', ') || '없음'}`)
  if (p.negative.n) lines.push(`- negative: ${p.negative.pass}/${p.negative.n} (기대 등급과 같음)`)
  if (p.quality) {
    const q = p.quality
    lines.push(`- 재생 품질 통과(negative 제외): ${q.pass}/${p.total} ${pct(q.pass, p.total)} (기존 통과 ${p.pass} 중 판정 ${q.judged}${q.unknown ? `, 재생 봉투가 없어 판정하지 못한 문제 ${q.unknown}` : ''}${q.why.length ? ` / 실패 사유별 문제 수: ${q.why.map(([k, n]) => `${k} ${n}`).join(', ')}` : ''})`)
  }
  if (p.metrics) lines.push('', renderMetrics(p.metrics))
  if (p.tiers) {
    const t = p.tiers
    lines.push(`- 제공 단계(negative 제외): 1단계 ${t.counts[1]}, 2단계 ${t.counts[2]}, 3단계 ${t.counts[3]}, 4단계 ${t.counts[4]}, 5단계 ${t.counts[5]} / 1~2단계 ${pct(t.counts[1] + t.counts[2], t.n)}, 1~3단계 ${pct(t.counts[1] + t.counts[2] + t.counts[3], t.n)}`)
  }
  lines.push(`- 무작위 대조를 실제로 한 문제: ${p.randomCompared}/${cfg.rows.length}`)
  if (p.escalated) lines.push(`- 계측을 상위 모델로 다시 받은 문제: ${p.escalated}`)
  if (p.legacyServer) lines.push(`- 서버가 새 요청 형식을 거절해 옛 순서로 진행한 문제: ${p.legacyServer} (이 문제들은 새 서버를 잰 결과가 아니다)`)
  if (p.undetermined) lines.push(`- 뷰 검사 판정 불가(기록의 뷰 통계가 없는 옛 결과): ${p.undetermined}`)
  lines.push('')
  lines.push('| 분류 | 통과 | 재생 품질 통과 | 문제 수 | 목표 |', '|---|---|---|---|---|')
  for (const c of p.categories) lines.push(`| ${c.category} | ${c.pass} | ${p.quality && p.quality.judged ? c.quality ?? 0 : '-'} | ${c.n} | ${c.targetMet ? 'O' : 'X'} |`)
  lines.push('')
  lines.push('| 문제 | 분류 | 난이도 | 통과 | 렌더링 | 재생 품질 | 정답 표시 | 비전 판정 | 제공 단계 | 실패 사유 | 위반 코드 | 무작위 대조 | 금액 | 시간(s) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of cfg.rows) {
    const j = r.judge || judgeRow(r)
    const codes = violationCodes(r.result).final
    lines.push(`| ${r.id} | ${r.category || '-'} | ${r.tier || '-'} | ${j.pass ? 'O' : 'X'} | ${renderText(r.render)} | ${qualityText(r.quality)} | ${answerText(r.quality)} | ${r.vision ? (r.vision.pass ? 'O' : `X(${r.vision.fails.join(', ') || 'defect'})`) : isNegative(r) ? '-' : j.pass ? '?' : 'X'} | ${isNegative(r) ? '-' : tierOf(r, j)} | ${j.reason || '-'} | ${codes.join(', ') || '-'} | ${randomCompared(r.result) ? 'O' : '-'} | ${usd(r.cost.pipeline.usd + r.cost.audit.usd)} | ${r.result ? (r.result.ms / 1000).toFixed(1) : '-'} |`)
  }
  lines.push('')
  if (p.reasons.length) {
    lines.push('| 실패 사유(게이트.검사) | 문제 수 |', '|---|---|')
    for (const [k, n] of p.reasons) lines.push(`| ${k} | ${n} |`)
    lines.push('')
  }
  if (p.codes.length) {
    lines.push('| 실패한 문제의 마지막 위반 코드 | 문제 수 |', '|---|---|')
    for (const [k, n] of p.codes) lines.push(`| ${k} | ${n} |`)
    lines.push('')
  }
  if (p.repairCodes.length) {
    lines.push('| 수정 요청에 보낸 위반 코드 | 횟수 |', '|---|---|')
    for (const [k, n] of p.repairCodes) lines.push(`| ${k} | ${n} |`)
    lines.push('')
  }
  return lines.join('\n')
}

function renderBaseline(baseLabel, cmp) {
  const lines = [`## 이전 실행과 비교 (${baseLabel})`, '']
  const regressed = cmp.filter((c) => c.regressed)
  const fixed = cmp.filter((c) => c.before === false && c.now === true)
  lines.push(`- 통과에서 실패로 바뀐 문제: ${regressed.map((c) => c.id).join(', ') || '없음'}`)
  lines.push(`- 실패에서 통과로 바뀐 문제: ${fixed.map((c) => c.id).join(', ') || '없음'}`)
  lines.push(`- 이전 실행에 없던 문제: ${cmp.filter((c) => c.before == null).map((c) => c.id).join(', ') || '없음'}`)
  lines.push('')
  lines.push('| 문제 | 분류 | 이전 | 이번 |', '|---|---|---|---|')
  const t = (x) => (x == null ? '-' : x ? 'O' : 'X')
  for (const c of cmp) lines.push(`| ${c.id} | ${c.category || '-'} | ${t(c.before)} | ${t(c.now)}${c.regressed ? ' (퇴행)' : ''} |`)
  lines.push('')
  return lines.join('\n')
}

function renderCompare(configs) {
  const lines = ['## 비교', '']
  lines.push(`| 지표 | ${configs.map((c) => c.label).join(' | ')} |`)
  lines.push(`|---|${configs.map(() => '---').join('|')}|`)
  const row = (name, f) => lines.push(`| ${name} | ${configs.map((c) => f(c.summary)).join(' | ')} |`)
  row('게이트 통과율', (s) => pct(s.gatesPassed, s.problems))
  row('기대 등급 일치율', (s) => pct(s.gradeMatch, s.completed))
  row('거짓 거절률', (s) => pct(s.falseRefusals, s.auditable))
  row('건당 평균 비용', (s) => (s.avgPipelineUsd == null ? '-' : usd(s.avgPipelineUsd)))
  row('감사 비용', (s) => usd(s.auditUsd))
  lines.push('')
  const ids = configs[0].rows.map((r) => r.id)
  lines.push(`| 문제 | ${configs.map((c) => c.label).join(' | ')} |`)
  lines.push(`|---|${configs.map(() => '---').join('|')}|`)
  for (const id of ids) {
    lines.push(`| ${id} | ${configs.map((c) => {
      const r = c.rows.find((x) => x.id === id)
      return r ? `${verdictText(r)} ${usd(r.cost.pipeline.usd)}` : '-'
    }).join(' | ')} |`)
  }
  lines.push('')
  return lines.join('\n')
}

/* 보고서 첫머리의 실패 분류 표와 실패한 문제 목록. 판정 기준과 분류 규칙은 eval/README.md 의 "실패 분류" */
export function renderClassify(cfg) {
  const rows = cfg.rows.map((r) => (r.classify ? r : { ...r, classify: classifyOf(r) }))
  const s = classifySummary(rows)
  const lines = [`## 실패 분류 (${cfg.label})`, '']
  lines.push(`| ${CLASSES.join(' | ')} |`, `|${CLASSES.map(() => '---').join('|')}|`, `| ${CLASSES.map((k) => s.counts[k]).join(' | ')} |`, '')
  if (s.counts.partial) lines.push(`키트 partial 의 notShown 항목: ${ITEM_CLASSES.map((k) => `${k} ${s.items[k]}`).join(', ')}`, '')
  const bad = rows.filter((r) => r.classify.kind !== 'pass')
  if (bad.length) {
    lines.push('| 문제 | 분류 | 판정 사유 |', '|---|---|---|')
    for (const r of bad) lines.push(`| ${r.id} | ${classifyText(r.classify).replace(/\|/g, '/')} | ${r.classify.reason || '-'} |`)
    lines.push('')
  }
  return lines.join('\n')
}

function renderReport(meta, configs) {
  const head = [
    `# AI Problem Lab 평가 결과 ${meta.startedAt}`,
    '',
    `- 모드: ${meta.dryRun ? 'dry-run(가짜 게이트웨이, API 호출 없음. 비용은 프롬프트 바이트 수로 어림한 값)' : meta.modelSource === 'cli' ? '구독 CLI(claude -p 로 모델 호출을 대신함. API 청구 없음. 비용은 CLI 가 보고한 토큰을 정가로 환산한 값이고, 출력 상한·캐시·서버 측 폴백은 운영 호출과 다르다)' : '실제 Claude API'}`,
    `- 평가 세트: ${meta.problemCount}문제 (${meta.problemsDir})`,
    `- 비용 상한: $${meta.maxUsd} / 누적 ${usd(meta.spentUsd)}${meta.stoppedByCap ? ' / 상한에 도달해 멈춤' : ''}`,
    `- 감사: ${meta.audit ? '켬' : '끔'}`,
    meta.scene ? `- 키트 경로: ${meta.scene}` : '',
    meta.mistake === 'on' ? '- 틀린 변형: on' : '',
    meta.custom === 'on' ? '- 모델이 쓴 구성 요소(custom): 켬' : '',
    meta.replayGates && meta.replayGates !== 'off' ? `- 재생 품질 게이트: ${meta.replayGates}` : '',
    meta.scale ? `- 실행 규모: ${meta.scale}` : '',
    meta.sets && meta.sets.length ? `- 세트 목록: ${meta.sets.join(', ')}` : '',
    `- FE 코드: ${meta.feRoot || ROOT} / AI 서버: ${meta.aiDir || '-'}`,
    meta.command ? `- 명령: \`${meta.command}\`` : '',
    '',
  ].join('\n')
  const tail = meta.baseline ? renderBaseline(meta.baseline.label, meta.baseline.compare) : ''
  return [head, ...configs.map(renderClassify), ...configs.map(renderConfig), configs.length > 1 ? renderCompare(configs) : '', tail].join('\n')
}

/*
 * 결과 행에 분류·난이도를 채우고 통과 판정을 다시 계산한다(이전 결과 파일에도 쓴다).
 * envOf(행) 을 주면 그 재생 봉투로 재생 품질도 다시 계산한다. 주지 않으면 행에 있던 값을 두고, 통과하지 못하게 된 행만 not-pass 로 바꾼다
 */
function annotate(rows, byId, envOf = null) {
  for (const r of rows) {
    const p = byId.get(r.id)
    if (p) {
      if (r.category == null) r.category = p.category ?? null
      if (r.tier == null) r.tier = p.tier ?? null
      // 지금 뺀 문제는 실행 당시 분류 대신 retired 로 센다
      if (p.category === RETIRED && r.category !== RETIRED) {
        r.originalCategory = r.category
        r.category = RETIRED
      }
      // 기대 뷰는 지금 문제 파일의 값으로 판정한다
      r.expected = { grade: p.expected.grade, views: p.expected.views }
    }
    regradeKit(r.result)
    r.judge = judgeRow(r)
    r.classify = classifyOf(r)
    if (envOf) r.quality = rowQuality(r, p, envOf(r))
    else if (r.quality && !r.judge.pass) r.quality = rowQuality(r, p, null)
    if (r.render && !r.judge.pass) r.render = rowRender(r, r.quality, null)
  }
}

const labelDir = (label) => String(label).replace(/[^\w.-]+/g, '_')

/*
 * 결과 폴더에서 행의 재생 봉투를 찾는 함수. 실행이 남긴 <폴더>/<설정>/envelopes/<id>.json 을 먼저, 없으면 extra 폴더들과 <폴더>/replay 의
 * <id>/envelope.json(ai-replay.mjs 출력)을 읽는다. 없으면 null
 */
function envelopeFinder(dir, label, extra = []) {
  const places = [(id) => path.join(dir, labelDir(label), 'envelopes', `${id}.json`), ...[...extra, path.join(dir, 'replay')].map((d) => (id) => path.join(d, id, 'envelope.json'))]
  return (row) => {
    for (const at of places) {
      const f = at(row.id)
      if (!existsSync(f)) continue
      try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')) } catch { /* 읽지 못한 파일은 다음 자리를 본다 */ }
    }
    return null
  }
}

function readResults(dir) {
  const f = path.join(dir, 'results.json')
  if (!existsSync(f)) throw new Error(`${f} not found`)
  return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, ''))
}

function problemIndex(dir) {
  const m = new Map()
  if (!existsSync(dir)) return m
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    try {
      const p = JSON.parse(readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, ''))
      if (p && p.id) m.set(p.id, p)
    } catch {
      // 형식 검사는 실행 경로가 한다
    }
  }
  return m
}

function baselineOf(o, byId, curRows) {
  if (!o.baseline) return null
  const b = readResults(o.baseline)
  const rows = (b.configs && b.configs[0] && b.configs[0].rows) || []
  annotate(rows, byId)
  return { label: o.baseline, compare: compareRuns(rows, curRows) }
}

/*
 * 재실행 페이지(eval/replay.html)를 띄워 fn(page) 를 부른다. Vite 와 chromium 을 이 함수가 띄우고 끈다(API 호출 없음).
 * --no-render 이거나 띄우지 못하면 fn(null) 이다
 */
async function withReplayPage(o, fn) {
  let vite = null
  let browser = null
  let page = null
  if (o.render) {
    try {
      vite = await startVite(o, randomBytes(24).toString('hex'))
      const { chromium } = await import('playwright')
      browser = await chromium.launch({ headless: true, ...(o.chromium ? { executablePath: o.chromium } : {}) })
      page = await openReplayPage(o, browser)
    } catch (e) {
      console.log(`render: ${e.message}, rendering is not judged`)
    }
  }
  try {
    return await fn(page)
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (vite) await vite.close().catch(() => {})
  }
}

/*
 * 결과 폴더 하나를 지금의 통과 기준으로 다시 판정한다. 재생 봉투가 있으면 재생 품질·정답 표시·렌더링도 다시 판정한다.
 * 문제 파일은 --problems 를 주었으면 그 폴더, 아니면 results.json 의 meta.problemsDir(없으면 --problems 기본값)와 그 실행 세트 목록의 dir 폴더에서 읽는다.
 * rescore.md, rescored.json 을 그 폴더에 쓰고, catalog 가 true 이고 실제 실행 결과면 카탈로그를 갱신한다. 반환: 다시 판정한 데이터
 */
async function rescoreDir(o, dir, { catalog }) {
  const data = readResults(dir)
  const probDir = o.problemsGiven ? o.problems : (data.meta.problemsDir && existsSync(data.meta.problemsDir) ? data.meta.problemsDir : o.problems)
  const byId = problemIndex(probDir)
  for (const name of data.meta.sets || []) {
    try {
      const set = readSet(name)
      if (set.dir) for (const [id, p] of problemIndex(path.resolve(probDir, set.dir))) if (!byId.has(id)) byId.set(id, p)
    } catch (e) {
      console.log(`rescore: ${e.message}`)
    }
  }
  const finders = new Map()
  for (const c of data.configs) {
    finders.set(c, envelopeFinder(dir, c.label, o.qualityReplay))
    annotate(c.rows, byId, finders.get(c))
  }
  await withReplayPage(o, async (page) => {
    for (const c of data.configs) await renderRows(page, c.rows, finders.get(c))
  })
  const vision = readVision(o.vision)
  for (const c of data.configs) {
    applyVision(c.rows, vision)
    c.pass = passSummary(c.rows)
  }
  const meta = { ...data.meta, baseline: baselineOf(o, byId, data.configs[0].rows) }
  const report = `> 지금의 통과 기준으로 다시 판정한 결과(${new Date().toISOString()}). 문제 파일: ${probDir}\n\n${renderReport(meta, data.configs)}`
  writeFileSync(path.join(dir, 'rescore.md'), report, 'utf8')
  writeFileSync(path.join(dir, 'rescored.json'), JSON.stringify({ meta, configs: data.configs }, null, 2), 'utf8')
  // 실제 실행 결과만 카탈로그에 넣는다
  if (catalog && !data.meta.dryRun && data.meta.modelSource !== 'cli') updateCatalog(o, { rows: data.configs[0].rows, meta: data.meta, outDir: dir, usdSpent: spentIn(dir) }, probDir)
  for (const c of data.configs) {
    const m = c.pass.metrics
    console.log(`[${c.label}] pass ${c.pass.pass}/${c.pass.total}, replay quality ${c.pass.quality.pass}/${c.pass.total} (judged ${c.pass.quality.judged}, unknown ${c.pass.quality.unknown}), render ${m.render.pass}/${m.n} (unknown ${m.render.unknown}), answer ${m.answer.pass}/${m.n} (unknown ${m.answer.unknown}), negative ${c.pass.negative.pass}/${c.pass.negative.n}`)
  }
  console.log(`report: ${path.join(dir, 'rescore.md')}`)
  return data
}

/* --rescore: 이전 결과 폴더를 지금의 통과 기준으로 다시 판정해 rescore.md 를 쓴다(API 호출 없음) */
async function rescore(o) {
  await rescoreDir(o, o.rescore, { catalog: true })
}

/* 스모크 규모의 저장 결과 재판정. --smoke-results 폴더마다 다시 판정하고(카탈로그는 고치지 않는다) 보고서에 붙일 절을 돌려준다 */
async function smokeRescore(o) {
  const lines = ['## 스모크: 저장 결과 재판정', '']
  for (const dir of o.smokeResults) {
    const data = await rescoreDir({ ...o, catalog: null, baseline: null, problemsGiven: false, problems: path.join(ROOT, 'eval', 'problems') }, dir, { catalog: false })
    const c = data.configs[0]
    lines.push(renderMetrics(c.pass.metrics, `${dir} (${c.label}, 보고서 ${path.join(dir, 'rescore.md')})`))
  }
  return lines.join('\n')
}

// ---------- 평가 카탈로그 ----------

const CATEGORY_LABEL = {
  'impl-sim': '구현, 시뮬레이션', sorting: '정렬과 정렬 뒤 처리', 'binary-search': '정렬된 배열에서의 이분 탐색',
  'parametric-search': '답에 대한 이분 탐색과 판정 함수', 'two-pointers': '투 포인터', 'sliding-window': '슬라이딩 윈도우',
  'prefix-sum': '누적 합, 차분 배열', greedy: '그리디', 'dp-1d': '1차원 DP', 'dp-2d': '2차원 DP(격자, 두 수열)',
  'dp-knapsack': '냅색', 'dp-interval': '구간 DP, LIS 류', 'grid-search': '격자 BFS·DFS', 'graph-traversal': '그래프 BFS·DFS, 연결 요소',
  'shortest-path': '다익스트라, 벨만-포드, 플로이드', mst: '최소 신장 트리', 'topo-sort': '위상 정렬', 'union-find': '유니온 파인드',
  'range-tree': '세그먼트 트리, 펜윅 트리', stack: '스택, 단조 스택', 'queue-deque': '큐, 덱', heap: '우선순위 큐',
  string: '문자열 처리, 패턴 매칭', 'number-theory': '정수론, 조합', backtracking: '백트래킹',
}
const GEN_START = '<!-- generated:start -->'
const GEN_END = '<!-- generated:end -->'
const TIER_TEXT = { easy: '쉬움', medium: '중간', hard: '고난도' }

const setOf = (p) => (p.category === RETIRED ? 'retired' : p.source === 'boj' && p.tier === 'hard' ? 'hard' : p.source === 'boj' ? 'main' : p.category === NEGATIVE ? 'negative' : 'aux')
const cell = (s) => String(s == null ? '' : s).replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ')

function catalogJsonPath() {
  return path.join(ROOT, 'eval', 'out', 'catalog.json')
}

// 문서 표의 "묻는 것" 칸(id 열 다음 셋째 칸). 문제 파일에 summary 가 없을 때 쓴다
function summariesFromDoc(text) {
  const m = new Map()
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    if (!line.startsWith('|')) continue
    const c = line.split('|').slice(1, -1).map((x) => x.trim())
    const id = (c[0] || '').replace(/^\[([^\]]+)\].*$/, '$1')
    if (/^[a-z0-9][a-z0-9-]*$/.test(id) && c.length >= 5 && c[3] && c[3] !== '---') m.set(id, c[3])
  }
  return m
}

// 계획의 뷰 조합(scalars, log 를 뺀 유형을 정렬해 +로 이음)과 freeform 사용 여부
export function qualityOf(res) {
  const plan = res && res.artifacts && res.artifacts.plan
  if (!plan || !Array.isArray(plan.views)) return { combo: null, freeform: null }
  const types = [...new Set(plan.views.map((v) => v.type).filter((t) => t !== 'scalars' && t !== 'log'))].sort()
  return { combo: types.join('+') || '(none)', freeform: typeof plan.freeform === 'string' && plan.freeform.trim() !== '' }
}

/* 유형 안 일관성: 최근 결과에 계획이 있는 문제 중 가장 흔한 뷰 조합과 같은 문제 수, freeform 을 쓴 문제 수 */
export function consistencyOf(items) {
  const xs = items.map((p) => p.last).filter((h) => h && h.combo)
  if (!xs.length) return { planned: 0, comboTop: null, comboSame: 0, freeform: 0 }
  const counts = new Map()
  for (const h of xs) counts.set(h.combo, (counts.get(h.combo) || 0) + 1)
  const [comboTop, comboSame] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
  return { planned: xs.length, comboTop, comboSame, freeform: xs.filter((h) => h.freeform).length }
}

/* 결과 행으로 catalog.json 을 갱신한다. 실행에 없던 문제는 이전 결과를 둔다. 반환: 새 카탈로그 */
export function mergeCatalog(prev, { problems, rows, run, docSummaries = new Map() }) {
  const old = new Map(((prev && prev.problems) || []).map((p) => [p.id, p]))
  const byRow = new Map(rows.map((r) => [r.id, r]))
  const list = problems.map((p) => {
    const o = old.get(p.id) || {}
    const r = byRow.get(p.id)
    // 실행마다의 결과를 시각 순으로 쌓는다. 같은 실행을 다시 넣으면 바꾼다
    const history = (o.history || (o.last ? [o.last] : [])).filter((h) => h.runId !== run.runId)
    if (r) {
      const j = r.judge || judgeRow(r)
      history.push({ runId: run.runId, at: run.at, pass: j.pass, stage: j.reason || null, code: violationCodes(r.result).final[0] || null, ...qualityOf(r.result), quality: r.quality ? r.quality.pass : null, qualityWhy: r.quality && r.quality.pass === false ? r.quality.why : [], render: r.render ? r.render.pass : null, answer: r.quality ? r.quality.answer ?? null : null, vision: r.vision ? r.vision.pass : null })
    }
    history.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    return {
      id: p.id, set: setOf(p), url: p.url || null, title: p.title || null, tier: p.tier || null,
      category: p.category || null, summary: p.summary || docSummaries.get(p.id) || o.summary || '',
      expectedViews: p.expected.views, expectedGrade: p.expected.grade, last: history[history.length - 1] || null, history,
    }
  })
  const tally = (items) => {
    const t = new Map()
    for (const p of items) {
      if (!p.category) continue
      const k = `${p.set}|${p.category}`
      const e = t.get(k) || { pass: 0, total: 0, run: 0, quality: 0, qualityJudged: 0 }
      e.total++
      if (p.last) e.run++
      if (p.last && p.last.pass) e.pass++
      // 재생 품질은 통과한 문제 중 판정한 것만 센다
      if (p.last && p.last.pass && p.last.quality != null) e.qualityJudged++
      if (p.last && p.last.pass && p.last.quality === true) e.quality++
      t.set(k, e)
    }
    return t
  }
  const before = tally([...old.values()])
  const after = tally(list)
  // 그 세트·유형 문제가 처음 들어간 실행의 통과 수
  const firstOf = (set, c) => {
    const hs = list.filter((p) => p.set === set && p.category === c).flatMap((p) => p.history)
    if (!hs.length) return null
    const at = hs.reduce((m, h) => (h.at < m ? h.at : m), hs[0].at)
    const xs = hs.filter((h) => h.at === at)
    return { runId: xs[0].runId, at, pass: xs.filter((h) => h.pass).length, n: xs.length }
  }
  const side = (set, c) => {
    const a = after.get(`${set}|${c}`) || { pass: 0, total: 0, run: 0, quality: 0, qualityJudged: 0 }
    const b = before.get(`${set}|${c}`)
    return { pass: a.pass, total: a.total, run: a.run, quality: a.quality, qualityJudged: a.qualityJudged, prev: b && b.run ? b.pass : null, first: firstOf(set, c), ...consistencyOf(list.filter((p) => p.set === set && p.category === c)) }
  }
  const categories = CATEGORIES.map((id) => {
    const fails = list.filter((p) => p.category === id && p.last && !p.last.pass)
    const counts = new Map()
    for (const p of fails) {
      const k = p.last.code ? `${p.last.stage} (${p.last.code})` : p.last.stage
      counts.set(k, (counts.get(k) || 0) + 1)
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || null
    return { id, content: CATEGORY_LABEL[id], main: side('main', id), aux: side('aux', id), topFailure: top ? { reason: top[0], count: top[1] } : null }
  })
  const runs = ((prev && prev.runs) || []).filter((x) => x.runId !== run.runId)
  runs.push(run)
  runs.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return { updatedAt: new Date().toISOString(), categories, negative: side('negative', NEGATIVE), problems: list, runs }
}

function passText(s) {
  return s.run ? `${s.pass}/${s.total}` : '-'
}

function deltaText(s) {
  if (s.prev == null || !s.run) return '-'
  const d = s.pass - s.prev
  return d > 0 ? `+${d}` : String(d)
}

function resultText(last) {
  if (!last) return '미실행'
  return last.pass ? '통과' : '실패'
}

// 유형 표의 재생 품질 칸. 통과한 문제 중 판정한 문제가 없으면 '-'
function qualityCell(s) {
  return s.qualityJudged ? `${s.quality}/${s.total}` : '-'
}

// 문제 표의 재생 품질 칸. 통과하지 못했거나 판정하지 못한 문제는 '-'
function qualityLast(last) {
  if (!last || !last.pass || last.quality == null) return '-'
  return last.quality ? '통과' : `실패(${(last.qualityWhy || []).join(', ')})`
}

function problemTable(items, main) {
  const lines = [`| ${main ? '번호' : 'id'} | 제목 | 난이도 | 묻는 것 | 기대 | 결과 | 재생 품질 | 실패 사유 | 최근 실행 |`, '| --- | --- | --- | --- | --- | --- | --- | --- | --- |']
  for (const p of items) {
    const name = main && p.url ? `[${p.id.replace(/^boj-/, '')}](${p.url})` : p.id
    const expect = p.set === 'negative' ? p.expectedGrade : p.expectedViews.join(', ') || '-'
    const why = p.last && !p.last.pass ? `${p.last.stage}${p.last.code ? ` (${p.last.code})` : ''}` : '-'
    lines.push(`| ${name} | ${cell(p.title)} | ${TIER_TEXT[p.tier] || '-'} | ${cell(p.summary) || '-'} | ${expect} | ${resultText(p.last)} | ${qualityLast(p.last)} | ${cell(why)} | ${p.last ? p.last.at : '-'} |`)
  }
  return lines.join('\n')
}

function comboText(s) {
  return s.planned ? `${s.comboSame}/${s.planned} (${s.comboTop})` : '-'
}

// 유형별 일치 수의 합 / 계획이 있는 문제 수의 합(주 세트)
function comboTotal(cats) {
  const same = cats.reduce((a, c) => a + (c.main.comboSame || 0), 0)
  const planned = cats.reduce((a, c) => a + (c.main.planned || 0), 0)
  return planned ? `${same}/${planned} ${pct(same, planned)}` : '-'
}

function firstText(s) {
  return s.first && s.run ? `${s.first.pass}/${s.first.n} → ${s.pass}/${s.run}` : '-'
}

/* 실행마다 통과율과, 같은 문제 묶음을 돌린 직전 실행 대비 통과에서 실패, 실패에서 통과로 바뀐 수 */
export function trendRows(cat) {
  const byRun = new Map()
  const comboByRun = new Map()
  for (const p of cat.problems) for (const h of p.history || []) {
    if (!byRun.has(h.runId)) byRun.set(h.runId, new Map())
    byRun.get(h.runId).set(p.id, h.pass)
    if (!comboByRun.has(h.runId)) comboByRun.set(h.runId, new Map())
    comboByRun.get(h.runId).set(p.id, h.combo || null)
  }
  const runs = [...cat.runs].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  // 직전 비교 대상: 같은 세트를 돌린 바로 앞 실행. 두 실행에 모두 있는 문제만 비교하고 새 문제 수는 따로 센다
  return runs.map((r, i) => {
    const prev = runs.slice(0, i).reverse().find((x) => x.set === r.set && (x.ids || []).some((id) => (r.ids || []).includes(id)))
    let regressed = null
    let fixed = null
    let fresh = null
    let common = []
    let passSame = null
    let comboPairs = null
    let comboSame = null
    if (prev) {
      const a = byRun.get(prev.runId) || new Map()
      const b = byRun.get(r.runId) || new Map()
      common = (r.ids || []).filter((id) => (prev.ids || []).includes(id))
      regressed = common.filter((id) => a.get(id) === true && b.get(id) === false).length
      fixed = common.filter((id) => a.get(id) === false && b.get(id) === true).length
      fresh = (r.ids || []).length - common.length
      // 재현율: 겹치는 문제 중 통과 여부가 같은 수, 두 실행 모두 계획이 있는 문제 중 뷰 조합이 같은 수
      passSame = common.filter((id) => a.get(id) === b.get(id)).length
      const ca = comboByRun.get(prev.runId) || new Map()
      const cb = comboByRun.get(r.runId) || new Map()
      const both = common.filter((id) => ca.get(id) && cb.get(id))
      comboPairs = both.length
      comboSame = both.filter((id) => ca.get(id) === cb.get(id)).length
    }
    return { runId: r.runId, at: r.at, set: r.set, baseline: !!r.baseline, pass: r.pass, judged: r.judged, prevRunId: prev ? prev.runId : null, regressed, fixed, fresh, common: common.length, passSame, comboPairs, comboSame }
  })
}

/* catalog.json 으로 문서의 생성 구간(개선 추이, 5~7절)을 만든다 */
export function renderCatalog(cat) {
  const out = []
  const total = (set) => {
    const xs = cat.problems.filter((p) => p.set === set)
    return `${xs.filter((p) => p.last && p.last.pass).length}/${xs.length}`
  }
  out.push('## 개선 추이', '', '실행마다의 통과 수(실행 당시 판정 대상, 지금 기준으로 다시 판정). "직전 대비" 는 같은 세트를 돌린 바로 앞 실행과 두 실행에 모두 있는 문제만 비교한 수이고, "비교 안 한 새 문제" 는 앞 실행에 없던 문제 수다.', '')
  out.push('"통과 여부 같음" 과 "뷰 조합 같음" 은 겹치는 문제 중 직전 실행과 결과가 같은 비율이다(뷰 조합은 두 실행 모두 계획이 있는 문제만). 코드가 같은 두 실행이면 측정 잡음, 다르면 변경 효과와 잡음이 섞인 값이다.', '')
  out.push('| 시각 | 세트 | 코드 | 통과/판정 | 통과율 | 직전 대비 통과→실패 | 직전 대비 실패→통과 | 비교 안 한 새 문제 | 통과 여부 같음 | 뷰 조합 같음 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const t of cat.trend || trendRows(cat)) {
    const same = t.passSame == null ? '-' : `${t.passSame}/${t.common} ${pct(t.passSame, t.common)}`
    const combo = t.comboSame == null || !t.comboPairs ? '-' : `${t.comboSame}/${t.comboPairs} ${pct(t.comboSame, t.comboPairs)}`
    out.push(`| ${t.at} | ${t.set} | ${t.baseline ? '개선 전' : '작업 브랜치'} | ${t.pass}/${t.judged} | ${pct(t.pass, t.judged)} | ${t.regressed ?? '-'} | ${t.fixed ?? '-'} | ${t.fresh ?? '-'} | ${same} | ${combo} |`)
  }
  out.push('')
  out.push('## 5. 유형별 결과', '', `갱신 ${cat.updatedAt}. 통과 수는 문제별 최근 결과로 센다("-" 는 실행한 문제가 없음). "처음 실행 대비" 는 그 유형·세트 문제가 처음 들어간 실행의 통과/실행 수에서 지금의 통과/실행 수로 바뀐 것이다.`, '')
  out.push('"재생 품질(주 세트)" 는 통과한 문제 중 재생 품질 기준(`front_allgo/eval/README.md` 의 "재생 품질 판정")도 통과한 문제 수다. 재생 봉투가 남지 않은 옛 실행의 문제는 세지 않고, 판정한 문제가 없으면 "-" 다.', '')
  out.push('| 유형 | 내용 | 주 세트 | 재생 품질(주 세트) | 보조 세트 | 직전 대비(주/보조) | 처음 실행 대비(주 / 보조) | 주 세트 뷰 조합 일치 | freeform(주/보조) | 가장 많은 실패 사유 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  const qualityTotal = (set) => {
    const xs = cat.problems.filter((p) => p.set === set)
    return xs.some((p) => p.last && p.last.pass && p.last.quality != null) ? `${xs.filter((p) => p.last && p.last.pass && p.last.quality === true).length}/${xs.length}` : '-'
  }
  for (const c of cat.categories) {
    out.push(`| \`${c.id}\` | ${c.content} | ${passText(c.main)} | ${qualityCell(c.main)} | ${passText(c.aux)} | ${deltaText(c.main)} / ${deltaText(c.aux)} | ${firstText(c.main)} / ${firstText(c.aux)} | ${comboText(c.main)} | ${c.main.freeform ?? 0}/${c.aux.freeform ?? 0} | ${c.topFailure ? `${cell(c.topFailure.reason)} ${c.topFailure.count}건` : '-'} |`)
  }
  out.push(`| 합계 | | ${total('main')} | ${qualityTotal('main')} | ${total('aux')} | | | ${comboTotal(cat.categories)} | | negative ${total('negative')} |`, '')
  out.push('## 6. 문제별 결과', '', '### 6.1 주 세트(백준)', '')
  const sections = (set, main) => {
    let n = 0
    for (const id of CATEGORIES) {
      n++
      const items = cat.problems.filter((p) => p.set === set && p.category === id)
      if (!items.length) continue
      out.push(`#### ${main ? '6.1' : '6.2'}.${n} \`${id}\` ${CATEGORY_LABEL[id]}`, '', problemTable(items, main), '')
    }
  }
  if (cat.problems.some((p) => p.set === 'main')) sections('main', true)
  else out.push('문제 파일 없음.', '')
  out.push('### 6.2 보조 세트(직접 쓴 문제)', '')
  sections('aux', false)
  const neg = cat.problems.filter((p) => p.set === 'negative')
  if (neg.length) out.push(`#### 6.2.${CATEGORIES.length + 1} 그릴 수 없는 문제 (\`negative\`)`, '', problemTable(neg, false), '')
  const retired = cat.problems.filter((p) => p.set === 'retired')
  if (retired.length) out.push('### 6.3 교체해 뺀 문제', '', '집계에서 빼고 이력만 남긴다.', '', problemTable(retired, true), '')
  out.push('## 7. 실행 기록', '', '| 시각 | 세트 | 코드 | 문제 수 | 통과 | 재생 품질 통과 | 금액 | 결과 폴더 |', '| --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const r of [...cat.runs].reverse()) out.push(`| ${r.at} | ${r.set} | ${r.baseline ? '개선 전' : '작업 브랜치'} | ${r.problems} | ${r.pass}/${r.judged} | ${r.quality && r.quality.judged ? `${r.quality.pass}/${r.judged}` : '-'} | $${Number(r.usd || 0).toFixed(4)} | \`${r.outDir}\` |`)
  out.push('')
  return out.join('\n')
}

/* 결과 폴더 하나를 카탈로그의 실행 항목과 판정된 행으로 바꾼다. eval/problems 에 없는 문제는 뺀다 */
function catalogRunOf(all, { rows, meta, outDir, usdSpent }) {
  const byId = new Map(all.map((p) => [p.id, p]))
  annotate(rows, byId)
  const inSet = rows.filter((r) => byId.has(r.id))
  if (!inSet.length) return null
  // 통과 수와 ids 는 지금 세트에 남은 문제만 센다(뺀 문제는 이력에만 남는다)
  const live = inSet.filter((r) => r.category !== RETIRED)
  const sets = new Set(live.map((r) => setOf(byId.get(r.id))))
  const label = { main: '주', aux: '보조', hard: '고난도', negative: 'negative' }
  const run = {
    runId: path.basename(outDir), at: meta.startedAt, outDir: path.relative(ROOT, outDir).replace(/\\/g, '/'),
    set: [...sets].map((s) => label[s]).join('+'), problems: inSet.length,
    pass: live.filter((r) => r.judge.pass).length, judged: live.length, usd: usdSpent,
    tiers: tierSummary(live.filter((r) => !isNegative(r))),
    quality: qualitySummary(live),
    // 지표 다섯 개(metricsSummary)와 실행 규모(--scale, 없으면 null)
    metrics: metricsSummary(live),
    scale: meta.scale || null,
    // --code 로 정한 값이 우선이고, 없으면 다른 FE 폴더(예: origin/main 워크트리)로 돈 실행을 개선 전 코드로 본다
    baseline: meta.code ? meta.code === 'baseline' : path.resolve(meta.feRoot || ROOT) !== ROOT,
    feHead: meta.feHead || null,
    aiHead: meta.aiHead || null,
    ids: live.map((r) => r.id),
  }
  return { run, rows: inSet }
}

function writeCatalog(o, cat) {
  const jsonFile = catalogJsonPath()
  // 대시보드가 실행별 추이와 재현율을 바로 읽도록 계산해 둔다
  cat.trend = trendRows(cat)
  writeFileSync(jsonFile, JSON.stringify(cat, null, 2), 'utf8')
  const docText = existsSync(o.catalog) ? readFileSync(o.catalog, 'utf8') : null
  if (docText == null) {
    console.log(`catalog: ${o.catalog} not found, wrote ${jsonFile} only`)
    return
  }
  // 표식은 그 줄에 표식만 있는 줄로 찾는다(설명 문장 속 표식 문자열은 건너뛴다)
  const lineAt = (marker, from = 0) => {
    const m = new RegExp(`^${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?$`, 'm').exec(docText.slice(from))
    return m ? from + m.index : -1
  }
  const s = lineAt(GEN_START)
  const e = s < 0 ? -1 : lineAt(GEN_END, s)
  if (s < 0 || e < s) {
    console.log(`catalog: markers not found in ${o.catalog}, wrote ${jsonFile} only`)
    return
  }
  const eol = docText.includes('\r\n') ? '\r\n' : '\n'
  const body = renderCatalog(cat).replace(/\n/g, eol)
  writeFileSync(o.catalog, `${docText.slice(0, s + GEN_START.length)}${eol}${eol}${body}${eol}${docText.slice(e)}`, 'utf8')
  console.log(`catalog: ${o.catalog}, ${jsonFile}`)
}

function docSummaries(o) {
  return summariesFromDoc(o.catalog && existsSync(o.catalog) ? readFileSync(o.catalog, 'utf8') : null)
}

/* 실제 실행(또는 실제 실행 결과의 재판정) 뒤에 catalog.json 과 문서 생성 구간을 갱신한다 */
/* 카탈로그가 다루는 문제: 문제 폴더(기본 --problems) 최상위 문제 파일. 하위 폴더 세트는 들어가지 않는다 */
export function catalogProblems(o, dir = null) {
  return loadProblems(dir || o.problems)
}

/*
 * 세트 목록의 dir 폴더 문제만 돌린 실행(검증 세트 등)의 카탈로그 실행 항목. 문제별 이력은 카탈로그에 넣지 않고 실행 한 줄만 둔다.
 * set 은 세트 목록 이름(예: holdout-1), ids 는 비운다(문제별 이력이 없어 직전 실행과의 문제별 비교를 하지 않는다). 세트 목록 없이 돈 실행이면 null
 */
export function setRunOf({ rows, meta, outDir, usdSpent }) {
  const sets = Array.isArray(meta.sets) ? meta.sets : []
  if (!sets.length || !rows.length) return null
  const live = rows.filter((r) => r.category !== RETIRED)
  for (const r of live) if (!r.judge) r.judge = judgeRow(r)
  return {
    runId: path.basename(outDir), at: meta.startedAt, outDir: path.relative(ROOT, outDir).replace(/\\/g, '/'),
    set: sets.join('+'), problems: rows.length,
    pass: live.filter((r) => r.judge.pass).length, judged: live.length, usd: usdSpent,
    tiers: tierSummary(live.filter((r) => !isNegative(r))), quality: qualitySummary(live), metrics: metricsSummary(live),
    scale: meta.scale || null, baseline: meta.code ? meta.code === 'baseline' : path.resolve(meta.feRoot || ROOT) !== ROOT,
    feHead: meta.feHead || null, aiHead: meta.aiHead || null, ids: [],
  }
}

function updateCatalog(o, input, problemsDir = null) {
  if (!o.catalog) return
  const all = catalogProblems(o, problemsDir)
  const x = catalogRunOf(all, input)
  const jsonFile = catalogJsonPath()
  if (!x) {
    // 하위 폴더 세트만 돌린 실행: 실행 기록에 한 줄만 더한다
    const run = setRunOf(input)
    const cur = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, 'utf8').replace(/^﻿/, '')) : null
    if (!run || !cur) {
      console.log(`catalog: no result for problems in ${problemsDir || o.problems}, not updated`)
      return
    }
    cur.runs = [...(cur.runs || []).filter((r) => r.runId !== run.runId), run].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    cur.updatedAt = new Date().toISOString()
    writeCatalog(o, cur)
    return
  }
  const prev = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, 'utf8').replace(/^﻿/, '')) : null
  writeCatalog(o, mergeCatalog(prev, { problems: all, rows: x.rows, run: x.run, docSummaries: docSummaries(o) }))
}

/* --rebuild-catalog: catalog.json 의 runs 결과 폴더(와 인자로 준 폴더)를 시각 순으로 다시 읽어 처음부터 만든다 */
function rebuildCatalog(o) {
  const jsonFile = catalogJsonPath()
  const prev = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, 'utf8').replace(/^﻿/, '')) : { runs: [] }
  const dirs = new Set([...prev.runs.map((r) => path.resolve(ROOT, r.outDir)), ...o.rebuildCatalog])
  const all = catalogProblems(o)
  const items = []
  // 하위 폴더 세트만 돌린 실행(검증 세트)은 실행 기록 한 줄로만 남긴다
  const setRuns = []
  for (const dir of dirs) {
    const data = readResults(dir)
    if (data.meta.dryRun || data.meta.modelSource === 'cli') continue
    const input = { rows: data.configs[0].rows, meta: data.meta, outDir: dir, usdSpent: spentIn(dir) }
    const x = catalogRunOf(all, input)
    if (x) items.push(x)
    else { const run = setRunOf(input); if (run) setRuns.push(run) }
  }
  items.sort((a, b) => (a.run.at < b.run.at ? -1 : 1))
  let cat = null
  const sums = docSummaries(o)
  for (const x of items) cat = mergeCatalog(cat, { problems: all, rows: x.rows, run: x.run, docSummaries: sums })
  if (!cat) throw new Error('no real run results to build the catalog from')
  cat.runs = [...cat.runs, ...setRuns].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  writeCatalog(o, cat)
  console.log(`catalog rebuilt from ${items.length} run(s)`)
}

// ---------- 고정 재생 ----------

const SEED_STAGES = ['ir', 'solution', 'brute']

/* 이전 결과에서 게이트 B 를 통과한 문제의 IR·풀이·완전탐색을 시드 항목으로. 반환 { seeds, ids, skipped } */
export function replaySeeds(rows) {
  const seeds = []
  const ids = []
  const skipped = []
  for (const r of rows) {
    const res = r.result
    const a = res && res.artifacts
    if (!res || !res.hash || !res.gates || !res.gates.B || !res.gates.B.ok || !a || !a.ir || !a.solution || !a.brute) {
      skipped.push(r.id)
      continue
    }
    // 단계마다 마지막으로 끝난 작업의 모델
    const modelOf = (stage) => {
      const jobs = (res.trail || []).filter((t) => t.kind === 'job' && t.artifact && t.artifact.stage === stage)
      return jobs.length ? jobs[jobs.length - 1].artifact.model : null
    }
    for (const stage of SEED_STAGES) seeds.push({ id: r.id, hash: res.hash, stage, data: a[stage], model: modelOf(stage) })
    ids.push(r.id)
  }
  return { seeds, ids, skipped }
}

// ---------- 예시 추출 ----------

/* 통과한 보조 세트 문제 하나를 예시 파일 내용으로. 쓸 수 없으면(계획·삽입 목록이 없거나 잘림) null */
export function exemplarOf(row, problem, runId) {
  const res = row.result
  if (!res || !res.artifacts || !res.artifacts.plan || !res.artifacts.solution) return null
  // 게이트 C 를 통과한 삽입 목록은 마지막으로 끝난 insertions 작업이다
  const jobs = (res.trail || []).filter((t) => t.kind === 'job' && t.status === 'done' && t.artifact && t.artifact.stage === 'insertions')
  const ins = jobs.length ? jobs[jobs.length - 1].artifact.data : null
  if (!ins || ins.truncated || !Array.isArray(ins.insertions)) return null
  return {
    problem: { id: problem.id, title: problem.title || null, category: problem.category, tier: problem.tier || null, statement: problem.statement },
    solutionExcerpt: res.artifacts.solution.code,
    plan: res.artifacts.plan,
    insertions: ins,
    source: 'aux-pass',
    runId,
  }
}

/* --extract-exemplars: 결과 폴더들에서 보조 세트 통과 사례를 eval/out/exemplars/<분류>/<id>.json 으로 쓴다. 나중 실행이 앞선 것을 덮는다 */
function extractExemplars(o) {
  const all = new Map(catalogProblems(o).map((p) => [p.id, p]))
  const dir = path.join(ROOT, 'eval', 'out', 'exemplars')
  const dirs = o.extractExemplars.map((d) => ({ d, at: readResults(d).meta.startedAt })).sort((a, b) => (a.at < b.at ? -1 : 1))
  let written = 0
  let unusable = 0
  for (const { d } of dirs) {
    const data = readResults(d)
    if (data.meta.dryRun || data.meta.modelSource === 'cli') continue
    for (const row of data.configs[0].rows) {
      const p = all.get(row.id)
      if (!p || setOf(p) !== 'aux' || !judgeRow({ ...row, category: p.category, expected: p.expected }).pass) continue
      const ex = exemplarOf(row, p, path.basename(d))
      if (!ex) {
        unusable++
        continue
      }
      mkdirSync(path.join(dir, p.category), { recursive: true })
      writeFileSync(path.join(dir, p.category, `${p.id}.json`), JSON.stringify(ex, null, 2) + '\n', 'utf8')
      written++
    }
  }
  console.log(`exemplars: ${written} written to ${dir}, ${unusable} passing row(s) without a usable plan or insertions`)
}

// ---------- 백준 가져오기 ----------

// 여러 프로세스가 동시에 가져와도 백준 요청 간격을 지키도록 잠금 파일과 마지막 요청 시각을 쓴다
export async function withBojSlot(fn) {
  const dir = path.join(ROOT, 'eval', 'out')
  mkdirSync(dir, { recursive: true })
  const lock = path.join(dir, '.boj-fetch.lock')
  const last = path.join(dir, '.boj-fetch.last')
  const { openSync, closeSync, statSync, unlinkSync } = await import('node:fs')
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'))
      break
    } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 60000) unlinkSync(lock) } catch { /* 다른 프로세스가 먼저 지웠다 */ }
      await sleep(250)
    }
  }
  try {
    const prev = existsSync(last) ? Number(readFileSync(last, 'utf8')) || 0 : 0
    const wait = prev + BOJ_INTERVAL_MS - Date.now()
    if (wait > 0) await sleep(wait)
    try {
      return await fn()
    } finally {
      writeFileSync(last, String(Date.now()), 'utf8')
    }
  } finally {
    try { unlinkSync(lock) } catch { /* 이미 없다 */ }
  }
}

/*
 * 이미 있는 문제 파일의 id -> 그 파일이 있는 폴더. 이 저장소의 eval/problems 와 dir(가져올 폴더)의 부모 폴더 각각에서
 * 최상위와 바로 아래 하위 폴더를 본다(세트 목록의 dir 폴더가 하위 폴더다). 가져오기가 다른 세트에 이미 있는 문제를 다시 넣지 않게 한다
 */
export function existingProblemIds(dirs) {
  const out = new Map()
  const scan = (d) => {
    if (!existsSync(d)) return
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.endsWith('.json')) {
        const id = ent.name.slice(0, -5)
        if (!out.has(id)) out.set(id, d)
      }
    }
  }
  for (const root of dirs) {
    if (!existsSync(root)) continue
    scan(root)
    for (const ent of readdirSync(root, { withFileTypes: true })) if (ent.isDirectory()) scan(path.join(root, ent.name))
  }
  return out
}

/* --import-boj: allgomath-ai 의 백준 파서로 문제를 받아 <--problems>/boj-<번호>.json 을 만든다. 있는 파일과 다른 세트 폴더에 이미 있는 번호는 건너뛴다 */
async function importBoj(o) {
  const fetcherJs = path.join(o.aiDir, 'dist', 'fetch', 'fetcher.js')
  if (!existsSync(fetcherJs)) throw new Error(`${fetcherJs} not found. Run npm run build in ${o.aiDir}`)
  const { pathToFileURL } = await import('node:url')
  const { ProblemFetcher } = await import(pathToFileURL(fetcherJs).href)
  const { SITE_PARSERS } = await import(pathToFileURL(path.join(o.aiDir, 'dist', 'fetch', 'sites.js')).href)
  const fetcher = new ProblemFetcher({
    cfg: {
      sites: [{ name: 'boj', hosts: ['acmicpc.net', 'www.acmicpc.net'], parser: 'boj', intervalMs: BOJ_INTERVAL_MS }],
      maxBytes: 2097152, timeoutMs: 10000, maxRedirects: 3, minIntervalMs: BOJ_INTERVAL_MS, userAgent: 'allgomath-ai-fetch/1',
    },
    parsers: SITE_PARSERS,
  })
  const category = [...o.category][0]
  const tier = [...o.tier][0]
  mkdirSync(o.problems, { recursive: true })
  const failed = []
  const duplicate = []
  const known = existingProblemIds([...new Set([path.join(ROOT, 'eval', 'problems'), path.dirname(o.problems)])])
  for (const n of o.importBoj) {
    const id = `boj-${n}`
    const file = path.join(o.problems, `${id}.json`)
    if (existsSync(file)) {
      console.log(`${id}: exists, skipped`)
      continue
    }
    const where = known.get(id)
    if (where && path.resolve(where) !== path.resolve(o.problems)) {
      duplicate.push(n)
      console.log(`${id}: already in ${where}, skipped`)
      continue
    }
    const url = `https://www.acmicpc.net/problem/${n}`
    const r = await withBojSlot(() => fetcher.fetch(url))
    if (!r.ok) {
      failed.push(n)
      console.log(`${id}: failed ${r.error} ${r.outcome} ${r.reason}`)
      continue
    }
    const p = {
      id, source: 'boj', url, title: r.title, category, tier, summary: '',
      statement: r.statement,
      samples: r.samples.map((s) => ({ input: s.in, output: s.out })),
      expected: { grade: 'FULL', views: [] },
      notes: '',
    }
    const errs = checkProblem(p, `${id}.json`)
    if (errs.length) {
      failed.push(n)
      console.log(`${id}: parsed but invalid: ${errs.join('; ')}`)
      continue
    }
    writeFileSync(file, JSON.stringify(p, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    console.log(`${id}: ${r.title} (${p.samples.length} samples) -> ${file}`)
  }
  if (duplicate.length) console.log(`duplicate: ${duplicate.join(',')}`)
  if (failed.length) {
    process.exitCode = 1
    console.log(`failed: ${failed.join(',')}`)
  }
}

// ---------- 실행 ----------

// 폴더의 git 커밋(짧은 해시, 작업 폴더에 바뀐 파일이 있으면 +dirty). git 이 없으면 null
function gitHead(dir) {
  try {
    const run = (args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return `${run(['rev-parse', '--short', 'HEAD'])}${run(['status', '--porcelain', '--untracked-files=no']) ? '+dirty' : ''}`
  } catch {
    return null
  }
}

// 서버가 잠시 뒤 다시 하라고 거절한 경우(동시 실행, 요청 빈도, 대기열, 상류 호출 한도)는 같은 문제를 다시 돌린다
const RETRY_CODES = new Set(['RUN_ACTIVE', 'RATE_LIMITED', 'QUEUE_FULL'])
const MAX_RETRIES = 4

/* 다시 시도할 거절이면 기다릴 초, 아니면 null. 마지막 API 거절과 실패한 작업의 오류를 본다 */
export function retryDelayOf(r) {
  if (!r || r.phase !== 'ended') return null
  const trail = r.trail || []
  for (let k = trail.length - 1; k >= 0; k--) {
    const t = trail[k]
    if (t.kind === 'apiError') return RETRY_CODES.has(t.code) ? t.retryAfterSec || 10 : null
    if (t.kind === 'job' && t.status === 'failed') {
      const e = t.error || {}
      return RETRY_CODES.has(e.code) || e.retryAfterSec ? e.retryAfterSec || 10 : null
    }
  }
  return null
}

/* 문제 하나를 페이지 하나에서 끝까지 돌리고 판정한 행을 돌려준다 */
/*
 * 문제를 더 꺼내지 않을지. 진행 중인 문제(inflight)가 이 설정의 문제당 평균 금액만큼 더 쓴다고 보고 누적이 maxUsd 에 닿으면 true.
 * spent 는 모든 설정의 누적, spentAtStart 는 이 설정을 시작할 때의 누적, finished 는 이 설정에서 끝난 문제 수
 */
export function capReached({ spent, spentAtStart = 0, finished, inflight, maxUsd }) {
  const avg = finished ? (spent - spentAtStart) / finished : 0
  return spent + inflight * avg >= maxUsd
}

// 실행 중 행의 재생 봉투(렌더링 판정에 쓴다. results.json 에는 넣지 않는다)
const ENV_OF = new WeakMap()

async function runOne(o, page, p, server) {
  const problem = { statement: p.statement, samples: p.samples }
  const row = { id: p.id, category: p.category ?? null, tier: p.tier ?? null, expected: { grade: p.expected.grade, views: p.expected.views }, result: null, audit: { status: 'skipped' }, error: null, retries: 0 }
  try {
    for (;;) {
      row.result = await page.evaluate(([pr, scene, mistake, replayGates]) => window.__agmEval.runProblem(pr, { scene, mistake, replayGates }), [problem, o.scene, o.mistake, o.replayGates])
      const wait = retryDelayOf(row.result)
      if (wait == null || row.retries >= MAX_RETRIES) break
      row.retries++
      await sleep(Math.min(120, wait) * 1000)
    }
    const r = row.result
    if (o.audit && r.phase === 'done' && (r.grade === 'NONE' || r.grade === 'PARTIAL') && r.versions.ir && r.versions.solution && r.versions.plan) {
      row.audit = await page.evaluate(([pr, rr]) => window.__agmEval.audit(pr, rr), [problem, r])
    }
  } catch (e) {
    row.error = e.message
  }
  const r = row.result
  row.gatesPassed = !!(r && r.phase === 'done' && r.gates.A && r.gates.A.ok && r.gates.B && r.gates.B.ok && (!r.gates.C || r.gates.C.ok))
  row.viewsMatch = viewsMatchOf(p.expected.views, r ? r.viewTypes : null)
  row.cost = r && r.hash ? costsFor(readAudit(server.logDir), r.hash, row.audit && row.audit.runId) : { pipeline: { usd: 0, calls: [] }, audit: { usd: 0, calls: [] } }
  row.judge = judgeRow(row)
  row.classify = classifyOf(row)
  // 하네스가 준 재생 봉투는 results.json 에 넣지 않고 설정 폴더의 envelopes/ 에 따로 둔다(--rescore 가 다시 읽는다)
  const env = r && r.replayEnvelope ? r.replayEnvelope : null
  if (r) delete r.replayEnvelope
  if (env) ENV_OF.set(row, env)
  row.quality = rowQuality(row, p, env)
  if (env) {
    const dir = path.join(path.dirname(server.logDir), 'envelopes')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, `${p.id}.json`), JSON.stringify(env), 'utf8')
  }
  return row
}

// ---------- 실행 규모와 세트 ----------

/*
 * 세트 목록 파일 eval/sets/<이름>.txt. 줄마다 문제 id 하나, # 뒤는 주석, 빈 줄은 건너뛴다.
 * "dir: <폴더>" 줄이 있으면 그 세트의 문제 파일은 --problems 아래 그 하위 폴더에 있다(기본 실행과 주 세트 집계에 섞이지 않는다).
 * 반환: { name, ids, dir }
 */
export function parseSetFile(text, name) {
  const ids = []
  let dir = null
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const m = /^dir:\s*(.+)$/.exec(line)
    if (m) { dir = m[1].trim(); continue }
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(line)) throw new Error(`set ${name}: "${line}" is not a problem id`)
    if (!ids.includes(line)) ids.push(line)
  }
  return { name, ids, dir }
}

function readSet(name) {
  const file = path.join(ROOT, 'eval', 'sets', `${name}.txt`)
  if (!existsSync(file)) throw new Error(`set file not found: ${file}`)
  return parseSetFile(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), name)
}

/*
 * dry-run 문제(dryRun 블록이 있는 문제) 폴더. --problems 가 없을 때 스모크 규모가 쓴다.
 * 이 저장소 옆(또는 워크트리면 두 단계 위)의 eval-set/problems 중 처음 있는 것
 */
function dryProblemsDir() {
  for (const d of [path.resolve(ROOT, '..', 'eval-set', 'problems'), path.resolve(ROOT, '..', '..', 'eval-set', 'problems')]) if (existsSync(d)) return d
  return null
}

/* 실행 규모와 세트 목록으로 문제를 고른다. 반환: 고른 문제 목록. 세트의 dir 폴더 문제를 더 읽는다 */
function selectProblems(o) {
  let problems = loadProblems(o.problems)
  const sets = [...o.sets]
  if (o.scale === 'sample') for (const n of SAMPLE_SETS) if (!sets.includes(n)) sets.push(n)
  if (sets.length) {
    const want = new Set()
    for (const name of sets) {
      const set = readSet(name)
      if (set.dir) {
        const extra = loadProblems(path.resolve(o.problems, set.dir))
        const have = new Set(problems.map((p) => p.id))
        problems = problems.concat(extra.filter((p) => !have.has(p.id)))
      }
      for (const id of set.ids) want.add(id)
    }
    const have = new Set(problems.map((p) => p.id))
    const missing = [...want].filter((id) => !have.has(id))
    if (missing.length) throw new Error(`set ids not found in ${o.problems}: ${missing.join(', ')}`)
    o.only = o.only ? new Set([...o.only].filter((id) => want.has(id))) : want
  }
  if (o.only) problems = problems.filter((p) => o.only.has(p.id))
  if (o.category) problems = problems.filter((p) => o.category.has(p.category))
  if (o.tier) problems = problems.filter((p) => o.tier.has(p.tier))
  // 뺀 문제는 --only 로 직접 고른 경우에만 돌린다
  if (!o.only) problems = problems.filter((p) => p.category !== RETIRED)
  // 전체 규모: 주 세트와 고난도 세트(백준 문제 전부)
  if (o.scale === 'full' && !o.only) problems = problems.filter((p) => p.source === 'boj')
  // 고난도 세트(tier hard)는 --tier hard, --only, 세트 목록, 전체 규모로 고른 경우에만 돌린다
  else if (!o.only && !o.tier) problems = problems.filter((p) => p.tier !== 'hard')
  return problems
}

/* 결과 폴더의 metrics.json(실행 규모, 지표). 같은 규모의 직전 실행을 찾는 데 쓴다 */
function writeMetricsFile(outDir, meta, cfg) {
  writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify({
    runId: path.basename(outDir), at: meta.startedAt, scale: meta.scale || null, dryRun: !!meta.dryRun, modelSource: meta.modelSource || (meta.dryRun ? 'fake' : 'api'), sets: meta.sets || [],
    problems: cfg ? cfg.rows.length : 0, metrics: cfg && cfg.pass ? cfg.pass.metrics : null, ids: cfg ? cfg.rows.map((r) => r.id) : [],
  }, null, 2), 'utf8')
}

/* eval/out 바로 아래 결과 폴더 중 metrics.json 의 규모와 dry-run 여부가 같은 가장 최근 실행(exclude 폴더 제외). 없으면 null */
export function latestOfScale(outRoot, scale, dryRun, exclude) {
  if (!existsSync(outRoot)) return null
  let best = null
  for (const name of readdirSync(outRoot)) {
    const dir = path.join(outRoot, name)
    if (exclude && path.resolve(dir) === path.resolve(exclude)) continue
    const f = path.join(dir, 'metrics.json')
    if (!existsSync(f)) continue
    let m
    try { m = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) } catch { continue }
    // 구독 CLI 실행은 운영 호출과 조건이 달라 같은 규모의 직전 실행으로 쓰지 않는다
    if (m.scale !== scale || !!m.dryRun !== !!dryRun || !m.metrics || m.modelSource === 'cli') continue
    if (!best || m.at > best.m.at) best = { dir, m }
  }
  return best
}

/* 같은 규모 직전 실행과의 비교 절. 반환: { text, drops } */
export function scaleCompare(o, outDir, meta, cfg) {
  // 구독 CLI 실행은 출력 상한·캐시가 운영 호출과 달라 API 실행과 자동으로 비교하지 않는다(--baseline 으로 고른 실행과는 비교한다)
  if (meta.modelSource === 'cli' && !o.baseline) {
    return { text: [`## 같은 규모 직전 실행과 비교 (${meta.scale})`, '', '- 구독 CLI 실행이라 API 실행과 비교하지 않았다. 비교하려면 --baseline 으로 실행 폴더를 준다.', ''].join('\n'), drops: [] }
  }
  const base = o.baseline ? { dir: o.baseline, m: existsSync(path.join(o.baseline, 'metrics.json')) ? JSON.parse(readFileSync(path.join(o.baseline, 'metrics.json'), 'utf8')) : null } : latestOfScale(path.join(ROOT, 'eval', 'out'), meta.scale, meta.dryRun, outDir)
  const lines = [`## 같은 규모 직전 실행과 비교 (${meta.scale})`, '']
  if (!base) {
    lines.push('- 같은 규모로 돈 직전 실행이 없어 비교하지 않았다.', '')
    return { text: lines.join('\n'), drops: [] }
  }
  const cur = cfg.pass.metrics
  const bm = base.m && base.m.metrics
  // 기준 폴더에 metrics.json 이 없으면(--baseline 으로 준 옛 결과) results.json 으로 지표를 다시 센다
  let baseMetrics = bm
  if (!baseMetrics) {
    const rows = (readResults(base.dir).configs[0] || {}).rows || []
    baseMetrics = metricsSummary(rows)
  }
  const drops = metricDrops(baseMetrics, cur, o.tolerance)
  lines.push(`- 기준: ${base.dir}`)
  lines.push(`- 허용 폭: ${(o.tolerance * 100).toFixed(1)}%p. 이보다 더 내려간 지표: ${drops.map((d) => `${METRIC_LABEL[d.key]} ${pct(d.before * 10000, 10000)} -> ${pct(d.now * 10000, 10000)}`).join(', ') || '없음'}`)
  const baseRows = (readResults(base.dir).configs[0] || {}).rows || []
  const cmp = compareRuns(baseRows, cfg.rows)
  lines.push(`- 통과에서 실패로 바뀐 문제: ${cmp.filter((c) => c.regressed).map((c) => c.id).join(', ') || '없음'}`)
  lines.push(`- 실패에서 통과로 바뀐 문제: ${cmp.filter((c) => c.before === false && c.now === true).map((c) => c.id).join(', ') || '없음'}`, '')
  lines.push('| 지표 | 기준 | 이번 |', '|---|---|---|')
  const r = (x) => (x == null || x.rate == null ? '-' : pct(x.rate * 10000, 10000))
  for (const k of METRIC_KEYS) lines.push(`| ${METRIC_LABEL[k]} | ${r(baseMetrics[k])} | ${r(cur[k])} |`)
  lines.push('')
  return { text: lines.join('\n'), drops }
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help) {
    console.log(readFileSync(path.join(ROOT, 'eval', 'README.md'), 'utf8'))
    return
  }
  if (o.importBoj) return importBoj(o)
  if (o.rebuildCatalog) return rebuildCatalog(o)
  if (o.extractExemplars) return extractExemplars(o)
  if (o.rescore) return rescore(o)
  // 스모크 규모: dry-run(API 호출 없음), 카탈로그는 고치지 않는다. --problems 가 없으면 dry-run 문제 폴더(eval-set/problems)
  if (o.scale === 'smoke') {
    if (o.cli) throw new Error('--model-source cli cannot be used with --scale smoke (smoke runs on the fake gateway)')
    o.dryRun = true
    o.catalog = null
    if (!o.problemsGiven) {
      const d = dryProblemsDir()
      if (!d) throw new Error('--scale smoke needs --problems <folder with dryRun problems> (eval-set/problems not found)')
      o.problems = d
    }
  }
  let problems = selectProblems(o)
  if (o.dryRun) {
    const without = problems.filter((p) => !p.dryRun).map((p) => p.id)
    if (without.length) console.log(`dry-run: skipping ${without.length} problem(s) without a dryRun block: ${without.join(', ')}`)
    problems = problems.filter((p) => p.dryRun)
  }
  // 고정 재생: 이전 실행에서 게이트 B 를 통과한 문제만, 그 IR·풀이·완전탐색을 서버 저장소에 미리 넣고 돌린다
  let replay = null
  if (o.replay) {
    replay = replaySeeds(readResults(o.replay).configs[0].rows)
    const keep = new Set(replay.ids)
    problems = problems.filter((p) => keep.has(p.id))
    console.log(`replay: ${replay.ids.length} problem(s) seeded from ${o.replay}, ${replay.skipped.length} skipped (no verified solution)`)
  }
  if (o.limit) problems = problems.slice(0, o.limit)
  if (!problems.length) throw new Error('no problems to run')

  // 실제 실행은 금액 원장의 누계로 총액 상한을 지킨다. --max-usd 가 없으면 남은 금액 전부
  const ledger = ledgerPath()
  // 원장은 실제 API 실행만 적는다. 구독 CLI 실행의 금액은 정가로 환산한 값이라 청구액이 아니다
  const noLedger = o.dryRun || o.cli
  const before = noLedger ? null : readLedger(ledger)
  if (noLedger) {
    if (o.maxUsd == null) o.maxUsd = o.cli ? 1000 : 3
  } else {
    const left = o.totalCap - before
    if (left <= 0) throw new Error(`spend ledger total $${before.toFixed(4)} has reached the cap $${o.totalCap} (${ledger})`)
    if (o.maxUsd == null) o.maxUsd = left
    if (o.maxUsd > left + 1e-9) throw new Error(`--max-usd ${o.maxUsd} is more than the $${left.toFixed(4)} left under the cap $${o.totalCap} (${ledger})`)
    console.log(`spend ledger: $${before.toFixed(4)} spent, $${left.toFixed(4)} left, this run up to $${o.maxUsd.toFixed(4)}`)
  }
  const command = `node scripts/ai-eval.mjs ${process.argv.slice(2).join(' ')}`.trim()
  const heads = { fe: gitHead(o.feRoot), ai: gitHead(o.aiDir) }
  const byId = new Map(problems.map((p) => [p.id, p]))

  const startedAt = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outDir = o.out || path.join(ROOT, 'eval', 'out', `${startedAt}${o.dryRun ? '-dry' : o.cli ? '-cli' : ''}`)
  mkdirSync(outDir, { recursive: true })
  if (replay) {
    const keep = new Set(problems.map((p) => p.id))
    o.seedFile = path.join(outDir, 'replay-seed.json')
    writeFileSync(o.seedFile, JSON.stringify(replay.seeds.filter((s) => keep.has(s.id)).map(({ hash, stage, data, model }) => ({ hash, stage, data, model }))), 'utf8')
  }
  const configs = [{ label: o.routing ? `routing:${path.basename(o.routing)}` : 'baseline', routing: o.routing }]
  for (const c of o.compare) configs.push({ label: `routing:${path.basename(c)}`, routing: c })

  const secret = randomBytes(24).toString('hex')
  const { chromium } = await import('playwright')
  let vite = null
  let browser = null
  let server = null
  let spent = 0
  let stoppedByCap = false
  const results = []
  let ledgerAfter = null
  const cleanup = async () => {
    if (server) await server.stop().catch(() => {})
    if (browser) await browser.close().catch(() => {})
    if (vite) await vite.close().catch(() => {})
  }
  process.once('SIGINT', () => void cleanup().then(() => process.exit(130)))

  try {
    vite = await startVite(o, secret)
    browser = await chromium.launch({ headless: true, ...(o.chromium ? { executablePath: o.chromium } : {}) })
    // 페이지마다 하네스(파이프라인과 sandbox)가 따로 돈다
    const pages = []
    for (let k = 0; k < Math.min(o.concurrency, problems.length); k++) {
      const page = await browser.newPage()
      page.on('pageerror', (e) => console.error(`[page ${k}] ${e.message}`))
      // --custom on: 하네스 페이지의 ?custom=on 으로 모델이 쓴 구성 요소를 받는다(개발 서버에서만 주소 값을 읽는다)
      // 새 vite 프로세스의 첫 모듈 변환이 30초를 넘을 수 있어 첫 로드는 3분까지 기다린다
      await page.goto(`http://localhost:${o.port}/eval/harness.html${o.custom === 'on' ? '?custom=on' : ''}`, { timeout: 180000 })
      await page.waitForFunction(() => window.__agmEval && window.__agmEval.ready, null, { timeout: 60000 })
      pages.push(page)
    }

    for (const cfg of configs) {
      if (stoppedByCap) break
      const remaining = o.maxUsd - spent
      server = await startEvalServer(o, { label: cfg.label.replace(/[^\w.-]+/g, '_'), routingOverlay: cfg.routing, budgetUsd: remaining, secret, outDir })
      console.log(`[${cfg.label}] eval server up (budget ${usd(remaining)}), ${problems.length} problem(s), concurrency ${pages.length}`)
      const slots = new Array(problems.length).fill(null)
      let next = 0
      let inflight = 0
      let finished = 0
      // 이 설정을 시작할 때의 누적 금액. 평균은 이 설정에서 쓴 금액으로 낸다(--compare 의 둘째 설정부터 앞 설정 금액이 섞이지 않게)
      const spentAtStart = spent
      const worker = async (page) => {
        for (;;) {
          if (next >= problems.length || stoppedByCap) return
          // 진행 중인 문제가 평균 금액만큼 더 쓴다고 보고 상한을 넘으면 더 꺼내지 않는다
          if (capReached({ spent, spentAtStart, finished, inflight, maxUsd: o.maxUsd })) {
            if (!stoppedByCap) console.log(`[${cfg.label}] stopped: spent ${usd(spent)} with ${inflight} running reached --max-usd ${o.maxUsd}`)
            stoppedByCap = true
            cfg.stoppedByCap = true
            return
          }
          const i = next++
          inflight++
          let row
          try {
            row = await runOne(o, page, problems[i], server)
          } finally {
            inflight--
          }
          spent += row.cost.pipeline.usd + row.cost.audit.usd
          finished++
          slots[i] = row
          // 고정 재생인데 서버 캐시에 맞지 않았으면 전체 파이프라인을 돈 것이므로 더 꺼내지 않는다
          if (o.replay && row.result && row.result.cache === 'miss' && !stoppedByCap) {
            console.log(`[${cfg.label}] replay: ${problems[i].id} missed the seeded cache, stopping`)
            stoppedByCap = true
            cfg.replayMiss = true
          }
          const p = problems[i]
          console.log(`[${cfg.label}] ${p.id}: ${verdictText(row)} (expected ${p.expected.grade}) pass=${row.judge.pass ? 'yes' : `no(${row.judge.reason})`} quality=${qualityText(row.quality)}${row.retries ? ` retries=${row.retries}` : ''} audit=${auditText(row.audit)} cost=${usd(row.cost.pipeline.usd + row.cost.audit.usd)} total=${usd(spent)}`)
        }
      }
      await Promise.all(pages.map(worker))
      // 결과 행은 문제 순서대로 둔다
      const rows = slots.filter(Boolean)
      cfg.rows = rows
      cfg.summary = summarize(rows)
      cfg.pass = passSummary(rows)
      writeFileSync(path.join(outDir, `${cfg.label.replace(/[^\w.-]+/g, '_')}.metrics.prom`), await server.metrics(), 'utf8')
      await server.stop()
      server = null
      results.push(cfg)
    }
    // 렌더링 판정: 하네스가 준 재생 봉투를 같은 브라우저의 재실행 페이지에서 kit 렌더러로 그린다(API 호출 없음)
    const rp = o.render ? await openReplayPage(o, browser) : null
    const vision = readVision(o.vision)
    for (const cfg of results) {
      await renderRows(rp, cfg.rows, (row) => ENV_OF.get(row) || null)
      applyVision(cfg.rows, vision)
      cfg.pass = passSummary(cfg.rows)
    }
    if (rp) await rp.close().catch(() => {})
  } finally {
    await cleanup()
    // 실행이 중간에 죽어도 감사 로그에 남은 금액을 원장에 적는다
    if (!noLedger) {
      const n = results.reduce((s, c) => s + c.rows.length, 0)
      ledgerAfter = appendLedger(ledger, { at: startedAt, command, problems: n, usdSpent: spentIn(outDir) })
      console.log(`spend ledger: total $${ledgerAfter.toFixed(4)} (${ledger})`)
    }
  }

  const allRows = results.flatMap((c) => c.rows)
  const spend = spendSummary(allRows, { ledgerTotalUsd: ledgerAfter, totalCap: o.totalCap })
  const load = loadSummary(allRows, auditRowsIn(outDir))
  const meta = {
    startedAt, dryRun: o.dryRun, modelSource: o.dryRun ? 'fake' : o.cli ? 'cli' : 'api', problemsDir: o.problems, problemCount: problems.length, maxUsd: o.maxUsd, spentUsd: spent, stoppedByCap, audit: o.audit,
    feRoot: o.feRoot, aiDir: o.aiDir, command, spend, load, code: o.code || null, feHead: heads.fe, aiHead: heads.ai,
    concurrency: o.concurrency, scene: o.scene, mistake: o.mistake, custom: o.custom, replayGates: o.replayGates, scale: o.scale, sets: o.sets, baseline: results.length ? baselineOf(o, byId, results[0].rows) : null,
  }
  writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ meta, configs: results }, null, 2), 'utf8')
  writeMetricsFile(outDir, meta, results[0])
  // 규모 옵션으로 돌렸으면 같은 규모 직전 실행과 비교한다. 지표가 허용 폭보다 더 내려가면 종료 코드 2
  const cmpScale = o.scale && results.length ? scaleCompare(o, outDir, meta, results[0]) : null
  // 스모크 규모: 지정한 저장 결과를 지금 기준으로 다시 판정해 지표를 같은 보고서에 붙인다
  const smoke = o.scale === 'smoke' && o.smokeResults.length ? await smokeRescore(o) : null
  writeFileSync(path.join(outDir, 'report.md'), `${renderReport(meta, results)}\n${cmpScale ? `${cmpScale.text}\n` : ''}${smoke ? `${smoke}\n` : ''}${renderSpend(spend)}\n${renderLoad(load, o.concurrency)}`, 'utf8')
  if (!noLedger && results.length) updateCatalog(o, { rows: results[0].rows, meta, outDir, usdSpent: spend.usd })
  for (const c of results) {
    const s = c.summary
    console.log(`[${c.label}] pass ${c.pass.pass}/${c.pass.total}, replay quality ${c.pass.quality.pass}/${c.pass.total}${c.pass.negative.n ? `, negative ${c.pass.negative.pass}/${c.pass.negative.n}` : ''}, gates ${pct(s.gatesPassed, s.problems)}, avg ${s.avgPipelineUsd == null ? '-' : usd(s.avgPipelineUsd)}/problem`)
  }
  console.log(`spend: ${usd(spend.usd)} for ${spend.problems}, avg ${usd(spend.avg)}, max ${usd(spend.max)}, 100-problem run about ${usd(spend.fullRunEstimate)}${spend.remaining != null ? `, left ${usd(spend.remaining)}` : ''}`)
  for (const c of results) {
    const m = c.pass.metrics
    console.log(`[${c.label}] metrics: generation ${m.generation.pass}/${m.n}, render ${m.render.pass}/${m.n} (unknown ${m.render.unknown}), quality ${m.quality.pass}/${m.n}, answer ${m.answer.pass}/${m.n} (unknown ${m.answer.unknown}), ${m.usdPerProblem == null ? '-' : usd(m.usdPerProblem)}/problem, ${m.secPerProblem ?? '-'}s/problem`)
  }
  if (cmpScale && cmpScale.drops.length) {
    console.log(`metrics dropped below the previous ${o.scale} run: ${cmpScale.drops.map((d) => d.key).join(', ')}`)
    process.exitCode = 2
  }
  console.log(`report: ${path.join(outDir, 'report.md')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
