// 저장한 실행 기록 분석 도구. AI Problem Lab 의 "실행 기록 파일로 저장" 이 만든 JSON 을 읽어
// 예제마다 단계 표(단계, 기록 줄, 보여 줄 줄, 코드, 바뀐 값)와 점검 결과를 steps.md 에 쓰고,
// --render 면 모든 단계를 재생 페이지의 렌더러로 그려 PNG 와 컨택트 시트를 만든다. Claude API 를 부르지 않는다.
// 사용법과 옵션은 eval/README.md 의 "화면 녹화 검토".

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'acorn'
import { createReplay } from '../packages/scenekit/trace/replay.js'
import { createStepLines } from '../packages/scenekit/trace/stepLine.js'
import { createSceneModel } from '../packages/scenekit/render/model.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FONT = 'C\\:/Windows/Fonts/consola.ttf'
// 3차원 무대는 한 페이지에서 렌더러를 많이 만들면 그림이 비므로 이 수만큼 그린 뒤 페이지를 다시 연다
const STAGE_CHUNK = 8
const VALUE_MAX = 80

function parseArgs(argv) {
  const o = { file: null, out: null, caseName: null, samples: null, render: false, renderers: ['kit', 'stage'], port: 5177, W: 1280, H: 720, gpu: false, help: false }
  const need = (i) => {
    if (argv[i + 1] == null) throw new Error(`${argv[i]} needs a value`)
    return argv[i + 1]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') o.help = true
    else if (a === '--out') o.out = path.resolve(need(i++))
    else if (a === '--case') o.caseName = need(i++)
    else if (a === '--sample') o.samples = need(i++).split(',').map(Number)
    else if (a === '--render') o.render = true
    else if (a === '--renderers') o.renderers = need(i++).split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--port') o.port = Number(need(i++))
    else if (a === '--gpu') o.gpu = true
    else if (a === '--size') {
      const m = /^(\d+)x(\d+)$/.exec(need(i++))
      if (!m) throw new Error('--size needs WxH, e.g. 1280x720')
      o.W = Number(m[1]); o.H = Number(m[2])
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else o.file = path.resolve(a)
  }
  return o
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))

function clip(v) {
  let s
  try { s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v) } catch { s = String(v) }
  if (s === undefined) s = String(v)
  return s.length > VALUE_MAX ? `${s.slice(0, VALUE_MAX - 3)}...` : s
}

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ')

function opsOf(f) {
  return f && f.op === 'group' && f.args && Array.isArray(f.args.ops) ? f.args.ops : f ? [f] : []
}

/* 프레임이 바꾼 rec 이름과 뷰 id */
function frameNames(f) {
  const out = []
  for (const o of opsOf(f)) {
    if (o.op === 'rec') out.push(...Object.keys((o.args && o.args.set) || {}))
    else if (o.args && typeof o.args.v === 'string') out.push(o.args.v)
  }
  return [...new Set(out)]
}

/* 구성 줄에서 kit.<이름>('<경로>', ...) 의 경로와 그 줄에 포인터·경계 옵션이 있는지 */
function sceneArrays(scene) {
  const out = new Map()
  for (const line of Array.isArray(scene) ? scene : []) {
    const m = /^kit\.(array|grid)\(\s*'([A-Za-z_][\w.[\]]*)'/.exec(String(line).trim())
    if (m) out.set(m[2].split(/[.[]/)[0], { line, marked: /pointers|cuts|marks/.test(line) })
  }
  return out
}

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

/* 줄 번호 -> 그 줄 뒤 자리를 품은 가장 안쪽 반복문의 시작 줄(반복 밖이거나 그 반복 안의 조건문 안이면 0). 코드를 읽지 못하면 null */
function loopOfLine(code) {
  let ast
  try { ast = parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, locations: true }) } catch { return null }
  const loops = []
  const conds = []
  const walk = (n) => {
    if (!n || typeof n.type !== 'string') return
    if (LOOPS.has(n.type)) loops.push({ start: n.loc.start.line, end: n.loc.end.line })
    if (n.type === 'IfStatement' || n.type === 'SwitchStatement' || n.type === 'ConditionalExpression') conds.push({ start: n.loc.start.line, end: n.loc.end.line })
    for (const k of Object.keys(n)) {
      if (k === 'loc') continue
      const v = n[k]
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v.type === 'string') walk(v)
    }
  }
  walk(ast)
  return (line) => {
    let best = null
    for (const l of loops) if (l.start <= line && l.end > line && (!best || l.end - l.start < best.end - best.start)) best = l
    if (!best) return 0
    // 조건문 안의 기록은 반복마다 나오지 않는 것이 정상이다. 한 줄짜리 조건문(그 줄에서 끝남)은 기록 자리를 품지 않는다
    const inCond = conds.some((c) => c.start >= best.start && c.end <= best.end && c.start <= line && c.end > line)
    return inCond ? 0 : best.start
  }
}

/* 프레임을 만든 기록 호출. 그 줄의 호출 중 프레임이 바꾼 이름을 기록하는 첫 호출의 번호, 없으면 -1 */
function insertionOf(insertions, line, names) {
  let first = -1
  for (let i = 0; i < insertions.length; i++) {
    const x = insertions[i]
    if (!x || x.afterLine !== line) continue
    if (first < 0) first = i
    if (names.some((n) => new RegExp(`(^|[^\\w])${n}([^\\w]|$)`).test(String(x.call)))) return i
  }
  return first
}

/* 장면이 직전 단계와 같은 단계 번호들. 노드의 key, 글자, 색, 자리, 높이로 비교한다 */
function invisibleSteps(rec, env) {
  const model = createSceneModel()
  const input = rec.record === 'kit' ? { record: 'kit', composition: rec.composition } : null
  try { model.prepare({ meta: env.meta || {}, frames: env.frames || [], input }) } catch { return [] }
  const sig = (k) => {
    try {
      return JSON.stringify(model.sceneAt(k).map((n) => [n.key, n.text, n.fill, n.stroke, n.tag, n.x, n.y, n.cx, n.cy, n.x1, n.y1, n.x2, n.y2, n.lift, n.points]))
    } catch { return null }
  }
  const out = []
  let prev = sig(0)
  for (let k = 1; k <= (env.frames || []).length; k++) {
    const cur = sig(k)
    if (cur !== null && cur === prev) out.push(k)
    prev = cur
  }
  return out
}

/*
 * 예제 하나의 단계 표와 점검 결과.
 * 점검:
 * - line: 기록 자리와 그 단계가 기록한 값을 쓴 줄이 다르다(화면은 쓴 줄을 보인다)
 * - dead, skip, same: 같은 반복문 안의 다른 기록 호출보다 프레임이 적게 나온 조건문 밖의 rec 호출. dead 는 한 번도 프레임을 내지 않음,
 *   skip 은 반복 본문의 첫 기록이라 바퀴의 시작 단계가 빠짐, same 은 그 밖(값이 직전과 같았음)
 * - invisible: 그 단계의 장면이 직전 단계와 같다(단계 번호만 넘어가고 그려진 것은 바뀌지 않는다)
 * - pointer: 단계의 코드 줄이 배열 칸을 읽는데(a[k]) 그 배열 줄에 포인터·경계·표시가 없다
 */
export function analyse(rec, env, sampleNo) {
  const code = rec.vizSolution ? rec.vizSolution.code : rec.solution ? rec.solution.code : ''
  const lines = code.split('\n')
  const insertions = (rec.record === 'kit' && rec.composition ? rec.composition.insertions : rec.insertions) || []
  const loopOf = loopOfLine(code)
  const lineOf = createStepLines(code, insertions)
  const notes = new Map((rec.record === 'kit' && rec.composition ? rec.composition.notes : rec.notes || []).map((n) => [n.afterLine, n.text]))
  const arrays = sceneArrays(rec.composition && rec.composition.scene)
  const replay = createReplay(env)
  const rows = []
  const findings = []
  const perIns = new Map()
  for (let k = 1; k <= replay.total; k++) {
    const f = env.frames[k - 1]
    const names = frameNames(f)
    const line = Number.isInteger(f.line) ? f.line : null
    const shown = line === null ? null : lineOf(line, names)
    const st = replay.at(k)
    const vals = names.map((n) => {
      const v = st.values.get(n)
      return v ? `${n}=${clip(v.value)}` : n
    })
    const text = shown ? (lines[shown - 1] || '').trim() : ''
    rows.push({ k, line, shown, text, vals, note: line !== null ? notes.get(line) || '' : '' })
    if (line !== null) { const i = insertionOf(insertions, line, names); if (i >= 0) perIns.set(i, (perIns.get(i) || 0) + 1) }
    if (line !== null && shown !== line) findings.push({ kind: 'line', k, msg: `${k}단계: 기록 자리는 ${line}번 줄이지만 기록한 값(${names.join(', ')})을 쓴 줄은 ${shown}번 줄이다` })
    if (text && arrays.size) {
      for (const m of text.matchAll(/([A-Za-z_]\w*)\s*\[([^\]]+)\]/g)) {
        const a = arrays.get(m[1])
        if (a && !a.marked) findings.push({ kind: 'pointer', k, msg: `${k}단계: ${shown}번 줄이 ${m[1]}[${m[2].trim()}] 를 읽지만 ${m[1]} 줄(${a.line})에 pointers, cuts, marks 가 없다` })
      }
    }
  }
  if (loopOf) {
    const groups = new Map()
    insertions.forEach((x, i) => {
      const loop = x && Number.isInteger(x.afterLine) ? loopOf(x.afterLine) : 0
      if (!loop || !/^\s*__t\.rec\(/.test(String(x.call))) return
      if (!groups.has(loop)) groups.set(loop, [])
      groups.get(loop).push(i)
    })
    for (const [loop, list] of groups) {
      const top = Math.max(...list.map((i) => perIns.get(i) || 0))
      // 반복 본문에서 가장 앞에 있는 기록 호출: 이것이 빠지면 바퀴의 시작 단계가 없다
      const first = list.reduce((a, b) => (insertions[b].afterLine < insertions[a].afterLine ? b : a), list[0])
      for (const i of list) {
        const c = perIns.get(i) || 0
        if (c >= top) continue
        const head = `${insertions[i].afterLine}번 줄 뒤의 \`${insertions[i].call}\` 는 ${c}번 기록됐지만 같은 반복문(${loop}번 줄)의 다른 기록은 ${top}번 나왔다.`
        if (c === 0) findings.push({ kind: 'dead', k: null, msg: `${head} 한 번도 프레임을 내지 않았다. 기록 자리가 break, continue, return 뒤라 실행되지 않거나 값이 처음부터 같다` })
        else if (i === first) findings.push({ kind: 'skip', k: null, msg: `${head} 반복 한 바퀴의 첫 기록이라, 값이 직전 바퀴와 같으면 그 바퀴의 시작 단계가 없다(질의 번호처럼 바퀴마다 바뀌는 값을 함께 기록해야 한다)` })
        else findings.push({ kind: 'same', k: null, msg: `${head} 값이 직전과 같아 프레임을 내지 않은 것으로 보인다(조건문 안의 기록이면 정상)` })
      }
    }
  }
  const still = invisibleSteps(rec, env)
  if (still.length) findings.push({ kind: 'invisible', k: still[0], msg: `${replay.total}단계 중 ${still.length}단계는 장면이 직전 단계와 같다(${still.slice(0, 12).join(', ')}${still.length > 12 ? ', ...' : ''}단계)` })
  // 같은 점검이 여러 단계에서 나오면 첫 단계만 남긴다
  const seen = new Set()
  const uniq = findings.filter((x) => {
    const key = x.kind === 'pointer' ? x.msg.replace(/^\d+단계: /, '') : x.msg
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const sample = env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : sampleNo
  return { sample, rows, findings: uniq }
}

function stepsMd(rec, results) {
  const p = rec.problem || {}
  const out = [`# 실행 기록 단계 표`, '', `- 문제: ${p.site || ''} ${p.number || ''} ${p.title || ''} (해시 ${String(rec.hash || '').slice(0, 12)})`.trim(), `- 기록 방식 ${rec.record}, 저장 ${rec.savedAt}, 버전 ${JSON.stringify(rec.versions || {})}`]
  if (rec.composition && Array.isArray(rec.composition.scene)) out.push('', '구성 줄:', '', ...rec.composition.scene.map((l) => `- \`${l}\``))
  const ins = rec.record === 'kit' && rec.composition ? rec.composition.insertions : rec.insertions
  if (Array.isArray(ins) && ins.length) out.push('', '기록 호출:', '', ...ins.map((x) => `- ${x.afterLine}번 줄 뒤: \`${x.call}\``))
  for (const r of results) {
    const ex = (p.samples || [])[r.sample]
    out.push('', `## 예제 ${r.sample + 1} (${r.rows.length}단계)`)
    if (ex) out.push('', '입력:', '', '```', String(ex.input).trimEnd(), '```', '', `기대 출력: \`${String(ex.output).trim().replace(/\n/g, ' / ')}\``)
    out.push('', '| 단계 | 기록 줄 | 보일 줄 | 코드 | 바뀐 값 | 설명 |', '|---|---|---|---|---|---|')
    for (const x of r.rows) out.push(`| ${x.k} | ${x.line ?? ''} | ${x.shown ?? ''} | \`${cell(x.text)}\` | ${cell(x.vals.join(', '))} | ${cell(x.note)} |`)
    out.push('', '점검:', '')
    if (!r.findings.length) out.push('- 걸린 것 없음')
    for (const f of r.findings) out.push(`- [${f.kind}] ${f.msg}`)
  }
  return `${out.join('\n')}\n`
}

function findFfmpeg() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  if (process.env.FFMPEG_DIR && existsSync(path.join(process.env.FFMPEG_DIR, exe))) return path.join(process.env.FFMPEG_DIR, exe)
  if (spawnSync('ffmpeg', ['-version']).status === 0) return 'ffmpeg'
  const pkgs = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages')
  if (existsSync(pkgs)) {
    for (const d of readdirSync(pkgs).filter((n) => n.startsWith('Gyan.FFmpeg'))) {
      for (const sub of readdirSync(path.join(pkgs, d))) {
        const f = path.join(pkgs, d, sub, 'bin', exe)
        if (existsSync(f)) return f
      }
    }
  }
  return null
}

/* 단계 PNG 를 4열 시트로. 칸마다 단계 번호를 적는다 */
function sheet(ffmpeg, dir, name, count) {
  if (!ffmpeg || !count) return null
  const cols = 4
  const rows = Math.ceil(count / cols)
  const label = `drawtext=fontfile='${FONT}':text='step %{eif\\:n\\:d}':x=8:y=8:fontsize=26:fontcolor=yellow:box=1:boxcolor=black@0.6`
  const file = path.join(dir, `${name}-sheet.jpg`)
  const r = spawnSync(ffmpeg, ['-y', '-v', 'error', '-framerate', '1', '-i', path.join(dir, `${name}-%03d.png`), '-vf', `scale=640:-1,${label},tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '3', file], { encoding: 'utf8' })
  return r.status === 0 ? file : null
}

async function render(o, rec, envs, outDir) {
  const { createServer } = await import('vite')
  const { chromium } = await import('playwright')
  const vite = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.js'), logLevel: 'warn', clearScreen: false, server: { host: 'localhost', port: o.port, strictPort: true, hmr: false } })
  await vite.listen()
  const gpu = o.gpu ? { channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } : {}
  const browser = await chromium.launch({ headless: true, ...gpu })
  const ffmpeg = findFfmpeg()
  const made = []
  try {
    const page = await browser.newPage({ viewport: { width: o.W + 40, height: o.H + 40 }, deviceScaleFactor: 1.5 })
    await page.exposeFunction('agmShot', async (id) => `data:image/png;base64,${(await page.locator(`#${id}`).screenshot()).toString('base64')}`)
    page.on('pageerror', (e) => console.error(`[page] ${e.message}`))
    const open = async () => {
      await page.goto(`http://localhost:${o.port}/eval/replay.html`, { timeout: 180000 })
      await page.waitForFunction(() => window.__agmReplay && window.__agmReplay.drawRecord, null, { timeout: 60000 })
    }
    await open()
    const input = { record: rec.record, composition: rec.composition }
    for (const { env, sample } of envs) {
      const dir = path.join(outDir, `sample-${sample + 1}`)
      mkdirSync(dir, { recursive: true })
      const heads = Array.from({ length: env.frames.length + 1 }, (_, i) => i)
      for (const name of o.renderers) {
        const chunk = name.startsWith('stage') ? STAGE_CHUNK : heads.length
        let n = 0
        for (let i = 0; i < heads.length; i += chunk) {
          if (i > 0 && name.startsWith('stage')) await open()
          const part = heads.slice(i, i + chunk)
          const res = await page.evaluate(([j]) => window.__agmReplay.drawRecord(j), [{ envelope: env, input, renderers: [name], heads: part, W: o.W, H: o.H }])
          const list = res.images[name]
          if (!Array.isArray(list)) { console.log(`  sample ${sample + 1} ${name}: ${JSON.stringify(list)}`); break }
          for (const im of list) {
            if (!im.png) { console.log(`  sample ${sample + 1} ${name} step ${im.head}: ${im.error || 'no image'}`); continue }
            writeFileSync(path.join(dir, `${name}-${String(im.head).padStart(3, '0')}.png`), Buffer.from(im.png.split(',')[1], 'base64'))
            n++
          }
        }
        const sh = n === heads.length ? sheet(ffmpeg, dir, name, n) : null
        made.push(`- 예제 ${sample + 1} ${name}: 단계 그림 ${n}장${sh ? `, 시트 ${path.relative(outDir, sh)}` : ''}`)
        console.log(`  sample ${sample + 1} ${name}: ${n} image(s)${sh ? `, sheet ${sh}` : ''}`)
      }
    }
  } finally {
    await browser.close().catch(() => {})
    await vite.close().catch(() => {})
  }
  return made
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help || !o.file) {
    console.log('usage: node scripts/ai-record.mjs <record.json> [--case name] [--out dir] [--sample 0,1] [--render] [--renderers kit,stage] [--size 1280x720] [--gpu] [--port 5177]')
    return
  }
  const rec = readJson(o.file)
  if (rec.kind !== 'allgomath-ai-record') throw new Error(`${o.file} is not a saved AI Problem Lab record`)
  const all = (rec.envelopes || []).map((env, i) => ({ env, sample: env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : i }))
  const envs = o.samples ? all.filter((x) => o.samples.includes(x.sample)) : all
  const outDir = o.out || path.join(ROOT, 'eval', 'out', 'review', o.caseName || new Date().toISOString().slice(0, 10), 'record')
  mkdirSync(outDir, { recursive: true })
  const results = envs.map(({ env, sample }) => analyse(rec, env, sample))
  let md = stepsMd(rec, results)
  if (o.render) {
    const made = await render(o, rec, envs, outDir)
    md += `\n## 단계 그림\n\n${made.join('\n')}\n`
  }
  writeFileSync(path.join(outDir, 'steps.md'), md, 'utf8')
  for (const r of results) console.log(`sample ${r.sample + 1}: ${r.rows.length} step(s), ${r.findings.length} finding(s)${r.findings.length ? `: ${r.findings.map((f) => f.kind).join(', ')}` : ''}`)
  console.log(`steps: ${path.join(outDir, 'steps.md')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
