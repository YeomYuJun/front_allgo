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
import { createSceneModel, DEFAULT_W, DEFAULT_H } from '../packages/scenekit/render/model.js'
import { parseLine } from '../packages/scenekit/scene/compose.js'
import { instrument } from '../packages/scenekit/trace/insert.js'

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

/* 선언·대입 대상(식별자, 구조 분해 패턴)의 이름을 out 에 모은다 */
function targetNames(p, out) {
  if (!p) return
  if (p.type === 'Identifier') out.add(p.name)
  else if (p.type === 'VariableDeclaration') p.declarations.forEach((d) => targetNames(d.id, out))
  else if (p.type === 'ArrayPattern') p.elements.forEach((e) => targetNames(e, out))
  else if (p.type === 'ObjectPattern') p.properties.forEach((q) => targetNames(q.value || q.argument, out))
  else if (p.type === 'AssignmentExpression') targetNames(p.left, out)
  else if (p.type === 'UpdateExpression') targetNames(p.argument, out)
  else if (p.type === 'SequenceExpression') p.expressions.forEach((e) => targetNames(e, out))
  else if (p.type === 'AssignmentPattern') targetNames(p.left, out)
  else if (p.type === 'RestElement') targetNames(p.argument, out)
}

/*
 * 코드에서 읽는 것 { loopOf, counters }. 코드를 읽지 못하면 null.
 * loopOf(줄): 그 줄 뒤 자리를 품은 가장 안쪽 반복문의 시작 줄(반복 밖이거나 그 반복 안의 조건문 안이면 0).
 * counters: 반복 변수 이름(for 의 초기식과 증감식이 바꾸는 이름, for-in, for-of 의 왼쪽)
 */
function readCode(code) {
  let ast
  try { ast = parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, locations: true }) } catch { return null }
  const loops = []
  const conds = []
  const counters = new Set()
  const walk = (n) => {
    if (!n || typeof n.type !== 'string') return
    if (LOOPS.has(n.type)) loops.push({ start: n.loc.start.line, end: n.loc.end.line })
    if (n.type === 'ForStatement') { targetNames(n.init, counters); targetNames(n.update, counters) }
    if (n.type === 'ForInStatement' || n.type === 'ForOfStatement') targetNames(n.left, counters)
    if (n.type === 'IfStatement' || n.type === 'SwitchStatement' || n.type === 'ConditionalExpression') conds.push({ start: n.loc.start.line, end: n.loc.end.line })
    for (const k of Object.keys(n)) {
      if (k === 'loc') continue
      const v = n[k]
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v.type === 'string') walk(v)
    }
  }
  walk(ast)
  const loopOf = (line) => {
    let best = null
    for (const l of loops) if (l.start <= line && l.end > line && (!best || l.end - l.start < best.end - best.start)) best = l
    if (!best) return 0
    // 조건문 안의 기록은 반복마다 나오지 않는 것이 정상이다. 한 줄짜리 조건문(그 줄에서 끝남)은 기록 자리를 품지 않는다
    const inCond = conds.some((c) => c.start >= best.start && c.end <= best.end && c.start <= line && c.end > line)
    return inCond ? 0 : best.start
  }
  return { loopOf, counters }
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

/* 기록의 장면 읽기 { at(k), scale }. at(k) 는 단계 k 의 장면 노드 목록(그리지 못하면 null), scale 은 맞춤 배율. 모델을 만들지 못하면 null */
function scenesOf(rec, env) {
  const model = createSceneModel()
  const input = rec.record === 'kit' ? { record: 'kit', composition: rec.composition } : null
  try { model.prepare({ meta: env.meta || {}, frames: env.frames || [], input }) } catch { return null }
  let scale = 1
  try { scale = model.fitFor(DEFAULT_W, DEFAULT_H).s } catch { /* 맞춤을 계산하지 못하면 배율 1 로 본다 */ }
  return { at(k) { try { return model.sceneAt(k) } catch { return null } }, scale }
}

const lineNo = (key) => parseInt(key, 10)
// 노드 key 의 둘째 토막(cell, value, ptrname 등)과 그 뒤
const kindOf = (key) => String(key).split(':')[1] || ''
const restOf = (key) => String(key).split(':').slice(2).join(':')

/*
 * 아래 세 점검은 단계 0 부터 차례로 step(k, 그 단계의 장면 노드) 를 받고 끝에 done() 으로 결과를 낸다.
 * 긴 기록에서 모든 단계의 장면을 함께 들고 있지 않으려는 것이다.
 */

/* 장면이 직전 단계와 같은 단계 번호들. 노드의 key, 글자, 색, 자리, 높이로 비교한다 */
function invisibleSteps() {
  const sig = (nodes) => (nodes ? JSON.stringify(nodes.map((n) => [n.key, n.text, n.fill, n.stroke, n.tag, n.x, n.y, n.cx, n.cy, n.x1, n.y1, n.x2, n.y2, n.lift, n.points])) : null)
  const out = []
  let prev = null
  return {
    step(k, nodes) {
      const cur = sig(nodes)
      if (k > 0 && cur !== null && cur === prev) out.push(k)
      prev = cur
    },
    done: () => out,
  }
}

const NUM = /^-?\d+(\.\d+)?$/
const WORD = /^[A-Za-z]{1,20}$/
// 값이 아닌 글자를 내는 노드 종류: 그래프의 노드 번호와 입력 간선 가중치, 포인터 이름
const NOT_ANSWER = new Set(['label', 'node', 'weight', 'ptrname'])

/* 화면 글자 part 가 기대 출력 토큰 tok 과 같은가. 수는 값으로(소수는 1e-4 상대 오차), 낱말은 대소문자 무시 */
function sameToken(part, tok) {
  if (part === tok) return true
  if (NUM.test(tok)) {
    if (!NUM.test(part)) return false
    if (tok.includes('.') || part.includes('.')) return Math.abs(Number(part) - Number(tok)) <= 1e-4 * Math.max(1, Math.abs(Number(tok)))
    try { return BigInt(part) === BigInt(tok) } catch { return false }
  }
  return part.toLowerCase() === tok.toLowerCase()
}

/*
 * 정답 표시. 기대 출력의 마지막 토큰(수 또는 영문 낱말)이 마지막 장면의 값 글자에 있는가.
 * 값 글자: 출처(src)가 있는 노드의 글자. 그래프 노드 번호, 가중치, 포인터 이름, 반복 변수(counters)의 값은 뺀다.
 * 글자 배열로 그린 낱말은 같은 줄의 칸 글자를 이어 붙여 찾는다. 격자 출력처럼 마지막 토큰이 수·낱말이 아니면 판정하지 않는다(null).
 * 반환: null 또는 { tokens, found, last, ok }
 */
export function answerShown(expected, nodes, counters = new Set()) {
  const tokens = String(expected ?? '').trim().split(/\s+/).filter(Boolean)
  if (!tokens.length || !nodes) return null
  const last = tokens[tokens.length - 1]
  if (!NUM.test(last) && !WORD.test(last)) return null
  const parts = []
  const cells = new Map()
  for (const n of nodes) {
    if (!n.src || typeof n.text !== 'string') continue
    const kind = kindOf(n.key)
    if (NOT_ANSWER.has(kind)) continue
    if (kind === 'value' && counters.has(restOf(n.key))) continue
    parts.push(...n.text.split(/[\s,;:=()[\]{}'"]+/).filter(Boolean))
    if (kind === 'cell') {
      const i = lineNo(n.key)
      cells.set(i, (cells.get(i) || '') + n.text)
    }
  }
  const joined = [...cells.values()]
  const has = (tok) => parts.some((p) => sameToken(p, tok)) || (WORD.test(tok) && tok.length >= 2 && joined.some((j) => j.includes(tok)))
  const uniq = [...new Set(tokens)].filter((t) => NUM.test(t) || WORD.test(t))
  return { tokens: uniq.length, found: uniq.filter(has).length, last, ok: has(last) }
}

// 현재 표시(active)가 이만큼 이상의 칸에 쌓이고, 표시된 칸 중 이 비율 이하만 표시가 풀렸으면 누적으로 본다
const ACTIVE_MIN = 3, ACTIVE_LEFT_MAX = 0.2

/* 현재 표시 누적. 줄마다 active 표시가 붙은 노드를 단계별로 따라가, 표시가 풀리지 않고 늘기만 한 줄을 돌려준다 [{ line, first, peak }] */
function activePiles() {
  const acc = new Map()
  return {
    step(k, nodes) {
      const now = new Map()
      for (const n of nodes || []) {
        if (n.tag !== 'active') continue
        const i = lineNo(n.key)
        if (!now.has(i)) now.set(i, new Set())
        now.get(i).add(n.key)
      }
      for (const i of new Set([...acc.keys(), ...now.keys()])) {
        const a = acc.get(i) || { prev: new Set(), ever: new Set(), left: new Set(), peak: 0, first: null }
        const cur = now.get(i) || new Set()
        for (const key of a.prev) if (!cur.has(key)) a.left.add(key)
        for (const key of cur) a.ever.add(key)
        if (cur.size >= 2 && a.first === null) a.first = k
        a.peak = Math.max(a.peak, cur.size)
        a.prev = cur
        acc.set(i, a)
      }
    },
    done: () => [...acc].filter(([, a]) => a.peak >= ACTIVE_MIN && a.left.size / a.ever.size <= ACTIVE_LEFT_MAX).map(([line, a]) => ({ line, first: a.first, peak: a.peak })),
  }
}

/*
 * 포인터 잔류. 포인터 이름과 같은 이름의 변수 값이 함께 화면에 있을 때, 포인터가 그대로인 동안 변수가 두 번 이상 바뀐 단계.
 * 포인터 자리와 변수 값의 차이(i - 1 같은 보정)는 보지 않고 바뀐 횟수만 센다. verbs 기록은 같은 자리에 다시 찍은 pointer 호출도 갱신으로 센다.
 * 반환: [{ name, steps: [단계...] }]
 */
function stalePointers(frames) {
  const st = new Map()
  const out = new Map()
  return {
    step(k, nodes) {
      if (k < 1) return
      const ptr = new Map(), val = new Map()
      for (const n of nodes || []) {
        const kind = kindOf(n.key)
        if (kind === 'ptrname' && n.src) ptr.set(restOf(n.key), JSON.stringify([lineNo(n.key), n.src.at]))
        else if (kind === 'value' && typeof n.text === 'string' && !val.has(restOf(n.key))) val.set(restOf(n.key), n.text)
      }
      const reset = new Set(opsOf(frames[k - 1]).filter((o) => typeof o.op === 'string' && o.op.endsWith('.pointer') && o.args).map((o) => String(o.args.name)))
      for (const [name, pos] of ptr) {
        if (!val.has(name)) { st.delete(name); continue }
        const s = st.get(name)
        if (!s || s.pos !== pos || reset.has(name)) { st.set(name, { pos, val: val.get(name), changes: 0 }); continue }
        if (s.val !== val.get(name)) { s.val = val.get(name); s.changes++ }
        if (s.changes >= 2) { if (!out.has(name)) out.set(name, []); out.get(name).push(k) }
      }
      for (const name of [...st.keys()]) if (!ptr.has(name)) st.delete(name)
    },
    done: () => [...out].map(([name, steps]) => ({ name, steps })),
  }
}

// 맞춤 배율을 곱한 값 칸의 폭이 이 값(기준 캔버스 800x480 의 px)보다 좁으면 글자를 읽을 수 없다고 본다
const CRAMPED_W = 12

/* 값 칸이 너무 좁은 줄 [{ line, cells, w }]. 마지막 장면에서 본다 */
function crampedLines(nodes, scale) {
  const by = new Map()
  for (const n of nodes || []) {
    if (n.kind !== 'rect' || kindOf(n.key) !== 'cell' || typeof n.text !== 'string' || !n.text || !(n.w > 0)) continue
    const w = n.w * scale
    if (w >= CRAMPED_W) continue
    const i = lineNo(n.key)
    const e = by.get(i) || { line: i, cells: 0, w }
    e.cells++; e.w = Math.min(e.w, w)
    by.set(i, e)
  }
  return [...by.values()]
}

/* 구성 줄마다 주 값의 이름과 포인터가 읽는 이름 [{ arg, pointers: [{ name, at }] }]. 포인터가 없는 줄은 뺀다 */
function scenePointers(scene) {
  const out = []
  for (const text of Array.isArray(scene) ? scene : []) {
    let p
    try { p = parseLine(text) } catch { continue }
    const base = (v) => (typeof v === 'string' ? v.split(/[.[]/)[0] : null)
    const pointers = (Array.isArray(p.opts.pointers) ? p.opts.pointers : []).map((q) => ({ name: q && q.name, at: base(q && q.at) })).filter((q) => q.at)
    if (base(p.arg) && pointers.length) out.push({ arg: base(p.arg), pointers })
  }
  return out
}

/* verbs 기록의 배열 뷰: 코드의 배열 이름 -> { id, marked }. 이름은 뷰 id, 계획의 bind, sync 와 set 호출이 넘기는 배열 이름이다 */
function verbArrays(rec, env) {
  const out = new Map()
  const views = ((env.meta && env.meta.views) || []).filter((v) => v && (v.type === 'array1d' || v.type === 'array2d'))
  if (!views.length) return out
  const marked = new Set()
  for (const f of env.frames || []) for (const o of opsOf(f)) if (o.args && typeof o.op === 'string' && /\.(pointer|mark|swap)$/.test(o.op)) marked.add(o.args.v)
  for (const v of views) {
    const names = new Set([v.id])
    const pv = ((rec.plan && rec.plan.views) || []).find((x) => x && x.id === v.id)
    if (pv && typeof pv.bind === 'string') names.add(pv.bind.split(/[.[]/)[0])
    for (const x of rec.insertions || []) {
      const m = new RegExp(`^\\s*__t\\.(?:sync\\(\\s*'${v.id}'\\s*,|set\\(\\s*'${v.id}'\\s*,[^,]+(?:,[^,\\]]+\\])?,)\\s*([A-Za-z_$][\\w$]*)`).exec(String(x && x.call))
      if (m) names.add(m[1])
    }
    for (const n of names) if (!out.has(n)) out.set(n, { id: v.id, marked: marked.has(v.id) })
  }
  return out
}

/*
 * 예제 하나의 단계 표와 점검 결과.
 * 점검:
 * - line: 기록 자리와 그 단계가 기록한 값을 쓴 줄이 다르다(화면은 쓴 줄을 보인다)
 * - dead, skip, same: 같은 반복문 안의 다른 기록 호출보다 프레임이 적게 나온 조건문 밖의 rec 호출. dead 는 한 번도 프레임을 내지 않음,
 *   skip 은 반복 본문의 첫 기록이라 바퀴의 시작 단계가 빠짐, same 은 그 밖(값이 직전과 같았음)
 *   verbs 기록은 기록 자리(줄) 단위로 dead 만 본다: 반복문 안 조건문 밖의 자리가 프레임을 한 번도 내지 않았다
 * - invisible: 그 단계의 장면이 직전 단계와 같다(단계 번호만 넘어가고 그려진 것은 바뀌지 않는다)
 * - pointer: 단계의 코드 줄이 배열 칸을 읽는데(a[k]) 그 배열 줄에 포인터·경계·표시가 없다. verbs 기록은 그 배열의 뷰에 pointer, mark, swap 이 한 번도 없다
 * - answer: 그 예제의 기대 출력의 마지막 토큰이 마지막 장면의 값 글자에 없다(answerShown)
 * - stale: 포인터가 그대로인 동안 같은 이름의 변수가 두 번 이상 바뀌었다(stalePointers)
 * - lag: 키트 기록에서 배열의 길이가 바뀐 단계인데 그 배열의 포인터가 읽는 이름을 그 기록 호출이 다시 기록하지 않았다
 * - active: 현재 표시(active)가 풀리지 않고 3칸 이상으로 늘었다(activePiles)
 * - cramped: 마지막 장면에서 값 칸의 폭이 CRAMPED_W 보다 좁다
 * opts.samples: 문제의 예제 목록(없으면 rec.problem.samples). answer 가 쓴다
 * 반환의 answer 는 answerShown 결과({ tokens, found, last, ok })이고, 판정하지 않았으면(장면 없음, 예제 없음, 마지막 토큰이 수·영문 낱말이 아님) null 이다
 */
export function analyse(rec, env, sampleNo, opts = {}) {
  const code = rec.vizSolution ? rec.vizSolution.code : rec.solution ? rec.solution.code : ''
  const lines = code.split('\n')
  const kit = rec.record === 'kit'
  const insertions = (kit && rec.composition ? rec.composition.insertions : rec.insertions) || []
  const info = readCode(code)
  const loopOf = info && info.loopOf
  const lineOf = createStepLines(code, insertions)
  const notes = new Map((kit && rec.composition ? rec.composition.notes : rec.notes || []).map((n) => [n.afterLine, n.text]))
  const arrays = kit ? sceneArrays(rec.composition && rec.composition.scene) : verbArrays(rec, env)
  const ptrLines = kit ? scenePointers(rec.composition && rec.composition.scene) : []
  const sample = env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : sampleNo
  const replay = createReplay(env)
  const rows = []
  const findings = []
  const perIns = new Map()
  const perSite = new Map()
  const lens = new Map()
  const lagged = new Map()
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
    const made = line !== null ? insertionOf(insertions, line, names) : -1
    if (made >= 0) perIns.set(made, (perIns.get(made) || 0) + 1)
    if (line !== null) perSite.set(line, (perSite.get(line) || 0) + 1)
    if (line !== null && shown !== line) findings.push({ kind: 'line', k, msg: `${k}단계: 기록 자리는 ${line}번 줄이지만 기록한 값(${names.join(', ')})을 쓴 줄은 ${shown}번 줄이다` })
    if (text && arrays.size) {
      for (const m of text.matchAll(/([A-Za-z_]\w*)\s*\[([^\]]+)\](?!\s*(?:=(?!=)|\[))/g)) {
        const a = arrays.get(m[1])
        if (!a || a.marked) continue
        const where = kit ? `${m[1]} 줄(${a.line})에 pointers, cuts, marks 가 없다` : `뷰 '${a.id}' 에 pointer, mark, swap 기록이 한 번도 없다`
        findings.push({ kind: 'pointer', k, msg: `${k}단계: ${shown}번 줄이 ${m[1]}[${m[2].trim()}] 를 읽지만 ${where}` })
      }
    }
    // 배열의 길이가 바뀐 단계에서 그 배열의 포인터가 읽는 이름을 이 기록 호출이 다시 기록하지 않았으면 포인터가 옛 자리를 가리킨다
    for (const pl of ptrLines) {
      const v = st.values.get(pl.arg)
      const len = v && Array.isArray(v.value) ? v.value.length : null
      const before = lens.get(pl.arg)
      lens.set(pl.arg, len)
      if (len === null || before == null || before === len || made < 0) continue
      const call = String(insertions[made].call)
      for (const q of pl.pointers) {
        if (new RegExp(`(^|[^\\w$.])${q.at}\\s*[,:}]`).test(call) || !st.values.has(q.at)) continue
        const key = `${pl.arg}:${q.name}`
        if (!lagged.has(key)) lagged.set(key, { arg: pl.arg, name: q.name, at: q.at, steps: [] })
        lagged.get(key).steps.push(k)
      }
    }
  }
  // 기록 자리가 같은 블록의 break, continue, return, throw 뒤면 실행되지 않는다(삽입 검사의 UNREACHABLE 과 같은 판정)
  const unreachable = new Set()
  for (const line of new Set(insertions.filter((x) => x && Number.isInteger(x.afterLine)).map((x) => x.afterLine))) {
    let v = null
    try { v = instrument(code, { insertions: [{ afterLine: line, call: '__t.begin()' }] }).violations.find((x) => x.code === 'UNREACHABLE') } catch { v = null }
    if (!v) continue
    unreachable.add(line)
    const calls = insertions.filter((x) => x && x.afterLine === line).map((x) => String(x.call))
    findings.push({ kind: 'dead', k: null, msg: `${line}번 줄 뒤의 기록(\`${calls.join('; ')}\`)은 실행되지 않는다. 그 자리가 같은 블록의 break, continue, return, throw 뒤다` })
  }
  for (const g of lagged.values()) findings.push({ kind: 'lag', k: g.steps[0], msg: `배열 ${g.arg} 의 길이가 바뀐 ${g.steps.length}개 단계에서 포인터 '${g.name}'(읽는 값 ${g.at})의 값을 다시 기록하지 않아, 포인터가 바뀌기 전 배열의 자리를 가리킨다(${g.steps.slice(0, 12).join(', ')}${g.steps.length > 12 ? ', ...' : ''}단계)` })
  if (loopOf && !kit) {
    // verbs 기록: 기록 자리(줄)마다 프레임 수를 세어, 반복문 안 조건문 밖의 자리가 한 번도 나오지 않았으면 dead.
    // 뷰 선언, 묶음 표시, sync 는 세지 않는다(sync 는 달라진 칸만 프레임을 내므로 0번이어도 실행되지 않았다는 근거가 아니다)
    const sites = new Map()
    for (const x of insertions) {
      const m = x && Number.isInteger(x.afterLine) ? /^\s*__t\.(\w+)\(/.exec(String(x.call)) : null
      if (!m || m[1] === 'view' || m[1] === 'begin' || m[1] === 'end' || m[1] === 'sync' || unreachable.has(x.afterLine)) continue
      if (!sites.has(x.afterLine)) sites.set(x.afterLine, [])
      sites.get(x.afterLine).push(String(x.call))
    }
    const groups = new Map()
    for (const line of sites.keys()) {
      const loop = loopOf(line)
      if (!loop) continue
      if (!groups.has(loop)) groups.set(loop, [])
      groups.get(loop).push(line)
    }
    for (const [loop, list] of groups) {
      const top = Math.max(...list.map((l) => perSite.get(l) || 0))
      for (const l of list) {
        if ((perSite.get(l) || 0) > 0 || !top) continue
        findings.push({ kind: 'dead', k: null, msg: `${l}번 줄 뒤의 기록(\`${sites.get(l).join('; ')}\`)은 한 번도 프레임을 내지 않았지만 같은 반복문(${loop}번 줄)의 다른 기록 자리는 ${top}번 나왔다. 기록 자리가 break, continue, return 뒤라 실행되지 않거나 값이 처음부터 같다` })
      }
    }
  }
  if (loopOf && kit) {
    const groups = new Map()
    insertions.forEach((x, i) => {
      const loop = x && Number.isInteger(x.afterLine) ? loopOf(x.afterLine) : 0
      if (!loop || !/^\s*__t\.rec\(/.test(String(x.call)) || unreachable.has(x.afterLine)) return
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
  const drawn = scenesOf(rec, env)
  let ans = null
  if (drawn) {
    const watch = { still: invisibleSteps(), stale: stalePointers(env.frames), piles: activePiles() }
    let last = null
    for (let k = 0; k <= replay.total; k++) {
      last = drawn.at(k)
      for (const w of Object.values(watch)) w.step(k, last)
    }
    const { scale } = drawn
    const list = (steps) => `${steps.slice(0, 12).join(', ')}${steps.length > 12 ? ', ...' : ''}단계`
    const still = watch.still.done()
    if (still.length) findings.push({ kind: 'invisible', k: still[0], msg: `${replay.total}단계 중 ${still.length}단계는 장면이 직전 단계와 같다(${list(still)})` })
    const samples = opts.samples || (rec.problem && rec.problem.samples) || []
    ans = samples[sample] && replay.total ? answerShown(samples[sample].output, last, info ? info.counters : new Set()) : null
    if (ans && !ans.ok) findings.push({ kind: 'answer', k: replay.total, msg: `마지막 단계의 장면에 기대 출력의 마지막 값 \`${ans.last}\` 가 없다(기대 출력의 값 ${ans.tokens}개 중 ${ans.found}개만 보인다. 반복 변수, 그래프 노드 번호, 가중치는 세지 않는다)` })
    for (const s of watch.stale.done()) findings.push({ kind: 'stale', k: s.steps[0], msg: `포인터 '${s.name}' 의 자리는 그대로인데 같은 이름의 변수 값은 두 번 이상 바뀐 단계가 ${s.steps.length}개다(${list(s.steps)}). 포인터가 지금 값이 아닌 자리를 가리킨다` })
    for (const a of watch.piles.done()) findings.push({ kind: 'active', k: a.first, msg: `${a.line + 1}번째 줄의 현재 표시(active)가 풀리지 않고 ${a.peak}칸까지 늘었다(${a.first}단계부터 2칸 이상). 지금 칸을 구별할 수 없다` })
    for (const c of crampedLines(last, scale)) findings.push({ kind: 'cramped', k: replay.total, msg: `${c.line + 1}번째 줄의 값 ${c.cells}칸은 폭이 ${c.w.toFixed(1)}px(기준 캔버스 ${DEFAULT_W}x${DEFAULT_H})라 글자를 읽을 수 없다(하한 ${CRAMPED_W}px)` })
  }
  // 같은 점검이 여러 단계에서 나오면 첫 단계만 남긴다
  const seen = new Set()
  const uniq = findings.filter((x) => {
    const key = x.kind === 'pointer' ? x.msg.replace(/^\d+단계: /, '') : x.msg
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { sample, rows, findings: uniq, answer: ans }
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
