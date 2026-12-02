// AI Problem Lab 평가 도구(docs/10 6.5절). 평가 세트(eval/problems/*.json) 전체를 로컬 평가 서버
// (allgomath-ai 의 dist/eval/main.js)와 헤드리스 chromium 의 실제 게이트·sandbox 로 돌리고 결과를 eval/out/ 에 쓴다.
// 사용법과 옵션은 eval/README.md.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
const TIERS = ['easy', 'medium']
// 실제 API 총액 상한(금액 원장 eval/out/spend-YYYY-MM.md 의 누계 기준). --total-cap 으로 바꾼다
const TOTAL_CAP_USD = 50
// 통과 목표: 전체(negative 제외) 95%, 분류마다 75%(4문제 중 3)
const TARGET_ALL = 0.95
const TARGET_CATEGORY = 0.75

// ---------- 인자 ----------

function parseArgs(argv) {
  const o = {
    problems: path.join(ROOT, 'eval', 'problems'),
    aiDir: process.env.ALLGOMATH_AI_DIR || path.resolve(ROOT, '..', 'allgomath-ai'),
    dryRun: false,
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
    feRoot: ROOT,
    envFile: null,
    totalCap: TOTAL_CAP_USD,
  }
  const list = (s) => new Set(s.split(',').map((x) => x.trim()).filter(Boolean))
  const need = (i) => {
    if (argv[i + 1] == null) throw new Error(`${argv[i]} needs a value`)
    return argv[i + 1]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run') o.dryRun = true
    else if (a === '--no-audit') o.audit = false
    else if (a === '--problems') o.problems = path.resolve(need(i++))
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
    else if (a === '--fe-root') o.feRoot = path.resolve(need(i++))
    else if (a === '--env-file') o.envFile = path.resolve(need(i++))
    else if (a === '--total-cap') o.totalCap = Number(need(i++))
    else if (a === '--help' || a === '-h') o.help = true
    else throw new Error(`unknown option ${a}`)
  }
  if (o.limit != null && !(Number.isInteger(o.limit) && o.limit > 0)) throw new Error('--limit must be a positive integer')
  if (o.maxUsd != null && !(o.maxUsd > 0)) throw new Error('--max-usd must be positive')
  if (!(o.totalCap > 0)) throw new Error('--total-cap must be positive')
  for (const c of o.category || []) if (c !== NEGATIVE && !CATEGORIES.includes(c)) throw new Error(`unknown category ${c}`)
  for (const t of o.tier || []) if (!TIERS.includes(t)) throw new Error(`--tier must be ${TIERS.join(' or ')}`)
  if (!o.envFile) o.envFile = path.join(o.aiDir, '.env')
  return o
}

// ---------- 평가 세트 ----------

/* 문제 파일 형식은 eval/README.md. 형식 오류는 파일 이름과 함께 모아 던진다 */
export function checkProblem(p, file) {
  const errs = []
  if (!p || typeof p !== 'object') return [`${file}: not an object`]
  if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(p.id)) errs.push(`${file}: id must match ^[a-z0-9][a-z0-9-]{0,40}$`)
  if (p.source !== 'operator' && p.source !== 'licensed') errs.push(`${file}: source must be "operator" or "licensed"`)
  if (typeof p.statement !== 'string' || !p.statement.trim()) errs.push(`${file}: statement is empty`)
  if (!Array.isArray(p.samples) || p.samples.length < 1 || p.samples.length > 5) errs.push(`${file}: samples must have 1-5 items`)
  else p.samples.forEach((s, i) => {
    if (!s || typeof s.input !== 'string' || typeof s.output !== 'string') errs.push(`${file}: samples[${i}] needs input and output strings`)
  })
  const e = p.expected || {}
  if (!GRADES.includes(e.grade)) errs.push(`${file}: expected.grade must be one of ${GRADES.join(', ')}`)
  if (!Array.isArray(e.views) || e.views.some((v) => !VIEW_TYPES.includes(v))) errs.push(`${file}: expected.views must list view types (${VIEW_TYPES.join(', ')})`)
  if (p.category != null && p.category !== NEGATIVE && !CATEGORIES.includes(p.category)) errs.push(`${file}: category must be one of the category ids or "${NEGATIVE}"`)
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
  if (!o.dryRun) {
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
    LOG_LEVEL: 'warn',
  }
  if (o.dryRun) env.ANTHROPIC_API_KEY = ''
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

/* 감사 로그의 단계 항목을 실행 id 기준으로 나눈다. 반환: { pipeline, audit } 각각 { usd, calls: [...] } */
function costsFor(rows, hash, auditRunId) {
  const pick = (pred) => {
    const calls = rows
      .filter((x) => x.event === 'stage' && x.hash === hash && pred(x))
      .map((x) => ({ task: x.task, model: x.model, inputTokens: x.inputTokens || 0, outputTokens: x.outputTokens || 0, usd: x.costUsd || 0, outcome: x.outcome }))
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
  for (const r of rows) {
    for (const c of [...r.cost.pipeline.calls, ...r.cost.audit.calls]) {
      byTask.set(c.task, (byTask.get(c.task) || 0) + c.usd)
      if (c.outcome === 'TRUNCATED') truncated.set(c.task, (truncated.get(c.task) || 0) + 1)
    }
  }
  const remaining = ledgerTotalUsd == null ? null : totalCap - ledgerTotalUsd
  const full = avg * 100
  return {
    problems: per.length, usd: sum, avg, max: per.length ? Math.max(...per) : 0,
    byTask: [...byTask.entries()].sort((a, b) => b[1] - a[1]),
    truncated: [...truncated.entries()],
    fullRunEstimate: full, ledgerTotal: ledgerTotalUsd, remaining,
    fullRunsLeft: remaining != null && full > 0 ? Math.floor(remaining / full) : null,
  }
}

function renderSpend(s) {
  const lines = ['## 금액', '']
  lines.push(`- 이번 실행: ${usd(s.usd)} / ${s.problems}문제, 문제당 평균 ${usd(s.avg)}, 최대 ${usd(s.max)}`)
  lines.push(`- 100문제 전체 실행 1회 예상: ${usd(s.fullRunEstimate)}`)
  if (s.ledgerTotal != null) lines.push(`- 누계 ${usd(s.ledgerTotal)}, 상한까지 남은 금액 ${usd(s.remaining)}, 남은 금액으로 가능한 전체 실행 ${s.fullRunsLeft ?? '-'}회`)
  lines.push(`- 출력 상한에 걸려 잘린 호출(TRUNCATED): ${s.truncated.map(([k, n]) => `${k} ${n}`).join(', ') || '없음'}`)
  lines.push('', '| 작업 | 금액 |', '|---|---|')
  for (const [k, v] of s.byTask) lines.push(`| ${k} | ${usd(v)} |`)
  lines.push('')
  return lines.join('\n')
}

/* 결과 폴더 아래 모든 감사 로그의 단계 금액 합(실행이 중간에 죽어도 쓴 금액을 센다) */
function spentIn(outDir) {
  let sum = 0
  if (!existsSync(outDir)) return 0
  for (const d of readdirSync(outDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    for (const x of readAudit(path.join(outDir, d.name, 'logs'))) if (x.event === 'stage') sum += x.costUsd || 0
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
  for (const t of exp.views) {
    const best = new Map()
    for (const s of stats) for (const v of s.views) if (v.type === t) best.set(v.id, Math.max(best.get(v.id) || 0, v.changes))
    if (!best.size) return { pass: false, reason: `views.missing.${t}` }
    if (![...best.values()].some((n) => n >= 2)) return { pass: false, reason: `views.static.${t}` }
  }
  return { pass: true, reason: null }
}

/* 통과 집계: 분류별, 전체(negative 제외), negative, 실패 사유와 위반 코드 분포, 무작위 대조 수 */
export function passSummary(rows) {
  const judged = rows.map((row) => ({ row, j: row.judge || judgeRow(row) }))
  const main = judged.filter((x) => !isNegative(x.row))
  const neg = judged.filter((x) => isNegative(x.row))
  const cats = new Map()
  for (const x of main) {
    const k = x.row.category || '(none)'
    const e = cats.get(k) || { category: k, n: 0, pass: 0 }
    e.n++
    if (x.j.pass) e.pass++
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
  lines.push('| 문제 | 기대 | 판정 | 등급 일치 | 기대 뷰 | 판정 뷰 | A | B | C | 수정(분석/풀이/계측) | 감사 | 파이프라인 비용 | 감사 비용 | 시간(s) |')
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of cfg.rows) {
    const res = r.result
    const g = res ? res.gates : {}
    lines.push(
      `| ${r.id} | ${r.expected.grade} | ${verdictText(r)} | ${res && res.phase === 'done' ? (res.grade === r.expected.grade ? 'O' : 'X') : '-'} | ${r.expected.views.join(', ') || '-'} | ${res ? res.viewTypes.join(', ') || '-' : '-'} | ${gateText(g.A)} | ${gateText(g.B)} | ${gateText(g.C)} | ${res ? `${res.repairs.analyze}/${res.repairs.solve}/${res.repairs.instrument}` : '-'} | ${auditText(r.audit)} | ${usd(r.cost.pipeline.usd)} | ${usd(r.cost.audit.usd)} | ${res ? (res.ms / 1000).toFixed(1) : '-'} |`,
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

function renderPass(cfg) {
  const p = cfg.pass
  const lines = [`### 통과 기준 (${cfg.label})`, '']
  lines.push(`- 전체(negative 제외): ${p.pass}/${p.total} ${pct(p.pass, p.total)} / 목표 ${Math.round(TARGET_ALL * 100)}% ${p.targetMet ? '충족' : '미달'}`)
  lines.push(`- 분류별 목표(${Math.round(TARGET_CATEGORY * 100)}%) 미달: ${p.categories.filter((c) => !c.targetMet).map((c) => `${c.category} ${c.pass}/${c.n}`).join(', ') || '없음'}`)
  if (p.negative.n) lines.push(`- negative: ${p.negative.pass}/${p.negative.n} (기대 등급과 같음)`)
  lines.push(`- 무작위 대조를 실제로 한 문제: ${p.randomCompared}/${cfg.rows.length}`)
  if (p.escalated) lines.push(`- 계측을 상위 모델로 다시 받은 문제: ${p.escalated}`)
  if (p.legacyServer) lines.push(`- 서버가 새 요청 형식을 거절해 옛 순서로 진행한 문제: ${p.legacyServer} (이 문제들은 새 서버를 잰 결과가 아니다)`)
  if (p.undetermined) lines.push(`- 뷰 검사 판정 불가(기록의 뷰 통계가 없는 옛 결과): ${p.undetermined}`)
  lines.push('')
  lines.push('| 분류 | 통과 | 문제 수 | 목표 |', '|---|---|---|---|')
  for (const c of p.categories) lines.push(`| ${c.category} | ${c.pass} | ${c.n} | ${c.targetMet ? 'O' : 'X'} |`)
  lines.push('')
  lines.push('| 문제 | 분류 | 난이도 | 통과 | 실패 사유 | 위반 코드 | 무작위 대조 | 금액 | 시간(s) |', '|---|---|---|---|---|---|---|---|---|')
  for (const r of cfg.rows) {
    const j = r.judge || judgeRow(r)
    const codes = violationCodes(r.result).final
    lines.push(`| ${r.id} | ${r.category || '-'} | ${r.tier || '-'} | ${j.pass ? 'O' : 'X'} | ${j.reason || '-'} | ${codes.join(', ') || '-'} | ${randomCompared(r.result) ? 'O' : '-'} | ${usd(r.cost.pipeline.usd + r.cost.audit.usd)} | ${r.result ? (r.result.ms / 1000).toFixed(1) : '-'} |`)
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

function renderReport(meta, configs) {
  const head = [
    `# AI Problem Lab 평가 결과 ${meta.startedAt}`,
    '',
    `- 모드: ${meta.dryRun ? 'dry-run(가짜 게이트웨이, API 호출 없음. 비용은 프롬프트 바이트 수로 어림한 값)' : '실제 Claude API'}`,
    `- 평가 세트: ${meta.problemCount}문제 (${meta.problemsDir})`,
    `- 비용 상한: $${meta.maxUsd} / 누적 ${usd(meta.spentUsd)}${meta.stoppedByCap ? ' / 상한에 도달해 멈춤' : ''}`,
    `- 감사: ${meta.audit ? '켬' : '끔'}`,
    `- FE 코드: ${meta.feRoot || ROOT} / AI 서버: ${meta.aiDir || '-'}`,
    meta.command ? `- 명령: \`${meta.command}\`` : '',
    '',
  ].join('\n')
  const tail = meta.baseline ? renderBaseline(meta.baseline.label, meta.baseline.compare) : ''
  return [head, ...configs.map(renderConfig), configs.length > 1 ? renderCompare(configs) : '', tail].join('\n')
}

/* 결과 행에 분류·난이도를 채우고 통과 판정을 다시 계산한다(이전 결과 파일에도 쓴다) */
function annotate(rows, byId) {
  for (const r of rows) {
    const p = byId.get(r.id)
    if (p) {
      if (r.category == null) r.category = p.category ?? null
      if (r.tier == null) r.tier = p.tier ?? null
    }
    r.judge = judgeRow(r)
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

/* --rescore: 이전 결과 폴더를 지금의 통과 기준으로 다시 판정해 rescore.md 를 쓴다(API 호출 없음) */
function rescore(o) {
  const data = readResults(o.rescore)
  const byId = problemIndex(o.problems)
  for (const c of data.configs) {
    annotate(c.rows, byId)
    c.pass = passSummary(c.rows)
  }
  const meta = { ...data.meta, baseline: baselineOf(o, byId, data.configs[0].rows) }
  const report = `> 지금의 통과 기준으로 다시 판정한 결과(${new Date().toISOString()}).\n\n${renderReport(meta, data.configs)}`
  writeFileSync(path.join(o.rescore, 'rescore.md'), report, 'utf8')
  writeFileSync(path.join(o.rescore, 'rescored.json'), JSON.stringify({ meta, configs: data.configs }, null, 2), 'utf8')
  for (const c of data.configs) console.log(`[${c.label}] pass ${c.pass.pass}/${c.pass.total}, negative ${c.pass.negative.pass}/${c.pass.negative.n}`)
  console.log(`report: ${path.join(o.rescore, 'rescore.md')}`)
}

// ---------- 실행 ----------

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help) {
    console.log(readFileSync(path.join(ROOT, 'eval', 'README.md'), 'utf8'))
    return
  }
  if (o.rescore) return rescore(o)
  let problems = loadProblems(o.problems)
  if (o.only) problems = problems.filter((p) => o.only.has(p.id))
  if (o.category) problems = problems.filter((p) => o.category.has(p.category))
  if (o.tier) problems = problems.filter((p) => o.tier.has(p.tier))
  if (o.dryRun) {
    const without = problems.filter((p) => !p.dryRun).map((p) => p.id)
    if (without.length) console.log(`dry-run: skipping ${without.length} problem(s) without a dryRun block: ${without.join(', ')}`)
    problems = problems.filter((p) => p.dryRun)
  }
  if (o.limit) problems = problems.slice(0, o.limit)
  if (!problems.length) throw new Error('no problems to run')

  // 실제 실행은 금액 원장의 누계로 총액 상한을 지킨다. --max-usd 가 없으면 남은 금액 전부
  const ledger = ledgerPath()
  const before = o.dryRun ? null : readLedger(ledger)
  if (o.dryRun) {
    if (o.maxUsd == null) o.maxUsd = 3
  } else {
    const left = o.totalCap - before
    if (left <= 0) throw new Error(`spend ledger total $${before.toFixed(4)} has reached the cap $${o.totalCap} (${ledger})`)
    if (o.maxUsd == null) o.maxUsd = left
    if (o.maxUsd > left + 1e-9) throw new Error(`--max-usd ${o.maxUsd} is more than the $${left.toFixed(4)} left under the cap $${o.totalCap} (${ledger})`)
    console.log(`spend ledger: $${before.toFixed(4)} spent, $${left.toFixed(4)} left, this run up to $${o.maxUsd.toFixed(4)}`)
  }
  const command = `node scripts/ai-eval.mjs ${process.argv.slice(2).join(' ')}`.trim()
  const byId = new Map(problems.map((p) => [p.id, p]))

  const startedAt = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outDir = o.out || path.join(ROOT, 'eval', 'out', `${startedAt}${o.dryRun ? '-dry' : ''}`)
  mkdirSync(outDir, { recursive: true })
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
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.error(`[page] ${e.message}`))
    await page.goto(`http://localhost:${o.port}/eval/harness.html`)
    await page.waitForFunction(() => window.__agmEval && window.__agmEval.ready, null, { timeout: 60000 })

    for (const cfg of configs) {
      if (stoppedByCap) break
      const remaining = o.maxUsd - spent
      server = await startEvalServer(o, { label: cfg.label.replace(/[^\w.-]+/g, '_'), routingOverlay: cfg.routing, budgetUsd: remaining, secret, outDir })
      console.log(`[${cfg.label}] eval server up (budget ${usd(remaining)}), ${problems.length} problem(s)`)
      const rows = []
      for (const p of problems) {
        if (spent >= o.maxUsd) {
          stoppedByCap = true
          cfg.stoppedByCap = true
          console.log(`[${cfg.label}] stopped: spent ${usd(spent)} reached --max-usd ${o.maxUsd}`)
          break
        }
        const problem = { statement: p.statement, samples: p.samples }
        const row = { id: p.id, category: p.category ?? null, tier: p.tier ?? null, expected: { grade: p.expected.grade, views: p.expected.views }, result: null, audit: { status: 'skipped' }, error: null }
        try {
          row.result = await page.evaluate(([pr]) => window.__agmEval.runProblem(pr), [problem])
          const r = row.result
          if (o.audit && r.phase === 'done' && (r.grade === 'NONE' || r.grade === 'PARTIAL') && r.versions.ir && r.versions.solution && r.versions.plan) {
            row.audit = await page.evaluate(([pr, rr]) => window.__agmEval.audit(pr, rr), [problem, r])
          }
        } catch (e) {
          row.error = e.message
        }
        const r = row.result
        row.gatesPassed = !!(r && r.phase === 'done' && r.gates.A && r.gates.A.ok && r.gates.B && r.gates.B.ok && (!r.gates.C || r.gates.C.ok))
        row.viewsMatch = !!(r && p.expected.views.every((v) => r.viewTypes.includes(v)))
        row.cost = r && r.hash ? costsFor(readAudit(server.logDir), r.hash, row.audit && row.audit.runId) : { pipeline: { usd: 0, calls: [] }, audit: { usd: 0, calls: [] } }
        spent += row.cost.pipeline.usd + row.cost.audit.usd
        row.judge = judgeRow(row)
        rows.push(row)
        console.log(`[${cfg.label}] ${p.id}: ${verdictText(row)} (expected ${p.expected.grade}) pass=${row.judge.pass ? 'yes' : `no(${row.judge.reason})`} audit=${auditText(row.audit)} cost=${usd(row.cost.pipeline.usd + row.cost.audit.usd)} total=${usd(spent)}`)
      }
      cfg.rows = rows
      cfg.summary = summarize(rows)
      cfg.pass = passSummary(rows)
      writeFileSync(path.join(outDir, `${cfg.label.replace(/[^\w.-]+/g, '_')}.metrics.prom`), await server.metrics(), 'utf8')
      await server.stop()
      server = null
      results.push(cfg)
    }
  } finally {
    await cleanup()
    // 실행이 중간에 죽어도 감사 로그에 남은 금액을 원장에 적는다
    if (!o.dryRun) {
      const n = results.reduce((s, c) => s + c.rows.length, 0)
      ledgerAfter = appendLedger(ledger, { at: startedAt, command, problems: n, usdSpent: spentIn(outDir) })
      console.log(`spend ledger: total $${ledgerAfter.toFixed(4)} (${ledger})`)
    }
  }

  const allRows = results.flatMap((c) => c.rows)
  const spend = spendSummary(allRows, { ledgerTotalUsd: ledgerAfter, totalCap: o.totalCap })
  const meta = {
    startedAt, dryRun: o.dryRun, problemsDir: o.problems, problemCount: problems.length, maxUsd: o.maxUsd, spentUsd: spent, stoppedByCap, audit: o.audit,
    feRoot: o.feRoot, aiDir: o.aiDir, command, spend, baseline: results.length ? baselineOf(o, byId, results[0].rows) : null,
  }
  writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ meta, configs: results }, null, 2), 'utf8')
  writeFileSync(path.join(outDir, 'report.md'), `${renderReport(meta, results)}\n${renderSpend(spend)}`, 'utf8')
  for (const c of results) {
    const s = c.summary
    console.log(`[${c.label}] pass ${c.pass.pass}/${c.pass.total}${c.pass.negative.n ? `, negative ${c.pass.negative.pass}/${c.pass.negative.n}` : ''}, gates ${pct(s.gatesPassed, s.problems)}, avg ${s.avgPipelineUsd == null ? '-' : usd(s.avgPipelineUsd)}/problem`)
  }
  console.log(`spend: ${usd(spend.usd)} for ${spend.problems}, avg ${usd(spend.avg)}, max ${usd(spend.max)}, 100-problem run about ${usd(spend.fullRunEstimate)}${spend.remaining != null ? `, left ${usd(spend.remaining)}` : ''}`)
  console.log(`report: ${path.join(outDir, 'report.md')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
