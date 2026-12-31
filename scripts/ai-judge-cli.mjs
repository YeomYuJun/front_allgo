// 평가 결과의 문제마다 풀이, 화면 구성, 단계 표(줄, 바뀐 값, 근거 문장)를 글로 만들어 모델에게 채점받는다.
// 숫자로 세기 어려운 항목(알고리즘 적절성, 코드 가독성, 화면이 핵심 상태를 보이는지, 설명의 사실 여부와 이해 가능성, 진행의 자연스러움)을 1~5 점으로 받는다.
// 모델 호출은 구독으로 로그인한 Claude Code CLI(claude -p)로 한다. API 청구가 없다. 그림은 보지 않고 기록만 본다.
// 사용: node scripts/ai-judge-cli.mjs <결과 폴더> [--set sample-main] [--only id,...] [--config baseline] [--model claude-opus-5-5] [--concurrency 3] [--steps 40]
// 출력: <결과 폴더>/judge.json(문제별 점수와 한 줄 사유), judge.md(항목별 평균과 점수 분포, 3점 이하 문제). 이미 채점한 문제는 건너뛴다(--redo 로 다시).

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createReplay } from '../packages/scenekit/trace/replay.js'
import { stepChanges } from '../packages/scenekit/trace/stepChanges.js'
import { existingProblemIds } from './ai-eval.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const ITEMS = [
  ['algo', '알고리즘 적절성', '문제의 제약에 맞는 해법을 골랐고 시간 복잡도가 제약 안에 드는가'],
  ['code', '코드 가독성', '이름, 구조, 길이가 읽기 쉬운가. 쓰지 않는 코드나 꼬인 흐름이 없는가'],
  ['shows', '핵심 상태가 화면에 있음', '화면 구성(구성 줄 또는 뷰 목록)이 이 알고리즘을 이해하는 데 필요한 구조와 포인터를 보이는가'],
  ['whyTrue', '설명이 사실임', '근거 문장과 풀이 설명이 코드와 단계 표의 값에 비추어 맞는가. 설명이 하나도 없으면 1'],
  ['whyClear', '설명으로 이해됨', '이 알고리즘을 처음 보는 학습자가 단계 표와 풀이 설명만 보고 값이 왜 그렇게 되는지 따라갈 수 있는가. 설명이 하나도 없으면 1'],
  ['flow', '진행이 자연스러움', '한 단계가 한 가지 일을 보이고 이어지는가. 한꺼번에 채워짐, 중간 과정 건너뜀, 아무것도 안 바뀌는 단계의 반복이 없는가'],
]

const SYSTEM = `You grade one automatically generated algorithm walkthrough. You receive a problem summary, the solution code, how the screen is composed, an optional explanation of the idea, and a table of replay steps (code line, values that changed, the reason sentence shown to the viewer). You do not see pictures.

Score each item from 1 to 5 using only what is in the input: 5 = no defect you can point at, 4 = one small defect, 3 = usable but a learner would stumble, 2 = mostly fails the item, 1 = absent or wrong. Do not reward length. When an item cannot be judged from the input, give 3 and say so in its note.

Items:
${ITEMS.map(([k, , d]) => `- ${k}: ${d}`).join('\n')}

Each note is one Korean sentence naming the concrete defect or the reason for the score (the step number or the name involved). "worst" is one Korean sentence on the single biggest obstacle for a learner in this walkthrough.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...ITEMS.map(([k]) => k), 'notes', 'worst'],
  properties: {
    ...Object.fromEntries(ITEMS.map(([k]) => [k, { type: 'integer', minimum: 1, maximum: 5 }])),
    notes: { type: 'object', additionalProperties: false, required: ITEMS.map(([k]) => k), properties: Object.fromEntries(ITEMS.map(([k]) => [k, { type: 'string' }])) },
    worst: { type: 'string' },
  },
}

function parseArgs(argv) {
  const o = { dir: null, set: null, only: null, config: null, model: 'claude-opus-5-5', effort: 'medium', concurrency: 3, steps: 40, redo: false, problems: path.join(ROOT, 'eval', 'problems') }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--set') o.set = argv[++i]
    else if (a === '--only') o.only = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean))
    else if (a === '--config') o.config = argv[++i]
    else if (a === '--model') o.model = argv[++i]
    else if (a === '--effort') o.effort = argv[++i]
    else if (a === '--concurrency') o.concurrency = Math.max(1, Number(argv[++i]) || 1)
    else if (a === '--steps') o.steps = Math.max(5, Number(argv[++i]) || 40)
    else if (a === '--problems') o.problems = path.resolve(argv[++i])
    else if (a === '--redo') o.redo = true
    else if (!a.startsWith('--')) o.dir = path.resolve(a)
  }
  return o
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? '' : s.length > 60 ? `${s.slice(0, 57)}...` : s }

/* 단계 표: 프레임마다 줄 번호, 코드 줄, 바뀐 값, 근거 문장. 단계가 max 보다 많으면 앞 절반과 뒤 절반을 남긴다 */
export function stepTable(env, code, max) {
  const frames = Array.isArray(env && env.frames) ? env.frames : []
  const lines = String(code || '').split('\n')
  const replay = createReplay(env)
  const rows = []
  for (let k = 1; k <= frames.length; k++) {
    const f = frames[k - 1]
    const prev = new Map(replay.at(k - 1).values)
    let changes
    const ops = f.op === 'group' && f.args && Array.isArray(f.args.ops) ? f.args.ops : [f]
    if (ops.some((o) => o.op === 'rec')) {
      const list = stepChanges(f, prev)
      changes = list.slice(0, 6).map((c) => (c.whole ? `${c.name} recorded (length ${c.size})` : `${c.name}${(c.at || []).map((i) => `[${i}]`).join('')}: ${c.from === undefined ? '' : `${short(c.from)} -> `}${short(c.to)}`)).join('; ') + (list.length > 6 ? `; +${list.length - 6} more` : '')
    } else {
      changes = ops.slice(0, 6).map((o) => `${o.op} ${short(o.args)}`).join('; ') + (ops.length > 6 ? `; +${ops.length - 6} more` : '')
    }
    const src = Number.isInteger(f.line) && f.line > 0 ? (lines[f.line - 1] || '').trim() : ''
    rows.push(`${k}. line ${f.line ?? '-'} \`${src.slice(0, 80)}\` | ${changes || 'no change'} | ${f.why && f.why.text ? f.why.text : '(no sentence)'}`)
  }
  if (rows.length <= max) return rows.join('\n')
  const half = Math.floor(max / 2)
  return [...rows.slice(0, half), `... ${rows.length - 2 * half} steps omitted ...`, ...rows.slice(-half)].join('\n')
}

export function promptFor(row, env, problem, steps) {
  const res = row.result || {}
  const art = res.artifacts || {}
  const sol = art.solution || {}
  const comp = art.composition || null
  const kit = res.record === 'kit'
  const notes = (kit && comp ? comp.notes : res.notes) || (comp && comp.notes) || []
  const screen = kit && comp ? (comp.scene || []).join('\n') : (art.plan && Array.isArray(art.plan.views) ? art.plan.views.map((v) => `${v.type} ${v.id}: ${v.why || ''}`).join('\n') : '(unknown)')
  const idea = comp && comp.idea ? JSON.stringify(comp.idea, null, 1) : '(none)'
  return [
    `<problem>\n${problem.title || row.id}\n${problem.summary || ''}\ncategory: ${row.category}\n</problem>`,
    `<solution complexity="${sol.complexity || ''}">\n${String(sol.code || '').split('\n').map((l, i) => `${String(i + 1).padStart(3)} ${l}`).join('\n')}\n</solution>`,
    `<approach>${sol.approach || ''}</approach>`,
    `<screen record="${res.record}" grade="${res.grade}">\n${screen}\n</screen>`,
    `<idea>\n${idea}\n</idea>`,
    `<line_notes>\n${notes.map((n) => `after line ${n.afterLine}: ${n.text}`).join('\n') || '(none)'}\n</line_notes>`,
    `<steps total="${env.frames.length}" format="step. line code | changed values | sentence shown">\n${stepTable(env, (res.vizSolution && art.vizSolution && art.vizSolution.code) || sol.code, steps)}\n</steps>`,
  ].join('\n\n')
}

function callCli(o, dir, seq, user) {
  return new Promise((resolve, reject) => {
    const systemFile = path.join(dir, `system-${seq}.txt`)
    writeFileSync(systemFile, SYSTEM, 'utf8')
    const args = ['-p', '--model', o.model, '--effort', o.effort, '--system-prompt-file', systemFile, '--json-schema', JSON.stringify(SCHEMA), '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--setting-sources', '']
    const env = { ...process.env }
    // 구독 로그인으로만 부른다. API 키가 넘어가면 API 청구가 된다
    for (const k of Object.keys(env)) if (/^ANTHROPIC_(API_KEY|AUTH_TOKEN)$/i.test(k)) delete env[k]
    // 셸을 거치지 않는다(빈 인자와 JSON 인자가 그대로 넘어가야 한다). 실행 파일은 AGM_JUDGE_CLI_BIN 또는 PATH 의 claude
    const proc = spawn(process.env.AGM_JUDGE_CLI_BIN || 'claude', args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let out = '', err = ''
    proc.stdout.setEncoding('utf8'); proc.stderr.setEncoding('utf8')
    proc.stdout.on('data', (d) => { out += d })
    proc.stderr.on('data', (d) => { err += d })
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 300)}`))
      try {
        const lines = out.trim().split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
        const last = lines.reverse().find((l) => l.type === 'result') || lines[0]
        const data = last.structured_output || (typeof last.result === 'string' ? JSON.parse(last.result.replace(/^```json\s*|\s*```$/g, '')) : last.result)
        resolve(data)
      } catch (e) { reject(new Error(`bad CLI output: ${String(e).slice(0, 120)} / ${out.slice(0, 200)}`)) }
    })
    proc.stdin.end(user, 'utf8')
  })
}

export function summarize(rows) {
  const done = rows.filter((r) => r.scores)
  const items = ITEMS.map(([key, name]) => {
    const v = done.map((r) => r.scores[key]).filter((x) => Number.isInteger(x))
    const dist = [1, 2, 3, 4, 5].map((s) => v.filter((x) => x === s).length)
    return { key, name, n: v.length, mean: v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null, low: v.filter((x) => x <= 3).length, dist }
  })
  return { judged: done.length, items }
}

export function toMarkdown(label, model, rows, sum) {
  const L = [`# 기록 채점: ${label}`, '', `채점 모델 ${model}(구독 CLI), 채점한 문제 ${sum.judged}개. 1~5 점이고 그림은 보지 않고 풀이, 화면 구성, 단계 표만 본 점수다.`, '', '| 항목 | 평균 | 3점 이하 | 1 | 2 | 3 | 4 | 5 |', '| --- | --- | --- | --- | --- | --- | --- | --- |']
  for (const it of sum.items) L.push(`| ${it.name} | ${it.mean ?? '-'} | ${it.low}/${it.n} | ${it.dist.join(' | ')} |`)
  L.push('', '## 문제별', '', `| 문제 | 유형 | 기록 | ${ITEMS.map(([, n]) => n).join(' | ')} | 가장 큰 걸림돌 |`, `| --- | --- | --- | ${ITEMS.map(() => '---').join(' | ')} | --- |`)
  for (const r of rows) {
    if (!r.scores) { L.push(`| ${r.id} | ${r.category} | ${r.record || '-'} | ${ITEMS.map(() => '-').join(' | ')} | ${r.skip || r.error || ''} |`); continue }
    L.push(`| ${r.id} | ${r.category} | ${r.record} | ${ITEMS.map(([k]) => r.scores[k]).join(' | ')} | ${String(r.scores.worst || '').replace(/\|/g, '/')} |`)
  }
  L.push('', '## 3점 이하의 사유', '')
  for (const r of rows) {
    if (!r.scores) continue
    for (const [k, name] of ITEMS) if (r.scores[k] <= 3) L.push(`- ${r.id} ${name} ${r.scores[k]}: ${r.scores.notes && r.scores.notes[k] ? r.scores.notes[k] : ''}`)
  }
  return `${L.join('\n')}\n`
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (!o.dir) { console.log('usage: node scripts/ai-judge-cli.mjs <결과 폴더> [--set 이름] [--only id,...] [--model 모델] [--concurrency 3] [--steps 40] [--redo]'); return }
  const results = readJson(path.join(o.dir, 'results.json'))
  const cfg = o.config ? results.configs.find((c) => c.name === o.config) : results.configs[0]
  const cfgName = cfg.name || 'baseline'
  let ids = o.only
  if (o.set) {
    const text = readFileSync(path.join(ROOT, 'eval', 'sets', `${o.set}.txt`), 'utf8')
    ids = new Set(text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !l.startsWith('dir:')))
  }
  const outFile = path.join(o.dir, 'judge.json')
  const prior = !o.redo && existsSync(outFile) ? new Map(readJson(outFile).rows.filter((r) => r.scores).map((r) => [r.id, r])) : new Map()
  const todo = cfg.rows.filter((r) => r.category !== 'negative' && r.category !== 'retired' && (!ids || ids.has(r.id)))
  const where = existingProblemIds([o.problems])
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agm-judge-'))
  const rows = new Array(todo.length)
  let next = 0, seq = 0
  const save = () => {
    const list = rows.filter(Boolean)
    const sum = summarize(list)
    writeFileSync(outFile, `${JSON.stringify({ label: path.basename(o.dir), model: o.model, items: ITEMS.map(([key, name, rule]) => ({ key, name, rule })), summary: sum, rows: list }, null, 2)}\n`, 'utf8')
    writeFileSync(path.join(o.dir, 'judge.md'), toMarkdown(path.basename(o.dir), o.model, list, sum), 'utf8')
  }
  const worker = async () => {
    for (;;) {
      const i = next++
      if (i >= todo.length) return
      const row = todo[i]
      const base = { id: row.id, category: row.category, record: row.result && row.result.record }
      if (prior.has(row.id)) { rows[i] = prior.get(row.id); continue }
      const envFile = path.join(o.dir, cfgName, 'envelopes', `${row.id}.json`)
      if (!(row.judge && row.judge.pass) || !existsSync(envFile)) { rows[i] = { ...base, skip: '통과하지 못했거나 재생 기록이 없음' }; continue }
      const e = readJson(envFile)
      const env = Array.isArray(e) ? e[0] : e
      // 세트 목록의 dir 폴더(하위 폴더)에 있는 문제 파일도 찾는다
      const problem = where.has(row.id) ? readJson(path.join(where.get(row.id), `${row.id}.json`)) : {}
      try {
        const scores = await callCli(o, dir, ++seq, promptFor(row, env, problem, o.steps))
        rows[i] = { ...base, scores }
        console.log(`${row.id}: ${ITEMS.map(([k]) => `${k} ${scores[k]}`).join(', ')}`)
      } catch (err) {
        rows[i] = { ...base, error: String(err.message || err).slice(0, 200) }
        console.log(`${row.id}: error ${rows[i].error}`)
      }
      save()
    }
  }
  try { await Promise.all(Array.from({ length: o.concurrency }, worker)) } finally { rmSync(dir, { recursive: true, force: true }) }
  save()
  console.log(`judge: ${path.join(o.dir, 'judge.md')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
