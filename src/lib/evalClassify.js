// 평가 결과 행의 실패 분류. 판정(judgeRow)과 결과 행만 읽는 순수 함수다.
// infra: 모델 산출물과 무관한 종료, screen: 접수 선별이 거절한 종료, gate: 게이트 실패나 그 밖의 종료, partial: 통과했지만 등급이 기대보다 낮음,
// views: 판정의 views.* 실패, pass: 통과. 키트 기록의 partial 은 notShown 항목마다 drawable, notState, noComponent 로 나눈다.

import { parse } from 'acorn'

export const CLASSES = ['infra', 'screen', 'gate', 'partial', 'views', 'pass']
export const ITEM_CLASSES = ['drawable', 'notState', 'noComponent']
// 모델 산출물과 무관하게 끝난 종료 종류(네트워크, 시간 초과, 한도, 서버 오류)
const INFRA_ENDS = new Set(['error', 'limit'])
// 접수(intake) 단계에서 접수 선별이 거절할 때 서버가 돌려주는 오류 코드
export const SCREEN_CODES = new Set(['NOT_A_PROBLEM', 'REJECTED_INPUT'])

/* 접수 선별 거절 코드. 하네스 trail 의 apiError 중 method 가 intake 이고 code 가 SCREEN_CODES 인 마지막 항목의 code, 없으면 null */
export function screenRejectCode(r) {
  const list = r && Array.isArray(r.trail) ? r.trail : []
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i]
    if (e && e.kind === 'apiError' && e.method === 'intake' && SCREEN_CODES.has(e.code)) return e.code
  }
  return null
}
const IDENT = /[A-Za-z_$][\w$]*/g
const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, allowReturnOutsideFunction: true }

/* 패턴(식별자, 구조 분해, 기본값, 나머지)에서 선언되는 이름을 모은다 */
function patternNames(p, out) {
  if (!p) return
  if (p.type === 'Identifier') out.add(p.name)
  else if (p.type === 'ObjectPattern') for (const q of p.properties) patternNames(q.type === 'RestElement' ? q.argument : q.value, out)
  else if (p.type === 'ArrayPattern') for (const q of p.elements) patternNames(q, out)
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out)
  else if (p.type === 'RestElement') patternNames(p.argument, out)
}

/* 풀이 코드에 선언된 이름(변수, 함수, 매개변수, 클래스, catch 인자). 파싱하지 못하면 선언 키워드 뒤의 이름을 모은다 */
export function declaredNames(code) {
  const out = new Set()
  const src = typeof code === 'string' ? code : ''
  let ast
  try { ast = parse(src, PARSE_OPTS) } catch {
    for (const m of src.matchAll(/\b(?:let|const|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) out.add(m[1])
    return out
  }
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return
    if (node.type === 'VariableDeclarator') patternNames(node.id, out)
    if ((node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') && node.id) out.add(node.id.name)
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') for (const p of node.params) patternNames(p, out)
    if (node.type === 'CatchClause') patternNames(node.param, out)
    for (const k of Object.keys(node)) {
      if (k === 'loc') continue
      const v = node[k]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v.type === 'string') visit(v)
    }
  }
  visit(ast)
  return out
}

// 대상을 바꾸는 메서드. 이 호출의 대상 이름은 선언 뒤에 바뀌는 것으로 본다
const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin', 'set', 'add', 'delete', 'clear'])

/* 멤버 접근 사슬의 맨 앞 식별자 이름. 식별자로 시작하지 않으면 null */
function rootName(node) {
  let n = node
  while (n && n.type === 'MemberExpression') n = n.object
  return n && n.type === 'Identifier' ? n.name : null
}

/*
 * 풀이 코드에서 선언 뒤에 바뀌는 이름: 대입과 증감의 대상, 대상을 바꾸는 메서드 호출의 대상(원소나 필드를 바꾸는 것 포함).
 * 파싱하지 못하면 null(판정하지 않음).
 */
export function changedNames(code) {
  let ast
  try { ast = parse(typeof code === 'string' ? code : '', PARSE_OPTS) } catch { return null }
  const out = new Set()
  const add = (node) => { const n = new Set(); patternNames(node, n); for (const x of n) out.add(x); const r = rootName(node); if (r) out.add(r) }
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return
    if (node.type === 'AssignmentExpression') add(node.left)
    if (node.type === 'UpdateExpression') add(node.argument)
    if ((node.type === 'ForInStatement' || node.type === 'ForOfStatement') && node.left.type !== 'VariableDeclaration') add(node.left)
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && MUTATORS.has(node.callee.property.name)) add(node.callee.object)
    for (const k of Object.keys(node)) {
      if (k === 'loc') continue
      const v = node[k]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v.type === 'string') visit(v)
    }
  }
  visit(ast)
  return out
}

function identsOf(text) {
  return new Set(String(text || '').match(IDENT) || [])
}

/*
 * notShown 항목 하나의 분류. declared: 풀이에 선언된 이름 집합, gaps: 구성의 gaps([{ state }]).
 * noComponent: 항목의 식별자가 gaps 의 state 에도 있거나 항목이 gaps 의 state 와 같다.
 * drawable: 선언된 식별자를 가리키고 gaps 에는 없다. notState: 선언된 식별자를 가리키지 않거나,
 * 가리킨 이름이 모두 선언 뒤에 바뀌지 않는다(읽기만 하는 입력 배열). changed 가 없으면 뒤의 조건은 보지 않는다.
 * 반환: { text, cls, names }(names 는 항목이 가리킨 선언된 이름)
 */
export function notShownClass(text, declared, gaps, changed = null) {
  const states = (Array.isArray(gaps) ? gaps : []).map((g) => String((g && g.state) || ''))
  const own = identsOf(text)
  const names = [...own].filter((n) => declared.has(n))
  const gapIdents = new Set(states.flatMap((s) => [...identsOf(s)]))
  const t = String(text || '').trim()
  let cls
  if ([...own].some((n) => gapIdents.has(n)) || states.some((s) => s.trim() === t)) cls = 'noComponent'
  else if (names.length && (!changed || names.some((n) => changed.has(n)))) cls = 'drawable'
  else cls = 'notState'
  return { text: t, cls, names }
}

/*
 * 키트 등급에 셀 notShown 항목과 뺄 항목. notShownClass 가 notState 로 판정한 항목을 뺀다
 * (풀이에 선언된 이름을 가리키지 않거나, 가리킨 이름이 선언 뒤에 바뀌지 않음).
 * solutionCode: 그때 시각화에 쓴 풀이 코드, gaps: 구성의 gaps. 반환: { counted: [문장], ignored: [문장] }
 */
export function splitNotShown(notShown, solutionCode, gaps) {
  const declared = declaredNames(solutionCode)
  const changed = changedNames(solutionCode)
  const counted = [], ignored = []
  for (const t of Array.isArray(notShown) ? notShown : []) {
    if (typeof t !== 'string') continue
    if (notShownClass(t, declared, gaps, changed).cls === 'notState') ignored.push(t)
    else counted.push(t)
  }
  return { counted, ignored }
}

/* 키트 경로 등급. 셀 항목이 없으면 FULL, 있으면 PARTIAL 이고 사유는 첫 항목의 VOCAB 이다 */
export function kitGrade(counted) {
  return counted.length ? { grade: 'PARTIAL', reasons: [{ code: 'VOCAB', detail: counted[0] }] } : { grade: 'FULL', reasons: [] }
}

/* 실패한 게이트(A, B, C 순)의 키 또는 null */
function failedGate(r) {
  return ['A', 'B', 'C'].find((k) => r.gates && r.gates[k] && !r.gates[k].ok) || null
}

/*
 * 행 하나의 분류. judge: judgeRow 결과, solutionCode: 그때 시각화에 쓴 풀이 코드, codes: 마지막 게이트의 위반 코드.
 * 반환: { kind, reason, gate?, check?, codes?, end?, code?, items?, reasons? }(code 는 screen 의 거절 코드)
 */
export function classifyRow(row, { judge, solutionCode = '', codes = [] } = {}) {
  const r = row && row.result
  const j = judge || { pass: false, reason: null }
  if (j.pass) return { kind: 'pass', reason: null }
  if (!r) return { kind: 'infra', reason: j.reason || 'harness-error', end: row && row.error ? String(row.error).slice(0, 200) : null }
  const reason = j.reason || null
  const g = failedGate(r)
  if (r.phase !== 'done') {
    const sc = g ? null : screenRejectCode(r)
    if (sc) return { kind: 'screen', reason, code: sc }
    if (!g && (!r.end || INFRA_ENDS.has(r.end.kind))) return { kind: 'infra', reason, end: r.end ? r.end.kind : r.phase || null }
    return { kind: 'gate', reason, gate: g || (r.end && r.end.gate) || null, check: g ? r.gates[g].failed || null : (r.end ? r.end.kind : null), codes }
  }
  if (reason && reason.startsWith('views.')) return { kind: 'views', reason }
  if (reason && reason.startsWith('grade.') && reason.includes('<')) {
    if (r.record === 'kit') {
      const comp = (r.artifacts && r.artifacts.composition) || {}
      const declared = declaredNames(solutionCode)
      const changed = changedNames(solutionCode)
      const items = (Array.isArray(r.notShown) ? r.notShown : []).map((t) => notShownClass(t, declared, comp.gaps, changed))
      return { kind: 'partial', reason, items }
    }
    return { kind: 'partial', reason, reasons: Array.isArray(r.reasons) ? r.reasons : [] }
  }
  // 게이트 B, C 실패, 재생 기록 없음, 그 밖의 등급 불일치(negative 의 다른 등급 등)
  return { kind: 'gate', reason, gate: g, check: g ? r.gates[g].failed || null : reason, codes }
}

/*
 * 분류 집계. rows: classify 가 붙은 결과 행.
 * 반환: { counts: { kind: n }, items: { cls: n }, byKind: { kind: [id] } }
 */
export function classifySummary(rows) {
  const counts = Object.fromEntries(CLASSES.map((k) => [k, 0]))
  const items = Object.fromEntries(ITEM_CLASSES.map((k) => [k, 0]))
  const byKind = Object.fromEntries(CLASSES.map((k) => [k, []]))
  for (const row of rows) {
    const c = row.classify
    if (!c || !Object.hasOwn(counts, c.kind)) continue
    counts[c.kind]++
    byKind[c.kind].push(row.id)
    for (const it of c.items || []) if (Object.hasOwn(items, it.cls)) items[it.cls]++
  }
  return { counts, items, byKind }
}

/* 분류 한 줄 설명(보고서 문제 목록용) */
export function classifyText(c) {
  if (!c) return '-'
  if (c.kind === 'pass') return 'pass'
  if (c.kind === 'screen') return `screen (${c.code})`
  if (c.kind === 'infra') return `infra (${c.end || c.reason || '-'})`
  if (c.kind === 'gate') return `gate ${[c.gate, c.check].filter(Boolean).join('.') || c.reason || '-'}${c.codes && c.codes.length ? ` [${c.codes.join(', ')}]` : ''}`
  if (c.kind === 'views') return `views ${c.reason}`
  if (c.items) return `partial: ${c.items.map((it) => `${it.cls} "${it.text}"`).join(', ') || '-'}`
  return `partial (${(c.reasons || []).join(', ') || '-'})`
}
