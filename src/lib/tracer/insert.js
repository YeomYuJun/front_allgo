// 삽입 목록 검사(호출 형식, 인자 순수성, 위치)와 삽입.
// 풀이 코드의 afterLine 줄 뒤에 `__t.__l(afterLine); <call>;` 한 줄을 끼워 계측 코드를 만든다.
// 계측 코드에서 삽입한 줄을 빼면 풀이 코드와 같다.

import { parse } from 'acorn'
import { CALLABLE, LIMITS } from './schema.js'

const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true }

const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/

class InsertViolation extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function fail(code, message) { throw new InsertViolation(code, message) }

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

/* 인자 식이 값을 읽기만 하는지 검사한다. 허용: 식별자, 멤버 접근, 리터럴, 배열·객체 리터럴, 단항(delete 제외)·이항·논리 연산 */
function checkPure(node, where) {
  switch (node.type) {
    case 'Identifier':
      if (node.name === '__t') fail('IMPURE_ARG', `${where}: __t cannot be passed as an argument`)
      return
    case 'Literal':
      return
    case 'MemberExpression':
      if (node.optional) fail('IMPURE_ARG', `${where}: optional chaining is not allowed`)
      checkPure(node.object, where)
      if (node.computed) checkPure(node.property, where)
      return
    case 'ArrayExpression':
      for (const el of node.elements) {
        if (!el) fail('IMPURE_ARG', `${where}: array holes are not allowed`)
        checkPure(el, where)
      }
      return
    case 'ObjectExpression':
      for (const p of node.properties) {
        if (p.type !== 'Property' || p.kind !== 'init' || p.method) fail('IMPURE_ARG', `${where}: only plain key: value properties are allowed`)
        if (p.computed) checkPure(p.key, where)
        checkPure(p.value, where)
      }
      return
    case 'UnaryExpression':
      if (node.operator === 'delete') fail('IMPURE_ARG', `${where}: delete is not allowed`)
      checkPure(node.argument, where)
      return
    case 'BinaryExpression':
    case 'LogicalExpression':
      checkPure(node.left, where)
      checkPure(node.right, where)
      return
    case 'CallExpression':
    case 'NewExpression':
    case 'TaggedTemplateExpression':
      fail('IMPURE_ARG', `${where}: function calls are not allowed in arguments`)
    case 'AssignmentExpression':
      fail('IMPURE_ARG', `${where}: assignment is not allowed in arguments`)
    case 'UpdateExpression':
      fail('IMPURE_ARG', `${where}: ++ and -- are not allowed in arguments`)
    default:
      fail('IMPURE_ARG', `${where}: ${node.type} is not allowed in arguments (use identifiers, member access, literals, arrays, objects, unary and binary operators)`)
  }
}

/* call 문자열 하나를 검사한다. 반환: 정규화한 호출식 원문(끝 세미콜론 없음) */
export function checkCall(call) {
  if (typeof call !== 'string' || !call.trim()) fail('BAD_CALL', 'call must be a non-empty string')
  if (LINE_BREAK.test(call)) fail('BAD_CALL', 'call must be a single line')
  let prog
  try { prog = parse(call, PARSE_OPTS) } catch (e) { fail('BAD_CALL', `call does not parse: ${e.message}`) }
  if (prog.body.length !== 1 || prog.body[0].type !== 'ExpressionStatement') fail('BAD_CALL', 'call must be exactly one expression statement')
  const expr = prog.body[0].expression
  if (expr.type !== 'CallExpression' || expr.optional) fail('BAD_CALL', 'call must be a single __t.<method>(...) call')
  const callee = expr.callee
  if (callee.type !== 'MemberExpression' || callee.computed || callee.optional ||
      callee.object.type !== 'Identifier' || callee.object.name !== '__t') {
    fail('BAD_CALL', 'callee must be __t.<method>')
  }
  const method = callee.property.name
  if (!CALLABLE.has(method)) fail('BAD_CALL', `__t.${method} is not an allowed method`)
  expr.arguments.forEach((a, i) => {
    if (a.type === 'SpreadElement') fail('IMPURE_ARG', `__t.${method} argument ${i + 1}: spread is not allowed`)
    checkPure(a, `__t.${method} argument ${i + 1}`)
  })
  return call.slice(expr.start, expr.end)
}

function lineStarts(source) {
  const starts = [0]
  const re = /\r\n|[\n\r\u2028\u2029]/g
  let m
  while ((m = re.exec(source))) starts.push(m.index + m[0].length)
  return starts
}

/* 풀이 코드를 한 번 파싱해 위치 검사에 쓸 정보를 만든다 */
export function analyzeSource(source) {
  const comments = []
  let prog
  try {
    prog = parse(source, { ...PARSE_OPTS, locations: true, onComment: comments })
  } catch (e) {
    fail('PARSE_ERROR', `solution code does not parse: ${e.message}`)
  }
  // 블록, 프로그램, switch case 바로 아래 문장의 끝 위치를 줄별로 모은다
  const endsByLine = new Map()
  const topNames = new Set()
  const visit = (node) => {
    const list = node.type === 'Program' || node.type === 'BlockStatement' || node.type === 'StaticBlock'
      ? node.body
      : node.type === 'SwitchCase' ? node.consequent : null
    if (list) {
      for (const s of list) {
        const line = s.loc.end.line
        endsByLine.set(line, Math.max(endsByLine.get(line) ?? -1, s.end))
      }
    }
    for (const c of children(node)) visit(c)
  }
  visit(prog)
  for (const s of prog.body) {
    if (s.type === 'VariableDeclaration') for (const d of s.declarations) collectNames(d.id, topNames)
    else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id) topNames.add(s.id.name)
  }
  const starts = lineStarts(source)
  return { source, starts, lineCount: starts.length, endsByLine, comments, topNames, hashBang: source.startsWith('#!') }
}

function collectNames(pattern, out) {
  if (!pattern) return
  if (pattern.type === 'Identifier') out.add(pattern.name)
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => collectNames(p.type === 'RestElement' ? p.argument : p.value, out))
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((e) => collectNames(e, out))
  else if (pattern.type === 'RestElement') collectNames(pattern.argument, out)
  else if (pattern.type === 'AssignmentPattern') collectNames(pattern.left, out)
}

/* afterLine 이 블록이나 프로그램 바로 아래 문장의 마지막 줄(또는 0)인지 검사한다 */
function checkPosition(info, afterLine) {
  if (!Number.isInteger(afterLine) || afterLine < 0 || afterLine > info.lineCount) {
    fail('BAD_LINE', `afterLine must be an integer in 0..${info.lineCount}`)
  }
  if (afterLine === 0) {
    if (info.hashBang) fail('BAD_POSITION', 'afterLine 0 is not allowed before a #! line')
    return
  }
  const end = info.endsByLine.get(afterLine)
  if (end === undefined) fail('BAD_POSITION', `line ${afterLine} does not end a statement directly inside a block or the program`)
  const lineEnd = afterLine < info.lineCount ? info.starts[afterLine] : info.source.length
  // 문장 끝 뒤로 그 줄에 공백과 주석만 남아야 한다. 다음 줄로 넘어가는 블록 주석도 거절한다
  let i = end
  const src = info.source
  while (i < lineEnd) {
    const ch = src[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\u2028' || ch === '\u2029' || ch === '\ufeff') { i++; continue }
    const c = info.comments.find((x) => x.start === i)
    if (!c) fail('BAD_POSITION', `line ${afterLine} continues after the statement that ends there`)
    if (c.type === 'Block' && c.end > lineEnd) fail('BAD_POSITION', `line ${afterLine} ends inside a block comment`)
    i = c.end
  }
}

function record(e, index, afterLine) {
  return {
    code: e && e.code ? e.code : 'ERROR',
    message: e && e.message ? e.message : String(e),
    index,
    afterLine: afterLine === undefined ? null : afterLine,
  }
}

function insertedLine(afterLine, callText) { return `__t.__l(${afterLine}); ${callText};` }

function buildCode(info, items, verifyLines) {
  const lines = info.source.split(LINE_BREAK)
  const after = new Map()
  for (const it of items) {
    if (!after.has(it.afterLine)) after.set(it.afterLine, [])
    after.get(it.afterLine).push(insertedLine(it.afterLine, it.text))
  }
  const out = [...(after.get(0) || [])]
  lines.forEach((l, i) => {
    out.push(l)
    const extra = after.get(i + 1)
    if (extra) out.push(...extra)
  })
  out.push(...verifyLines)
  return out.join('\n')
}

/*
 * 삽입 목록을 검사하고 계측 코드를 만든다.
 * plan: { insertions: [{ afterLine, call }], notes?: [{ afterLine, text }], verify?: [{ id, bind }] }
 * 반환: { code, violations, verifyTargets, unbound }. violations 가 비어 있지 않으면 code 는 null
 * verify 는 bind 가 최상위 범위 변수인 뷰만 프로그램 끝에 __t.__verify(id, bind) 로 넣는다.
 */
export function instrument(source, plan = {}) {
  const violations = []
  let info
  try { info = analyzeSource(source) } catch (e) {
    return { code: null, violations: [record(e, null)], verifyTargets: [], unbound: [] }
  }
  const insertions = Array.isArray(plan.insertions) ? plan.insertions : []
  if (!Array.isArray(plan.insertions)) violations.push({ code: 'BAD_PLAN', message: 'insertions must be an array', index: null, afterLine: null })
  const items = []
  insertions.forEach((ins, index) => {
    if (violations.length >= LIMITS.maxViolations) return
    const afterLine = ins && ins.afterLine
    try {
      const text = checkCall(ins && ins.call)
      checkPosition(info, afterLine)
      items.push({ afterLine, text })
    } catch (e) {
      violations.push(record(e, index, afterLine))
    }
  })
  ;(Array.isArray(plan.notes) ? plan.notes : []).forEach((n, index) => {
    if (!n || !Number.isInteger(n.afterLine) || n.afterLine < 0 || n.afterLine > info.lineCount) {
      violations.push({ code: 'BAD_NOTE', message: `note afterLine must be an integer in 0..${info.lineCount}`, index, afterLine: n && n.afterLine })
    } else if (typeof n.text !== 'string' || !n.text || n.text.length > LIMITS.maxString) {
      violations.push({ code: 'BAD_NOTE', message: `note text must be a string of 1..${LIMITS.maxString} chars`, index, afterLine: n.afterLine })
    }
  })

  const verifyTargets = [], unbound = [], verifyLines = []
  for (const v of Array.isArray(plan.verify) ? plan.verify : []) {
    if (!v || typeof v.id !== 'string') continue
    if (typeof v.bind === 'string' && /^[A-Za-z_$][\w$]*$/.test(v.bind) && info.topNames.has(v.bind)) {
      verifyTargets.push(v.id)
      verifyLines.push(`__t.__verify(${JSON.stringify(v.id)}, ${v.bind});`)
    } else {
      unbound.push(v.id)
    }
  }

  if (violations.length) return { code: null, violations, verifyTargets, unbound }
  const code = buildCode(info, items, verifyLines)
  try {
    parse(code, PARSE_OPTS)
  } catch (e) {
    return { code: null, violations: [{ code: 'BAD_POSITION', message: `instrumented code does not parse: ${e.message}`, index: null, afterLine: null }], verifyTargets, unbound }
  }
  return { code, violations, verifyTargets, unbound }
}
