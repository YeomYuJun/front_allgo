// AI Problem Lab 평가 도구(docs/10 6.5절). 평가 세트(eval/problems/*.json) 전체를 로컬 평가 서버
// (allgomath-ai 의 dist/eval/main.js)와 헤드리스 chromium 의 실제 게이트·sandbox 로 돌리고 결과를 eval/out/ 에 쓴다.
// 사용법과 옵션은 eval/README.md.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GRADES = ['FULL', 'PARTIAL', 'NONE']
const VIEW_TYPES = ['array1d', 'array2d', 'graph', 'tree', 'stack', 'queue', 'heap', 'map', 'scalars', 'intervals', 'log']

// ---------- 인자 ----------

function parseArgs(argv) {
  const o = {
    problems: path.join(ROOT, 'eval', 'problems'),
    aiDir: process.env.ALLGOMATH_AI_DIR || path.resolve(ROOT, '..', 'allgomath-ai'),
    dryRun: false,
    limit: null,
    maxUsd: 3,
    routing: null,
    compare: [],
    only: null,
    audit: true,
    out: null,
    port: 5175,
    aiPort: 8091,
    adminPort: 9191,
    chromium: process.env.AGM_EVAL_CHROMIUM || null,
  }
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
    else if (a === '--help' || a === '-h') o.help = true
    else throw new Error(`unknown option ${a}`)
  }
  if (o.limit != null && !(Number.isInteger(o.limit) && o.limit > 0)) throw new Error('--limit must be a positive integer')
  if (!(o.maxUsd > 0)) throw new Error('--max-usd must be positive')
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
  const envFile = path.join(o.aiDir, '.env')
  const args = []
  if (!o.dryRun && existsSync(envFile)) args.push(`--env-file=${envFile}`)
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
  const { createServer } = await import('vite')
  const server = await createServer({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.js'),
    logLevel: 'warn',
    clearScreen: false,
    server: {
      host: 'localhost',
      port: o.port,
      strictPort: true,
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
  const fails = failureLines(cfg.rows)
  if (fails.length) lines.push('### 실패 상세', '', '전체 내용은 results.json 의 gates, trail, audit.attempts 에 있다.', '', ...fails, '')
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
    '',
  ].join('\n')
  return [head, ...configs.map(renderConfig), configs.length > 1 ? renderCompare(configs) : ''].join('\n')
}

// ---------- 실행 ----------

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help) {
    console.log(readFileSync(path.join(ROOT, 'eval', 'README.md'), 'utf8'))
    return
  }
  let problems = loadProblems(o.problems)
  if (o.only) problems = problems.filter((p) => o.only.has(p.id))
  if (o.dryRun) {
    const without = problems.filter((p) => !p.dryRun).map((p) => p.id)
    if (without.length) console.log(`dry-run: skipping ${without.length} problem(s) without a dryRun block: ${without.join(', ')}`)
    problems = problems.filter((p) => p.dryRun)
  }
  if (o.limit) problems = problems.slice(0, o.limit)
  if (!problems.length) throw new Error('no problems to run')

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
        const row = { id: p.id, expected: { grade: p.expected.grade, views: p.expected.views }, result: null, audit: { status: 'skipped' }, error: null }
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
        rows.push(row)
        console.log(`[${cfg.label}] ${p.id}: ${verdictText(row)} (expected ${p.expected.grade}) audit=${auditText(row.audit)} cost=${usd(row.cost.pipeline.usd + row.cost.audit.usd)} total=${usd(spent)}`)
      }
      cfg.rows = rows
      cfg.summary = summarize(rows)
      writeFileSync(path.join(outDir, `${cfg.label.replace(/[^\w.-]+/g, '_')}.metrics.prom`), await server.metrics(), 'utf8')
      await server.stop()
      server = null
      results.push(cfg)
    }
  } finally {
    await cleanup()
  }

  const meta = { startedAt, dryRun: o.dryRun, problemsDir: o.problems, problemCount: problems.length, maxUsd: o.maxUsd, spentUsd: spent, stoppedByCap, audit: o.audit }
  writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ meta, configs: results }, null, 2), 'utf8')
  writeFileSync(path.join(outDir, 'report.md'), renderReport(meta, results), 'utf8')
  for (const c of results) {
    const s = c.summary
    console.log(`[${c.label}] gates ${pct(s.gatesPassed, s.problems)}, grade match ${pct(s.gradeMatch, s.completed)}, false refusal ${pct(s.falseRefusals, s.auditable)}, avg ${s.avgPipelineUsd == null ? '-' : usd(s.avgPipelineUsd)}/problem, audit ${usd(s.auditUsd)}`)
  }
  console.log(`report: ${path.join(outDir, 'report.md')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
