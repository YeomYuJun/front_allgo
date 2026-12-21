// 재생 품질 점검: 답 표시, 실행되지 않는 기록, 포인터 잔류, 기록 위치(삽입 검사의 placement).
// 게이트 C·키트 게이트가 수정 요청 조건으로 쓰고, 평가 도구(scripts/*.mjs)가 같은 함수로 재생 품질을 판정한다.
// 그래서 이 파일은 ?raw, import.meta, @allgomath 별칭을 쓰지 않는다(plain Node 에서 import 된다).
// 켜고 끄는 설정은 resolveReplayGates. 기본은 끔이다.

import { parse } from 'acorn'
import { createSceneModel } from '../../../packages/scenekit/render/model.js'
import { createReplay } from '../../../packages/scenekit/trace/replay.js'

// 점검 이름(설정 값) -> 게이트 검사 이름(서버 signals 의 고정 이름).
// place 는 삽입 검사(packages/scenekit/trace/insert.js 의 instrument)가 낸 placement.violations(REC_MISPLACED, WRITE_UNRECORDED)를 쓴다
export const REPLAY_CHECKS = { answer: 'answerShown', dead: 'deadRecord', stale: 'stalePointer', place: 'recordPlacement' }
export const REPLAY_CHECK_NAMES = Object.keys(REPLAY_CHECKS)
// 기대 출력이 이 토큰 수를 넘으면 답 표시를 판정하지 않는다
export const ANSWER_MAX_TOKENS = 20
// 위반 문장에 적는 단계 번호 수
const STEP_LIST = 12

let override = null

/* 평가 하네스가 설정을 정한다. null 이면 덮어쓰기를 지운다 */
export function setReplayGates(v) {
  override = v == null ? null : v
}

/* 설정 값(off, all, 쉼표 목록 answer,dead,stale,place, 또는 배열)을 켠 점검 이름 배열로. 모르는 이름은 버린다. 읽지 못하면 null */
export function parseReplayGates(v) {
  if (v == null) return null
  if (Array.isArray(v)) return REPLAY_CHECK_NAMES.filter((n) => v.includes(n))
  const s = String(v).trim().toLowerCase()
  if (!s) return null
  if (s === 'off' || s === 'none') return []
  if (s === 'all' || s === 'on') return [...REPLAY_CHECK_NAMES]
  const list = s.split(/[\s,]+/).filter(Boolean)
  const known = REPLAY_CHECK_NAMES.filter((n) => list.includes(n))
  return known.length ? known : null
}

/* 켠 점검 이름 배열. 명시값, 하네스 덮어쓰기, 개발 서버 주소의 ?gates=, VITE_AI_REPLAY_GATES 순. 읽지 못하면 다음 것을 보고, 모두 없으면 [] */
export function resolveReplayGates({ explicit = null, search = '', envValue = null, dev = false } = {}) {
  const a = parseReplayGates(explicit)
  if (a) return a
  const b = parseReplayGates(override)
  if (b) return b
  if (dev && search) {
    const c = parseReplayGates(new URLSearchParams(search).get('gates'))
    if (c) return c
  }
  return parseReplayGates(envValue) || []
}

// ---------- 코드와 프레임 읽기 ----------

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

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
export function readCode(code) {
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

const lineNo = (key) => parseInt(key, 10)
// 노드 key 의 둘째 토막(cell, value, ptrname 등)과 그 뒤
const kindOf = (key) => String(key).split(':')[1] || ''
const restOf = (key) => String(key).split(':').slice(2).join(':')
const steps = (list) => `${list.slice(0, STEP_LIST).join(', ')}${list.length > STEP_LIST ? ', ...' : ''}`

// ---------- 답 표시 ----------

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
 * 정답 표시. 기대 출력의 마지막 토큰(수 또는 영문 낱말)이 장면의 값 글자에 있는가.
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

/*
 * 게이트의 답 표시 판정. 단계 0 부터 step(k, 노드) 를 받고 done(total) 으로 결과를 낸다.
 * - 기대 출력이 ANSWER_MAX_TOKENS 토큰을 넘으면 판정하지 않는다(null).
 * - 한 줄 출력: 마지막 단계의 장면에 마지막 토큰이 있어야 한다(answerShown).
 * - 두 줄 이상(테스트·질의마다 한 줄): 줄마다 그 줄의 마지막 토큰이 어느 단계의 장면에든 한 번 보여야 한다.
 *   테스트를 차례로 도는 풀이는 마지막 장면에 마지막 테스트의 상태만 남으므로 마지막 장면만 보면 앞 테스트의 답을 볼 수 없다.
 *   수·낱말이 아닌 줄(격자 출력 등)은 빼고, 남는 줄이 없으면 판정하지 않는다.
 * done 반환: null 또는 { ok, missing: [토큰...], lines }
 */
export function answerCheck(expected, counters = new Set()) {
  const text = String(expected ?? '').trim()
  const tokens = text.split(/\s+/).filter(Boolean)
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const skip = !tokens.length || tokens.length > ANSWER_MAX_TOKENS
  const multi = lines.length >= 2
  const seen = lines.map(() => false)
  const judged = lines.map(() => false)
  let last = null
  return {
    step(k, nodes) {
      if (skip) return
      last = nodes
      if (!multi) return
      lines.forEach((l, i) => {
        if (seen[i]) return
        const a = answerShown(l, nodes, counters)
        if (!a) return
        judged[i] = true
        if (a.ok) seen[i] = true
      })
    },
    done() {
      if (skip) return null
      if (!multi) {
        const a = answerShown(text, last, counters)
        return a ? { ok: a.ok, missing: a.ok ? [] : [a.last], lines: 1 } : null
      }
      const idx = lines.map((_, i) => i).filter((i) => judged[i])
      if (!idx.length) return null
      const missing = idx.filter((i) => !seen[i]).map((i) => lines[i].split(/\s+/).pop())
      return { ok: !missing.length, missing, lines: idx.length }
    },
  }
}

// ---------- 포인터 잔류 ----------

/*
 * 포인터 잔류. 포인터 이름과 같은 이름의 변수 값이 함께 화면에 있을 때, 포인터가 그대로인 동안 변수가 두 번 이상 바뀐 단계.
 * 포인터 자리와 변수 값의 차이(i - 1 같은 보정)는 보지 않고 바뀐 횟수만 센다. verbs 기록에 같은 자리에 다시 찍은 pointer 프레임이 있으면 갱신으로 센다.
 * 트레이서는 같은 기록 자리의 두 번째부터는 같은 자리 pointer 호출의 프레임을 내지 않으므로(state.js 의 isNoOp), 그런 프레임은 그 자리의 첫 호출이거나 옛 기록에만 있다.
 * 단계 0 부터 step(k, 노드) 를 받는다. done 반환: [{ name, steps: [단계...] }]
 */
export function stalePointers(frames) {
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
    done: () => [...out].map(([name, list]) => ({ name, steps: list })),
  }
}

// ---------- 실행되지 않는 기록 ----------

/*
 * 실행되지 않는 기록. 같은 반복문 안이고 조건문 밖인 기록 자리 중, 다른 기록 자리는 프레임을 냈는데 자기는 모든 봉투에서 한 번도 내지 않은 것.
 * verbs(kit 거짓): 기록 자리(줄) 단위. 뷰 선언, 묶음 표시, sync 는 세지 않는다(sync 는 달라진 칸만 프레임을 내므로 0번이어도 실행되지 않았다는 근거가 아니다).
 * kit: rec 호출 단위.
 * 예제에서 타지 않는 조건 분기 안의 기록, 반복 밖의 기록은 보지 않는다. break, continue, return 뒤의 자리(UNREACHABLE)는 삽입 검사가 이미 거절하므로 따로 내지 않는다.
 * 봉투 하나를 넘기면 scripts/ai-record.mjs 의 dead 점검과 같은 판정이다.
 * 반환: [{ line, calls, loop, top }]. 코드를 읽지 못하면 []
 */
export function deadSites({ code, insertions, envelopes, kit = false }) {
  const info = readCode(String(code || ''))
  if (!info) return []
  const list = Array.isArray(insertions) ? insertions : []
  const perSite = new Map()
  const perIns = new Map()
  for (const env of envelopes || []) {
    for (const f of (env && env.frames) || []) {
      const line = Number.isInteger(f.line) ? f.line : null
      if (line === null) continue
      perSite.set(line, (perSite.get(line) || 0) + 1)
      const made = insertionOf(list, line, frameNames(f))
      if (made >= 0) perIns.set(made, (perIns.get(made) || 0) + 1)
    }
  }
  const out = []
  if (!kit) {
    const sites = new Map()
    for (const x of list) {
      const m = x && Number.isInteger(x.afterLine) ? /^\s*__t\.(\w+)\(/.exec(String(x.call)) : null
      if (!m || m[1] === 'view' || m[1] === 'begin' || m[1] === 'end' || m[1] === 'sync') continue
      if (!sites.has(x.afterLine)) sites.set(x.afterLine, [])
      sites.get(x.afterLine).push(String(x.call))
    }
    const groups = new Map()
    for (const line of sites.keys()) {
      const loop = info.loopOf(line)
      if (!loop) continue
      if (!groups.has(loop)) groups.set(loop, [])
      groups.get(loop).push(line)
    }
    for (const [loop, lines] of groups) {
      const top = Math.max(...lines.map((l) => perSite.get(l) || 0))
      for (const l of lines) if (top && !(perSite.get(l) || 0)) out.push({ line: l, calls: sites.get(l), loop, top })
    }
    return out
  }
  const groups = new Map()
  list.forEach((x, i) => {
    const loop = x && Number.isInteger(x.afterLine) ? info.loopOf(x.afterLine) : 0
    if (!loop || !/^\s*__t\.rec\(/.test(String(x.call))) return
    if (!groups.has(loop)) groups.set(loop, [])
    groups.get(loop).push(i)
  })
  for (const [loop, idx] of groups) {
    const top = Math.max(...idx.map((i) => perIns.get(i) || 0))
    for (const i of idx) if (top && !(perIns.get(i) || 0)) out.push({ line: list[i].afterLine, calls: [String(list[i].call)], loop, top })
  }
  return out
}

// ---------- 게이트에서 한 번에 ----------

/*
 * 켠 점검(checks: REPLAY_CHECK_NAMES 의 부분 배열)을 돌려 게이트 검사 항목과 위반을 낸다.
 * code: 계측 전 풀이 코드. insertions: 삽입 목록(verbs 는 insertions.insertions, kit 은 composition.insertions).
 * envelopes: 게이트를 통과한 봉투. 답 표시와 포인터 잔류는 기준 예제(focusSample, 빠졌으면 첫 봉투)만 본다.
 * examples: [{ input, output }]. composition: 키트 기록이면 { scene, ... }(구성 줄), 아니면 null.
 * placement: instrument 결과의 placement.violations(없으면 null, 그 검사를 모르는 insert.js 면 위반 없음으로 본다).
 * 반환: { checks: [{ check, ok, detail }], violations: [{ code, check, ... , message }] }
 */
export function runReplayChecks({ checks = [], code, insertions, envelopes, examples = [], focusSample = null, composition = null, placement = null }) {
  const on = REPLAY_CHECK_NAMES.filter((n) => checks.includes(n))
  const out = { checks: [], violations: [] }
  if (!on.length || !Array.isArray(envelopes) || !envelopes.length) return out
  const kit = !!composition
  const env = (Number.isInteger(focusSample) && envelopes.find((e) => e.meta && e.meta.sample === focusSample)) || envelopes[0]
  const sample = env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : 0
  const info = readCode(String(code || ''))
  const counters = info ? info.counters : new Set()
  const byCheck = new Map(on.map((n) => [n, []]))

  if (on.includes('place')) {
    for (const v of Array.isArray(placement) ? placement : []) if (v && typeof v.code === 'string') byCheck.get('place').push({ ...v, check: REPLAY_CHECKS.place })
  }
  if (on.includes('dead')) {
    for (const d of deadSites({ code, insertions, envelopes, kit })) {
      byCheck.get('dead').push({
        code: 'RECORD_DEAD', check: REPLAY_CHECKS.dead, line: d.line, call: d.calls.join('; ').slice(0, 300), loop: d.loop,
        message: `the insertion after line ${d.line} (\`${d.calls.join('; ').slice(0, 200)}\`) produced no frame in any sample, while another insertion inside the same loop (line ${d.loop}) produced ${d.top}. It sits where it never runs, or it records a value that never changes. Move it right after the statement inside the loop that writes the recorded value`,
      })
    }
  }
  if (on.includes('answer') || on.includes('stale')) {
    const model = createSceneModel()
    let ready = true
    try { model.prepare({ meta: env.meta || {}, frames: env.frames || [], input: kit ? { record: 'kit', composition } : null }) } catch { ready = false }
    if (ready) {
      const total = createReplay(env).total
      const expected = examples[sample] ? examples[sample].output : null
      const ans = on.includes('answer') && expected != null ? answerCheck(expected, counters) : null
      const stale = on.includes('stale') ? stalePointers(env.frames || []) : null
      for (let k = 0; k <= total; k++) {
        let nodes = null
        try { nodes = model.sceneAt(k) } catch { nodes = null }
        if (ans) ans.step(k, nodes)
        if (stale) stale.step(k, nodes)
      }
      const a = ans ? ans.done() : null
      if (a && !a.ok) {
        const where = a.lines > 1
          ? `no frame of sample ${sample} shows the answer ${a.missing.map((t) => `\`${t}\``).join(', ')} of its expected output lines. Record each test's answer value in the step where it is computed, before it is printed`
          : `the last frame (${total}) of sample ${sample} does not show the expected output \`${a.missing[0]}\`. Record the value that the program prints at the end so the final scene shows it`
        byCheck.get('answer').push({ code: 'ANSWER_MISSING', check: REPLAY_CHECKS.answer, sample, frame: total, missing: a.missing, message: where })
      }
      for (const s of stale ? stale.done() : []) {
        byCheck.get('stale').push({
          code: 'POINTER_STALE', check: REPLAY_CHECKS.stale, sample, frame: s.steps[0], frames: s.steps.slice(0, STEP_LIST), name: s.name,
          message: `pointer '${s.name}' stays at the same cell while the variable '${s.name}' changes, in ${s.steps.length} frames of sample ${sample} (${steps(s.steps)}). Record the pointer position in the same call every time that variable changes`,
        })
      }
    }
  }
  for (const n of on) {
    const vs = byCheck.get(n)
    out.checks.push({ check: REPLAY_CHECKS[n], ok: !vs.length, detail: vs.length ? vs : null })
    out.violations.push(...vs)
  }
  return out
}
