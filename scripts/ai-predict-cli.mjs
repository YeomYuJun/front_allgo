// 예측 정답률과 설명 이득(docs/70 4.3절). 평가 결과의 문제마다 값 판의 칸이 1~3개 바뀌는 프레임을 최대 8개 골라,
// 읽는 모델에게 그 프레임 앞까지의 화면 값과 단계 표를 주고 "다음 단계에 어느 칸이 얼마가 되는가"를 묻는다. 칸과 값이 모두 맞으면 정답이다.
// 같은 질문을 설명(풀이 설명, 근거 문장, 줄 설명, 값 대입 식)을 넣은 것과 뺀 것으로 두 번 하고, 두 정답률의 차가 설명 이득이다.
// 풀이 코드는 주지 않는다(코드를 주면 실행을 따라 해 설명과 무관하게 맞힌다). 읽는 모델은 산출물을 만든 모델보다 낮은 등급을 쓴다.
// 모델 호출은 구독으로 로그인한 Claude Code CLI(claude -p)다. API 청구가 없다.
// 사용: node scripts/ai-predict-cli.mjs <결과 폴더> [--set 이름] [--only id,...] [--config baseline] [--model claude-haiku-5-5] [--concurrency 6] [--max-questions 8] [--redo] [--dry]
// 출력: <결과 폴더>/predict.json(문제별 문항과 두 조건의 답), predict.md(세트 전체 정답률, 설명 이득, 기록 방식별·묶음별 표). 이미 답을 받은 문항은 건너뛴다.

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createReplay } from '../packages/scenekit/trace/replay.js'
import { stepChanges } from '../packages/scenekit/trace/stepChanges.js'
import { existingProblemIds } from './ai-eval.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const LIMITS = {
  cellsMin: 1, cellsMax: 3, // 문항이 되는 프레임: 값 판에서 바뀌는 칸 수의 범위
  questions: 8, // 문제당 문항 수의 상한
  history: 14, // 문항에 넣는 직전 단계 수
  boardChars: 1600, // 화면 값 하나를 글로 옮길 때의 길이 상한
  statementChars: 1500, // 지문 길이 상한
  inputChars: 600, // 예제 입력 길이 상한
}

const SYSTEM = `You watch a step-by-step replay of an algorithm solving a programming problem. You see the problem, the values on screen before the next step, and the most recent steps. You do not see the code.

Predict the next step: which cells of the value boards change, and what value each one gets. The user message says how many cells change. Name each cell by its board name and its index path (one index for a list, row then column for a grid, the key for a map). Give exactly that many cells. If you cannot tell, give your best guess.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['changes'],
  properties: {
    changes: {
      type: 'array', minItems: 1, maxItems: 3,
      items: {
        type: 'object', additionalProperties: false, required: ['board', 'index', 'value'],
        properties: { board: { type: 'string' }, index: { type: 'array', items: { type: 'string' }, maxItems: 4 }, value: { type: 'string' } },
      },
    },
  },
}

function parseArgs(argv) {
  const o = { dir: null, set: null, only: null, config: null, model: 'claude-haiku-5-5', effort: 'medium', concurrency: 6, max: LIMITS.questions, redo: false, dry: false, problems: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--set') o.set = argv[++i]
    else if (a === '--only') o.only = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean))
    else if (a === '--config') o.config = argv[++i]
    else if (a === '--model') o.model = argv[++i]
    else if (a === '--effort') o.effort = argv[++i]
    else if (a === '--concurrency') o.concurrency = Math.max(1, Number(argv[++i]) || 1)
    else if (a === '--max-questions') o.max = Math.max(1, Number(argv[++i]) || LIMITS.questions)
    else if (a === '--problems') o.problems = path.resolve(argv[++i])
    else if (a === '--redo') o.redo = true
    else if (a === '--dry') o.dry = true
    else if (!a.startsWith('--')) o.dir = path.resolve(a)
  }
  return o
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
const opsOf = (f) => (f && f.op === 'group' && f.args && Array.isArray(f.args.ops) ? f.args.ops : f ? [f] : [])
const isKit = (env) => (env.frames || []).some((f) => opsOf(f).some((o) => o.op === 'rec'))
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 3)}...` : s)
const show = (v) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v))

// ---------- 옛 방식 기록(뷰 동사)의 화면 값 ----------

// 값 판의 칸을 쓰는 동사. 색인 경로와 값으로 바꾼다. scalars 는 변수 판이라 값 판에 넣지 않는다
const CELL_VERBS = {
  'array1d.set': (a) => ({ at: [a.at], to: a.value }),
  'array2d.set': (a) => ({ at: Array.isArray(a.at) ? a.at : [a.at], to: a.value }),
  'heap.set': (a) => ({ at: [a.at], to: a.value }),
  'map.put': (a) => ({ at: [a.key], to: a.value }),
}

/* 옛 방식 기록의 화면 값을 프레임마다 따라간다. step(frame) 은 그 프레임이 바꾼 값 판의 칸 목록을 돌려주고 상태에 적용한다 */
export function verbState(env) {
  const decls = new Map(((env.meta && env.meta.views) || []).filter((d) => d && d.id).map((d) => [d.id, d]))
  const boards = new Map()
  const board = (id) => {
    if (!boards.has(id)) boards.set(id, { type: (decls.get(id) || {}).type || '?', cells: new Map(), list: [], vars: {} })
    return boards.get(id)
  }
  for (const id of decls.keys()) board(id)
  const step = (frame) => {
    const out = []
    for (const o of opsOf(frame)) {
      const a = o.args || {}
      const b = board(a.v)
      const f = CELL_VERBS[o.op]
      if (f) {
        const c = f(a)
        const key = JSON.stringify(c.at)
        const from = b.cells.get(key)
        if (!Object.is(from, c.to)) out.push({ name: a.v, at: c.at, from, to: c.to })
        b.cells.set(key, c.to)
      } else if (o.op === 'scalars.set') b.vars[a.name] = a.value
      else if (o.op === 'stack.push' || o.op === 'queue.pushBack') b.list.push(a.value)
      else if (o.op === 'queue.pushFront') b.list.unshift(a.value)
      else if (o.op === 'stack.pop' || o.op === 'queue.popBack') b.list.pop()
      else if (o.op === 'queue.popFront') b.list.shift()
      else if (o.op === 'heap.size') b.size = a.n
    }
    return out
  }
  const dump = () => {
    const L = []
    for (const [id, b] of boards) {
      if (b.type === 'scalars') { if (Object.keys(b.vars).length) L.push(`variables: ${clip(JSON.stringify(b.vars), LIMITS.boardChars)}`); continue }
      if (b.type === 'stack' || b.type === 'queue') { L.push(`${id} (${b.type}): ${clip(JSON.stringify(b.list), LIMITS.boardChars)}`); continue }
      if (!b.cells.size) continue
      const cells = [...b.cells].map(([k, v]) => `${JSON.parse(k).map((i) => `[${i}]`).join('')}=${show(v)}`)
      L.push(`${id} (${b.type}${b.type === 'heap' && b.size !== undefined ? `, size ${b.size}` : ''}): ${clip(cells.join(' '), LIMITS.boardChars)}`)
    }
    return L.join('\n') || '(nothing recorded yet)'
  }
  return { step, dump }
}

// ---------- 문항 ----------

/* 프레임이 바꾼 값 판의 칸 목록 [{ name, at, to }]. 키트 기록은 배열 칸만(변수는 뺀다), 배열 전체를 새로 기록한 프레임은 null */
function kitCells(frame, prev) {
  const list = stepChanges(frame, prev)
  if (list.some((c) => c.whole)) return null
  return list.filter((c) => Array.isArray(c.at) && c.at.length > 0).map((c) => ({ name: c.name, at: c.at, from: c.from, to: c.to }))
}

function kitDump(values) {
  const L = []
  for (const [name, e] of values) L.push(`${name}: ${clip(show(e && e.value !== undefined ? e.value : e), LIMITS.boardChars)}`)
  return L.join('\n') || '(nothing recorded yet)'
}

/* 후보 목록에서 max 개를 앞·가운데·뒤에 고르게 고른다(순서 유지) */
export function spread(list, max) {
  if (list.length <= max) return list
  const out = []
  for (let i = 0; i < max; i++) out.push(list[Math.min(list.length - 1, Math.floor(((i + 0.5) * list.length) / max))])
  return [...new Set(out)]
}

/*
 * 봉투 하나의 문항 목록. 문항: { frame(1부터), expected: [{ name, at, to }], state(그 프레임 전의 화면 값 글), history: [{ k, changes, why, note }] }
 * notes 는 줄 설명 목록([{ afterLine, text }])
 */
export function questionsOf(env, notes, max = LIMITS.questions) {
  const frames = Array.isArray(env && env.frames) ? env.frames : []
  const kit = isKit(env)
  const noteOf = new Map((Array.isArray(notes) ? notes : []).filter((n) => n && typeof n.text === 'string').map((n) => [n.afterLine, n.text]))
  const replay = kit ? createReplay(env) : null
  const vs = kit ? null : verbState(env)
  const rows = []
  const cands = []
  for (let k = 1; k <= frames.length; k++) {
    const f = frames[k - 1]
    let cells, changes, state
    if (kit) {
      const prev = new Map(replay.at(k - 1).values)
      state = () => kitDump(replay.at(k - 1).values)
      cells = kitCells(f, prev)
      const list = stepChanges(f, prev)
      changes = list.slice(0, 6).map((c) => (c.whole ? `${c.name} recorded (length ${c.size})` : `${c.name}${(c.at || []).map((i) => `[${i}]`).join('')}: ${c.from === undefined ? '' : `${clip(show(c.from), 40)} -> `}${clip(show(c.to), 40)}`)).join('; ') + (list.length > 6 ? `; +${list.length - 6} more` : '')
      if (cells && cells.length >= LIMITS.cellsMin && cells.length <= LIMITS.cellsMax && k > 1) cands.push({ frame: k, expected: cells, state: state() })
    } else {
      const before = vs.dump()
      cells = vs.step(f)
      const ops = opsOf(f)
      changes = ops.slice(0, 6).map((o) => `${o.op} ${clip(JSON.stringify(o.args), 60)}`).join('; ') + (ops.length > 6 ? `; +${ops.length - 6} more` : '')
      if (cells.length >= LIMITS.cellsMin && cells.length <= LIMITS.cellsMax && k > 1) cands.push({ frame: k, expected: cells.map(({ name, at, to }) => ({ name, at, to })), state: before })
    }
    rows.push({ k, changes: changes || 'no change', why: f.why && typeof f.why.text === 'string' ? f.why.text : null, expr: typeof f.expr === 'string' ? f.expr : null, note: noteOf.get(f.line) || null })
  }
  return spread(cands, max).map((q) => ({ ...q, history: rows.slice(Math.max(0, q.frame - 1 - LIMITS.history), q.frame - 1) }))
}

/* 문항 하나의 사용자 메시지. explain 이 true 면 풀이 설명과 단계별 근거 문장, 줄 설명, 값 대입 식을 넣는다 */
export function promptFor(problem, idea, q, explain, input = null) {
  const hist = q.history.map((h) => {
    const extra = explain ? [h.expr ? `computed: ${h.expr}` : null, h.why ? `reason: ${h.why}` : h.note ? `note: ${h.note}` : null].filter(Boolean).join(' | ') : ''
    return `${h.k}. ${h.changes}${extra ? ` | ${extra}` : ''}`
  }).join('\n')
  const parts = [
    `<problem>\n${problem.title || ''}\n${clip(String(problem.statement || problem.summary || ''), LIMITS.statementChars)}\n</problem>`,
  ]
  // 재생이 돌린 예제의 입력. 화면에도 보이는 값이라 두 조건 모두에 넣는다
  if (typeof input === 'string' && input.trim()) parts.push(`<input_of_this_replay>\n${clip(input.trim(), LIMITS.inputChars)}\n</input_of_this_replay>`)
  if (explain) parts.push(`<explanation>\n${idea ? JSON.stringify(idea, null, 1) : '(none)'}\n</explanation>`)
  parts.push(
    `<recent_steps format="step. changed values${explain ? ' | reason shown to the viewer' : ''}">\n${hist || '(none)'}\n</recent_steps>`,
    `<screen_before_step_${q.frame}>\n${q.state}\n</screen_before_step_${q.frame}>`,
    `Step ${q.frame} changes ${q.expected.length} cell${q.expected.length > 1 ? 's' : ''} of the value boards. Which cell${q.expected.length > 1 ? 's' : ''}, and to what value?`,
  )
  return parts.join('\n\n')
}

const norm = (v) => { const s = String(typeof v === 'string' ? v : JSON.stringify(v)).trim().replace(/^"|"$/g, ''); const n = Number(s); return s !== '' && Number.isFinite(n) ? `n:${n}` : `s:${s.toLowerCase()}` }
const cellKey = (name, at) => `${String(name).trim()}|${(at || []).map(norm).join(',')}`

/* 답을 채점한다. ok: 칸과 값이 모두 맞음(바뀐 칸 전부), cells: 칸은 모두 맞음(값은 틀릴 수 있음) */
export function grade(expected, answer) {
  const list = answer && Array.isArray(answer.changes) ? answer.changes : []
  const want = new Map(expected.map((c) => [cellKey(c.name, c.at), norm(c.to)]))
  const got = new Map(list.map((c) => [cellKey(c.board, c.index), norm(c.value)]))
  const cells = want.size === got.size && [...want.keys()].every((k) => got.has(k))
  return { ok: cells && [...want].every(([k, v]) => got.get(k) === v), cells }
}

function callCli(o, dir, seq, user) {
  return new Promise((resolve, reject) => {
    const systemFile = path.join(dir, `system-${seq}.txt`)
    writeFileSync(systemFile, SYSTEM, 'utf8')
    const args = ['-p', '--model', o.model, '--effort', o.effort, '--system-prompt-file', systemFile, '--json-schema', JSON.stringify(SCHEMA), '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--setting-sources', '']
    const env = { ...process.env }
    // 구독 로그인으로만 부른다. API 인증 변수가 넘어가면 API 청구가 된다
    for (const k of Object.keys(env)) if (/^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY))$/i.test(k)) delete env[k]
    const proc = spawn(process.env.AGM_JUDGE_CLI_BIN || 'claude', args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let out = '', err = ''
    const timer = setTimeout(() => proc.kill(), 240000)
    proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8')
    proc.stdout.on('data', (d) => { out += d })
    proc.stderr.on('data', (d) => { err += d })
    proc.on('error', (e) => { clearTimeout(timer); reject(e) })
    proc.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 300)}`))
      try {
        const lines = out.trim().split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
        const last = lines.reverse().find((l) => l.type === 'result') || lines[0]
        if (last.is_error) return reject(new Error(`claude error: ${String(last.result).slice(0, 200)}`))
        resolve(last.structured_output || (typeof last.result === 'string' ? JSON.parse(last.result.replace(/^```json\s*|\s*```$/g, '')) : last.result))
      } catch (e) { reject(new Error(`bad CLI output: ${String(e).slice(0, 120)} / ${out.slice(0, 200)}`)) }
    })
    proc.stdin.on('error', () => {})
    proc.stdin.end(user, 'utf8')
  })
}

const rate = (a, b) => (b ? Math.round((a / b) * 10000) / 10000 : null)

/* 문항 묶음의 집계. 두 조건 모두 답을 받은 문항만 센다 */
export function tally(rows) {
  const qs = rows.flatMap((r) => (r.questions || []).filter((q) => q.with && q.without && !q.with.error && !q.without.error))
  const n = qs.length
  const w = qs.filter((q) => q.with.ok).length, wo = qs.filter((q) => q.without.ok).length
  const wc = qs.filter((q) => q.with.cells).length, woc = qs.filter((q) => q.without.cells).length
  // 95% 구간의 반폭(정규 근사)
  const half = (p) => (n && p !== null ? Math.round(1.96 * Math.sqrt((p * (1 - p)) / n) * 10000) / 10000 : null)
  return { problems: rows.filter((r) => (r.questions || []).length).length, questions: n, with: { correct: w, rate: rate(w, n), cellRate: rate(wc, n), half: half(rate(w, n)) }, without: { correct: wo, rate: rate(wo, n), cellRate: rate(woc, n), half: half(rate(wo, n)) }, gain: n ? Math.round((rate(w, n) - rate(wo, n)) * 10000) / 10000 : null }
}

export function summarize(rows) {
  const by = (f) => { const keys = [...new Set(rows.map(f))].filter((k) => k != null).sort(); return Object.fromEntries(keys.map((k) => [k, tally(rows.filter((r) => f(r) === k))])) }
  const typed = rows.filter((r) => r.category !== 'other'), other = rows.filter((r) => r.category === 'other')
  return { ...tally(rows), noQuestion: rows.filter((r) => !r.skip && !(r.questions || []).length).length, skipped: rows.filter((r) => r.skip).length, byRecord: by((r) => r.record), groups: typed.length && other.length ? { typed: tally(typed), other: tally(other) } : null }
}

const pct = (v) => (v === null || v === undefined ? '-' : `${Math.round(v * 1000) / 10}%`)

export function toMarkdown(label, model, rows, sum) {
  const line = (name, t) => `| ${name} | ${t.problems} | ${t.questions} | ${pct(t.with.rate)} (±${pct(t.with.half)}) | ${pct(t.without.rate)} | ${t.gain === null ? '-' : (t.gain >= 0 ? '+' : '') + Math.round(t.gain * 1000) / 10 + '%p'} | ${pct(t.with.cellRate)} | ${pct(t.without.cellRate)} |`
  const L = [`# 예측 정답률: ${label}`, '', `읽는 모델 ${model}(구독 CLI). 문항은 값 판의 칸이 ${LIMITS.cellsMin}~${LIMITS.cellsMax}개 바뀌는 단계이고 문제당 최대 ${LIMITS.questions}개다. 풀이 코드는 주지 않았다. 통과하지 못했거나 재생 기록이 없는 문제 ${sum.skipped}개, 문항이 되는 단계가 없는 문제 ${sum.noQuestion}개는 빠졌다.`, '',
    '| 묶음 | 문제 | 문항 | 정답률(설명 있음) | 정답률(설명 없음) | 설명 이득 | 칸만 맞음(있음) | 칸만 맞음(없음) |', '| --- | --- | --- | --- | --- | --- | --- | --- |', line('전체', sum)]
  for (const [k, t] of Object.entries(sum.byRecord || {})) L.push(line(`기록 방식 ${k}`, t))
  if (sum.groups) { L.push(line('25개 유형에 드는 문제', sum.groups.typed)); L.push(line('그 밖의 유형 문제', sum.groups.other)) }
  L.push('', '## 문제별', '', '| 문제 | 유형 | 기록 | 문항 | 맞힘(설명 있음) | 맞힘(설명 없음) |', '| --- | --- | --- | --- | --- | --- |')
  for (const r of rows) {
    const qs = (r.questions || []).filter((q) => q.with && q.without && !q.with.error && !q.without.error)
    L.push(`| ${r.id} | ${r.category} | ${r.record || '-'} | ${r.skip ? r.skip : qs.length} | ${r.skip ? '-' : qs.filter((q) => q.with.ok).length} | ${r.skip ? '-' : qs.filter((q) => q.without.ok).length} |`)
  }
  return `${L.join('\n')}\n`
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (!o.dir) { console.log('usage: node scripts/ai-predict-cli.mjs <결과 폴더> [--set 이름] [--only id,...] [--model 모델] [--concurrency 6] [--max-questions 8] [--redo] [--dry]'); return }
  const results = readJson(path.join(o.dir, 'results.json'))
  const cfg = o.config ? results.configs.find((c) => (c.label || c.name) === o.config) : results.configs[0]
  const cfgName = cfg.label || cfg.name || 'baseline'
  let ids = o.only
  if (o.set) {
    const text = readFileSync(path.join(ROOT, 'eval', 'sets', `${o.set}.txt`), 'utf8')
    ids = new Set(text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !l.startsWith('dir:')))
  }
  // 문제 파일: --problems, 없으면 실행이 쓴 폴더. 세트 목록의 dir 폴더(하위 폴더)에 있는 문제도 찾는다
  const probRoot = o.problems || (results.meta && results.meta.problemsDir && existsSync(results.meta.problemsDir) ? results.meta.problemsDir : path.join(ROOT, 'eval', 'problems'))
  const where = existingProblemIds([probRoot])
  const problemOf = (id) => (where.has(id) ? readJson(path.join(where.get(id), `${id}.json`)) : {})
  const outFile = path.join(o.dir, 'predict.json')
  const prior = !o.redo && existsSync(outFile) ? new Map(readJson(outFile).rows.map((r) => [r.id, r])) : new Map()
  const todo = cfg.rows.filter((r) => r.category !== 'negative' && r.category !== 'retired' && (!ids || ids.has(r.id)))
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agm-predict-'))
  const rows = []
  const jobs = []
  for (const row of todo) {
    const res = row.result || {}
    const base = { id: row.id, category: row.category, record: res.record || null }
    const envFile = path.join(o.dir, cfgName, 'envelopes', `${row.id}.json`)
    if (!(row.judge && row.judge.pass) || !existsSync(envFile)) { rows.push({ ...base, skip: '통과하지 못했거나 재생 기록이 없음' }); continue }
    const e = readJson(envFile)
    const env = Array.isArray(e) ? e[0] : e
    const art = res.artifacts || {}
    const comp = art.composition || null
    const kit = res.record === 'kit'
    const lastIns = Array.isArray(res.trail) ? res.trail.filter((x) => x && x.artifact && x.artifact.stage === 'insertions' && x.artifact.data).pop() : null
    const notes = kit && comp ? comp.notes : lastIns ? lastIns.artifact.data.notes : res.notes
    const idea = comp && comp.idea && typeof comp.idea === 'object' ? comp.idea : null
    const problem = problemOf(row.id)
    const old = prior.get(row.id)
    const qs = questionsOf(env, notes, o.max).map((q) => {
      const p = old && (old.questions || []).find((x) => x.frame === q.frame)
      const keep = (c) => (p && p[c] && !p[c].error ? p[c] : null)
      return { frame: q.frame, expected: q.expected, with: keep('with'), without: keep('without'), _q: q }
    })
    const out = { ...base, frames: env.frames.length, questions: qs }
    rows.push(out)
    const si = env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : 0
    const input = Array.isArray(problem.samples) && problem.samples[si] ? problem.samples[si].input : null
    for (const q of qs) for (const cond of ['with', 'without']) if (!q[cond]) jobs.push({ row: out, q, cond, user: promptFor(problem, idea, q._q, cond === 'with', input) })
  }
  const save = () => {
    const clean = rows.map((r) => ({ ...r, questions: r.questions ? r.questions.map(({ _q, ...q }) => q) : undefined }))
    const sum = summarize(clean)
    writeFileSync(outFile, `${JSON.stringify({ label: path.basename(o.dir), model: o.model, limits: LIMITS, summary: sum, rows: clean }, null, 1)}\n`, 'utf8')
    writeFileSync(path.join(o.dir, 'predict.md'), toMarkdown(path.basename(o.dir), o.model, clean, sum), 'utf8')
    return sum
  }
  console.log(`predict: ${rows.filter((r) => r.questions && r.questions.length).length} problem(s), ${rows.reduce((s, r) => s + (r.questions ? r.questions.length : 0), 0)} question(s), ${jobs.length} call(s) to make`)
  if (o.dry) {
    const j = jobs[0]
    if (j) console.log(`--- ${j.row.id} step ${j.q.frame} (${j.cond}) expected ${JSON.stringify(j.q.expected)}\n${j.user}\n--- without\n${(jobs.find((x) => x.q === j.q && x.cond === 'without') || {}).user || ''}`)
    rmSync(dir, { recursive: true, force: true })
    return
  }
  let next = 0, seq = 0, done = 0
  const worker = async () => {
    for (;;) {
      const i = next++
      if (i >= jobs.length) return
      const j = jobs[i]
      let ans = null, error = null
      for (let attempt = 0; attempt < 3 && !ans; attempt++) {
        try { ans = await callCli(o, dir, ++seq, j.user) } catch (e) { error = String(e.message || e).slice(0, 200); await new Promise((r) => setTimeout(r, 4000 * (attempt + 1))) }
      }
      j.q[j.cond] = ans ? { answer: ans.changes, ...grade(j.q.expected, ans) } : { error }
      done++
      if (done % 40 === 0) { const s = save(); console.log(`${done}/${jobs.length} calls, with ${pct(s.with.rate)} without ${pct(s.without.rate)} (${s.questions} questions)`) }
    }
  }
  try { await Promise.all(Array.from({ length: o.concurrency }, worker)) } finally { rmSync(dir, { recursive: true, force: true }) }
  const s = save()
  console.log(`predict: ${s.questions} question(s) in ${s.problems} problem(s), with explanation ${pct(s.with.rate)}, without ${pct(s.without.rate)}, gain ${s.gain}`)
  console.log(`predict: ${path.join(o.dir, 'predict.md')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1) })
