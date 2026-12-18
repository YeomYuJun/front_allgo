// 재생 단계에 보여 줄 코드 줄. 프레임의 줄은 기록 호출을 넣은 자리(afterLine)라서, 두 값을 차례로 계산한 뒤
// 한 자리에서 기록하면 앞 값의 단계에도 뒤 줄이 보인다. 여기서는 그 단계가 기록한 값을 마지막으로 쓴 줄을 찾는다.

import { parse } from 'acorn'

const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, locations: true }
// 받는 쪽 값을 바꾸는 메서드
const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'set', 'add', 'delete', 'clear', 'copyWithin'])
const BLOCK_TYPES = new Set(['Program', 'BlockStatement', 'StaticBlock'])
const FN_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
// 안의 문장이 실행될지 기록만으로는 알 수 없는 분기
const COND_TYPES = new Set(['IfStatement', 'SwitchStatement', 'ConditionalExpression', 'LogicalExpression'])

function children(node) {
  const out = []
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue
    const v = node[key]
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') out.push(x) }
    else if (v && typeof v.type === 'string') out.push(v)
  }
  return out
}

/* 멤버 접근의 맨 앞 이름. a.b[c].d 는 a */
function rootName(node) {
  let n = node
  while (n && n.type === 'MemberExpression') n = n.object
  return n && n.type === 'Identifier' ? n.name : null
}

/* 구조 분해 대상의 이름들 */
function patternNames(p, out) {
  if (!p) return out
  if (p.type === 'Identifier') out.push(p.name)
  else if (p.type === 'ArrayPattern') p.elements.forEach((e) => patternNames(e, out))
  else if (p.type === 'ObjectPattern') p.properties.forEach((q) => patternNames(q.type === 'RestElement' ? q.argument : q.value, out))
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out)
  else if (p.type === 'RestElement') patternNames(p.argument, out)
  else if (p.type === 'MemberExpression') { const r = rootName(p); if (r) out.push(r) }
  return out
}

/* 노드가 값을 쓰는 이름들(선언, 대입, 증감, 바꾸는 메서드 호출, for 머리의 변수) */
function writesOf(node) {
  switch (node.type) {
    case 'VariableDeclarator': return node.init || node.id.type === 'Identifier' ? patternNames(node.id, []) : []
    case 'AssignmentExpression': return patternNames(node.left, [])
    case 'UpdateExpression': { const r = rootName(node.argument); return r ? [r] : [] }
    case 'CallExpression': {
      const c = node.callee
      if (c.type === 'MemberExpression' && !c.computed && MUTATORS.has(c.property.name)) { const r = rootName(c.object); return r ? [r] : [] }
      return []
    }
    default: return []
  }
}

/*
 * code 에서 쓰기 자리 목록과 블록 목록을 만든다.
 * 쓰기: { name, line, block, fn, conds }(block 은 그 자리를 품은 가장 안쪽 블록 노드, fn 은 가장 안쪽 함수 노드나 null,
 * conds 는 그 자리를 품은 분기 노드들의 { start, end } 줄, 바깥 것부터),
 * 블록: { node, start, end, fn }(줄)
 */
function indexCode(code) {
  const ast = parse(code, PARSE_OPTS)
  const writes = []
  const blocks = []
  const walk = (node, block, fn, conds) => {
    let inner = block
    const f = FN_TYPES.has(node.type) ? node : fn
    const cs = COND_TYPES.has(node.type) ? [...conds, { start: node.loc.start.line, end: node.loc.end.line }] : conds
    if (BLOCK_TYPES.has(node.type)) {
      inner = node
      blocks.push({ node, start: node.loc.start.line, end: node.loc.end.line, fn: f })
    }
    for (const name of writesOf(node)) writes.push({ name, line: node.loc.start.line, block: inner, fn: f, conds })
    for (const c of children(node)) walk(c, inner, f, cs)
  }
  walk(ast, ast, null, [])
  return { ast, writes, blocks }
}

/* 블록 a 가 블록 b 안에 있거나 같은지 */
function within(a, b) {
  return a.start >= b.loc.start.line && a.end <= b.loc.end.line
}

/* 기록 호출 글에서 기록한 이름(rec 의 키, 동사의 뷰 id)과 값 식에 쓰인 이름 */
function callNames(call) {
  const keys = new Set(), idents = new Set()
  let expr
  try { expr = parse(String(call), { ...PARSE_OPTS, locations: false }).body[0] } catch { return { keys, idents } }
  const visit = (n) => {
    if (n.type === 'Identifier' && n.name !== '__t') idents.add(n.name)
    if (n.type === 'MemberExpression' && !n.computed) { visit(n.object); return }
    if (n.type === 'Property') {
      if (n.key.type === 'Identifier') keys.add(n.key.name)
      else if (n.key.type === 'Literal') keys.add(String(n.key.value))
      visit(n.value)
      return
    }
    for (const c of children(n)) visit(c)
  }
  if (expr && expr.type === 'ExpressionStatement' && expr.expression.type === 'CallExpression') {
    const ce = expr.expression
    const first = ce.arguments[0]
    if (first && first.type === 'Literal' && typeof first.value === 'string') keys.add(first.value)
    ce.arguments.forEach(visit)
  }
  return { keys, idents }
}

/*
 * code: 기록에 쓴 풀이, insertions: [{ afterLine, call }].
 * 반환: lineOf(line, names). line 은 프레임의 줄, names 는 그 프레임이 바꾼 rec 이름이나 뷰 id.
 * 그 줄에 넣은 기록 호출 중 names 를 기록한 것의 이름과 값 식의 이름을 모아, 그 줄을 품은 가장 안쪽 블록에서
 * 바로 앞 기록 자리(line 보다 작은 afterLine 중 가장 큰 것) 뒤, line 이하에 있는 가장 아래 쓰기 자리의 줄을 돌려준다.
 * 쓰기 자리가 그 블록 안의 분기(if, switch, 삼항, &&, ||) 안이면 어느 갈래가 실행됐는지 알 수 없으므로 가장 바깥 분기의 첫 줄을 쓴다.
 * 찾지 못하거나 코드를 읽지 못하면 line 그대로다.
 */
export function createStepLines(code, insertions) {
  let idx = null
  try { idx = indexCode(String(code || '')) } catch { idx = null }
  const byLine = new Map()
  for (const ins of Array.isArray(insertions) ? insertions : []) {
    if (!ins || !Number.isInteger(ins.afterLine)) continue
    if (!byLine.has(ins.afterLine)) byLine.set(ins.afterLine, [])
    byLine.get(ins.afterLine).push(callNames(ins.call))
  }
  const cache = new Map()

  return function lineOf(line, names) {
    if (!idx || !Number.isInteger(line)) return line
    const want = [...new Set(Array.isArray(names) ? names.map(String) : [])].sort()
    const key = `${line}|${want.join(',')}`
    if (cache.has(key)) return cache.get(key)
    const calls = byLine.get(line) || []
    let prev = 0
    for (const l of byLine.keys()) if (l < line && l > prev) prev = l
    const hit = want.length ? calls.filter((c) => want.some((n) => c.keys.has(n))) : calls
    const look = new Set()
    for (const c of hit.length ? hit : calls) { for (const n of c.keys) look.add(n); for (const n of c.idents) look.add(n) }
    // 기록 호출이 들어간 자리를 품은 가장 안쪽 블록. 호출은 line 줄 뒤에 들어가므로 line 에서 닫히는 블록의 밖이다
    let home = null
    for (const b of idx.blocks) {
      const holds = b.start <= line && (b.end > line || b.node.type === 'Program')
      if (holds && (!home || b.end - b.start < home.end - home.start)) home = b
    }
    let best = null
    for (const w of idx.writes) {
      if (!look.has(w.name) || w.line > line || w.line <= prev || !home) continue
      const wb = idx.blocks.find((b) => b.node === w.block)
      if (!wb || w.fn !== home.fn || !within(wb, home.node) || w.line < home.start) continue
      const branch = w.conds.find((c) => c.start >= home.start && c.end <= home.end && !(c.start <= line && c.end > line))
      const at = branch ? branch.start : w.line
      if (best === null || at > best) best = at
    }
    const out = best ?? line
    cache.set(key, out)
    return out
  }
}
