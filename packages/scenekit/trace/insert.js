// 삽입 목록 검사(호출 형식, 인자 순수성, 위치, 실행되지 않는 자리)와 삽입.
// 풀이 코드의 afterLine 줄 뒤에 `__t.__l(afterLine); <call>;` 한 줄을 끼워 계측 코드를 만든다.
// 계측 코드에서 삽입한 줄을 빼면 풀이 코드와 같다.

import { parse } from 'acorn'
import { CALLABLE, KIT_CALLABLE, REC_NAME, LIMITS, VIEW_TYPES, TAGS, SYNC_TYPES, paramsOf } from './schema.js'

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

// 값을 읽기만 하는 호출. 전역 함수, 정적 메서드, 아무 값에나 붙는 메서드 이름
const PURE_GLOBALS = new Set(['String', 'Number', 'Boolean', 'BigInt', 'parseInt', 'parseFloat', 'isNaN', 'isFinite'])
const PURE_STATICS = {
  Math: null, // Math.random 만 뺀다
  Number: new Set(['isInteger', 'isFinite', 'isNaN', 'isSafeInteger', 'parseInt', 'parseFloat']),
  String: new Set(['fromCharCode', 'fromCodePoint']),
  Array: new Set(['from', 'isArray', 'of']),
  Object: new Set(['keys', 'values', 'entries']),
  JSON: new Set(['stringify']),
}
const PURE_METHODS = new Set([
  'slice', 'subarray', 'join', 'toString', 'toFixed', 'concat', 'indexOf', 'lastIndexOf', 'includes', 'has',
  'charAt', 'charCodeAt', 'codePointAt', 'padStart', 'padEnd', 'split', 'substring', 'trim', 'toUpperCase', 'toLowerCase', 'repeat',
])
const CALLBACK_METHODS = new Set(['map', 'filter'])

/* 콜백이 식 하나를 돌려주는 함수 식인지. 함수 참조(parseInt 등)는 index 인자를 받아 값이 바뀌므로 뺀다.
   exprOnly 면 식 본문 화살표 함수만 받는다 */
function pureCallback(fn, where, exprOnly = false) {
  if (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression') return false
  if (fn.async || fn.generator || fn.params.some((p) => p.type !== 'Identifier')) return false
  let body = fn.body
  if (exprOnly && (fn.type !== 'ArrowFunctionExpression' || body.type === 'BlockStatement')) return false
  if (body.type === 'BlockStatement') {
    if (body.body.length !== 1 || body.body[0].type !== 'ReturnStatement' || !body.body[0].argument) return false
    body = body.body[0].argument
  }
  checkPure(body, where)
  return true
}

/* 값을 읽기만 하는 호출이면 true. 인자도 같은 규칙으로 검사한다 */
function pureCall(node, where) {
  if (node.optional) return false
  const callee = node.callee
  let ok = false
  let callbackAt = -1
  let exprOnly = false
  if (callee.type === 'Identifier') ok = PURE_GLOBALS.has(callee.name)
  else if (callee.type === 'MemberExpression' && !callee.computed && !callee.optional) {
    const name = callee.property.name
    const obj = callee.object
    if (obj.type === 'Identifier' && Object.hasOwn(PURE_STATICS, obj.name)) {
      const allowed = PURE_STATICS[obj.name]
      ok = allowed === null ? name !== 'random' : allowed.has(name)
    }
    if (!ok && PURE_METHODS.has(name)) ok = true
    if (!ok && CALLBACK_METHODS.has(name) && node.arguments.length === 1) { ok = true; callbackAt = 0 }
    // Array.from(x, (v, i) => 식): 둘째 인자는 식 본문 화살표 함수만
    if (ok && obj.type === 'Identifier' && obj.name === 'Array' && name === 'from' && node.arguments.length >= 2) { callbackAt = 1; exprOnly = true }
    if (ok && !(obj.type === 'Identifier' && Object.hasOwn(PURE_STATICS, obj.name))) checkPure(obj, where)
  }
  if (!ok) return false
  node.arguments.forEach((a, i) => {
    if (a.type === 'SpreadElement') fail('IMPURE_ARG', `${where}: spread is not allowed`)
    if (i === callbackAt) {
      if (!pureCallback(a, where, exprOnly)) {
        fail('IMPURE_ARG', exprOnly
          ? `${where}: the second argument of Array.from must be an arrow function with an expression body`
          : `${where}: the callback of map or filter must return one expression`)
      }
    } else checkPure(a, where)
  })
  return true
}

/* 인자 식이 값을 읽기만 하는지 검사한다. 허용: 식별자, 멤버 접근, 리터럴, 배열·객체 리터럴, 단항(delete 제외)·이항·논리·삼항 연산, 값을 읽기만 하는 호출 */
export function checkPure(node, where) {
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
    case 'ConditionalExpression':
      checkPure(node.test, where)
      checkPure(node.consequent, where)
      checkPure(node.alternate, where)
      return
    case 'CallExpression':
      if (pureCall(node, where)) return
      fail('IMPURE_ARG', `${where}: function calls are not allowed in arguments (except value-reading calls such as String(x), Math.max(a, b), a.slice(i), a.join(' '), Array.from(a), Array.from(a, (v, i) => expr), s.has(k))`)
    case 'NewExpression':
    case 'TaggedTemplateExpression':
      fail('IMPURE_ARG', `${where}: function calls are not allowed in arguments`)
    case 'AssignmentExpression':
      fail('IMPURE_ARG', `${where}: assignment is not allowed in arguments`)
    case 'UpdateExpression':
      fail('IMPURE_ARG', `${where}: ++ and -- are not allowed in arguments`)
    default:
      fail('IMPURE_ARG', `${where}: ${node.type} is not allowed in arguments (use identifiers, member access, literals, arrays, objects, unary, binary and conditional operators)`)
  }
}

/* call 문자열 하나를 검사한다. 반환: 정규화한 호출식 원문(끝 세미콜론 없음) */
export function checkCall(call, mode) {
  return parseCall(call, mode).text
}

/* __t.rec 인자 형식: 객체 리터럴 하나, 키는 이름 규칙을 지키는 식별자나 문자열, 계산 키·전개·메서드·중복 없음 */
function checkRecForm(args) {
  if (args.length !== 1 || args[0].type !== 'ObjectExpression') fail('REC_FORM', '__t.rec takes one object literal { name: value, ... }')
  const props = args[0].properties
  if (!props.length) fail('REC_FORM', '__t.rec needs at least one name')
  const seen = new Set()
  for (const p of props) {
    if (p.type === 'SpreadElement') fail('REC_FORM', '__t.rec: spread is not allowed')
    if (p.computed) fail('REC_FORM', '__t.rec: computed keys are not allowed')
    if (p.kind !== 'init' || p.method) fail('REC_FORM', '__t.rec: only name: value properties are allowed')
    const name = p.key.type === 'Identifier' ? p.key.name : strLit(p.key)
    if (name === null || !REC_NAME.test(name)) fail('REC_FORM', `__t.rec: name must match ${REC_NAME.source}`)
    if (seen.has(name)) fail('REC_FORM', `__t.rec: name '${name}' appears twice`)
    seen.add(name)
  }
}

/* call 문자열 하나를 검사하고 메서드 이름과 인자 AST 를 함께 돌려준다. mode 'kit' 이면 KIT_CALLABLE 만 받는다 */
function parseCall(call, mode) {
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
  if (mode === 'kit') {
    if (!KIT_CALLABLE.has(method)) fail('BAD_CALL', `__t.${method} is not allowed here. Allowed: rec, begin, end, and view, call, ret, child, enter, exit for tree views`)
  } else if (!CALLABLE.has(method)) fail('BAD_CALL', `__t.${method} is not an allowed method`)
  if (method === 'rec') checkRecForm(expr.arguments)
  expr.arguments.forEach((a, i) => {
    if (a.type === 'SpreadElement') fail('IMPURE_ARG', `__t.${method} argument ${i + 1}: spread is not allowed`)
    checkPure(a, `__t.${method} argument ${i + 1}`)
  })
  return { text: call.slice(expr.start, expr.end), method, args: expr.arguments }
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
  // 블록, 프로그램, switch case 바로 아래 문장의 끝 위치를 줄별로 모은다. 함수 본문의 줄 범위도 모은다
  const endsByLine = new Map()
  // 블록을 여는 { 의 줄과 그 { 바로 뒤 위치. 그 줄 뒤에 넣으면 블록 맨 앞에서 실행된다
  const opensByLine = new Map()
  // 줄 -> 그 줄에서 끝나는 가장 바깥 문장이 같은 블록의 break, continue, return, throw 이거나 그 뒤에 있으면 그 키워드, 아니면 null
  const jumpByLine = new Map()
  const topNames = new Set()
  const fnRanges = []
  const fnBodyClose = new Map()
  const visit = (node) => {
    const list = node.type === 'Program' || node.type === 'BlockStatement' || node.type === 'StaticBlock'
      ? node.body
      : node.type === 'SwitchCase' ? node.consequent : null
    if (list) {
      let jump = null
      for (const s of list) {
        const line = s.loc.end.line
        if (!jump && JUMPS[s.type]) jump = JUMPS[s.type]
        if (s.end > (endsByLine.get(line) ?? -1)) {
          endsByLine.set(line, s.end)
          jumpByLine.set(line, jump)
        }
      }
    }
    if (node.type === 'BlockStatement') opensByLine.set(node.loc.start.line, node.start + 1)
    if (FUNCTIONS.has(node.type)) fnRanges.push([node.loc.start.line, node.loc.end.line])
    // 본문이 블록인 함수: 본문을 여는 { 의 줄 -> 닫는 } 의 줄. 닫는 } 앞이 공백뿐일 때만 넣는다
    if (FUNCTIONS.has(node.type) && node.body.type === 'BlockStatement' && node.body.loc.end.line > node.body.loc.start.line) {
      const close = node.body.end - 1
      const lineStart = source.lastIndexOf('\n', close - 1) + 1
      if (!source.slice(lineStart, close).trim()) fnBodyClose.set(node.body.loc.start.line, node.body.loc.end.line)
    }
    for (const c of children(node)) visit(c)
  }
  visit(prog)
  // 최상위 변수(선언 순서). 관측값(observeCode)이 쓴다
  const topVars = []
  for (const s of prog.body) {
    if (s.type === 'VariableDeclaration') {
      const names = new Set()
      for (const d of s.declarations) collectNames(d.id, names)
      for (const n of names) { topNames.add(n); topVars.push(n) }
    } else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id) topNames.add(s.id.name)
  }
  const topStarts = prog.body.map((s) => s.loc.start.line)
  const topEnds = prog.body.map((s) => s.loc.end.line)
  const starts = lineStarts(source)
  return { source, starts, lineCount: starts.length, endsByLine, opensByLine, jumpByLine, comments, topNames, topVars, topStarts, topEnds, fnRanges, fnBodyClose, hashBang: source.startsWith('#!') }
}

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
// 같은 블록의 뒤 문장을 실행되지 않게 하는 문장
const JUMPS = { BreakStatement: 'break', ContinueStatement: 'continue', ReturnStatement: 'return', ThrowStatement: 'throw' }

function collectNames(pattern, out) {
  if (!pattern) return
  if (pattern.type === 'Identifier') out.add(pattern.name)
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => collectNames(p.type === 'RestElement' ? p.argument : p.value, out))
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((e) => collectNames(e, out))
  else if (pattern.type === 'RestElement') collectNames(pattern.argument, out)
  else if (pattern.type === 'AssignmentPattern') collectNames(pattern.left, out)
}

/*
 * afterLine 이 블록이나 프로그램 바로 아래 문장의 마지막 줄, 블록을 여는 { 로 끝나는 줄, 또는 0 인지 검사한다.
 * 문장 뒤 자리가 같은 블록의 break, continue, return, throw 뒤면 넣은 호출이 실행되지 않으므로 UNREACHABLE 로 거절한다
 */
function checkPosition(info, afterLine) {
  try {
    checkLineEnd(info, afterLine, info.endsByLine.get(afterLine))
  } catch (e) {
    const open = info.opensByLine.get(afterLine)
    if (open === undefined || !(e instanceof InsertViolation) || e.code !== 'BAD_POSITION') throw e
    checkLineEnd(info, afterLine, open)
    return
  }
  const jump = afterLine > 0 ? info.jumpByLine.get(afterLine) : null
  if (jump) fail('UNREACHABLE', `line ${afterLine} is after a ${jump} in the same block, so a call inserted there never runs. Insert it after the last statement before the ${jump} (or before the loop or branch ends another way)`)
}

/* end 위치 뒤로 그 줄에 공백과 주석만 남았는지 검사한다. end 가 없으면 위치 위반 */
function checkLineEnd(info, afterLine, end) {
  if (!Number.isInteger(afterLine) || afterLine < 0 || afterLine > info.lineCount) {
    fail('BAD_LINE', `afterLine must be an integer in 0..${info.lineCount}`)
  }
  if (afterLine === 0) {
    if (info.hashBang) fail('BAD_POSITION', 'afterLine 0 is not allowed before a #! line')
    return
  }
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

const strLit = (n) => (n && n.type === 'Literal' && typeof n.value === 'string' ? n.value : null)

/* afterLine 뒤에 넣은 줄의 최상위 실행 순서와 함수 본문 안인지.
   top 은 최상위 문장 i 안이면 i, 문장 i 의 끝 줄 뒤면 i + 0.5, 0 이면 -0.5 */
function placeOf(info, afterLine) {
  let top = -0.5
  for (let i = 0; i < info.topStarts.length && info.topStarts[i] <= afterLine; i++) {
    top = info.topEnds[i] === afterLine ? i + 0.5 : i
  }
  const inFn = info.fnRanges.some(([s, e]) => s <= afterLine && afterLine < e)
  return { top, inFn }
}

/* shape 객체 리터럴의 키 목록. 계산한 키나 펼침이 있으면 null */
function literalKeys(node) {
  if (!node || node.type !== 'ObjectExpression') return null
  const keys = []
  for (const p of node.properties) {
    if (p.type !== 'Property' || p.computed) return null
    keys.push(p.key.type === 'Identifier' ? p.key.name : String(p.key.value))
  }
  return keys
}

/*
 * 실행 전 정적 검사. 문자열 리터럴로 적힌 뷰 id 와 유형만 판단한다.
 * items: [{ afterLine, index, method, args }], views: 계획의 뷰([{ id, type }])
 * 반환: 위반 목록({ code, message, index, afterLine, view? })
 */
function staticCheck(info, items, views, kit) {
  const out = []
  const perCode = new Map()
  const push = (code, message, it, view) => {
    const n = perCode.get(code) || 0
    if (n >= LIMITS.maxViolationsPerCode || out.length >= LIMITS.maxViolations) return
    perCode.set(code, n + 1)
    const r = { code, message, index: it ? it.index : null, afterLine: it ? it.afterLine : null }
    if (view) r.view = view
    out.push(r)
  }

  // 선언: id -> { type, it }(목록에서 가장 앞에 실행되는 선언)
  const decls = new Map()
  let dynamicDecl = false
  for (const it of items) {
    if (it.method !== 'view') continue
    const n = it.args.length
    if (n < 2 || n > 3) { push('BAD_ARGS', `__t.view takes 2 or 3 arguments (id, type, shape), got ${n}`, it); continue }
    const id = strLit(it.args[0]), type = strLit(it.args[1])
    if (kit && type !== 'tree') { push('BAD_CALL', `__t.view: only 'tree' views are allowed here (type must be the string 'tree')`, it, id ?? undefined); continue }
    if (id === null) { dynamicDecl = true; continue }
    if (type !== null) {
      const def = VIEW_TYPES[type]
      if (!def) { push('UNKNOWN_TYPE', `view '${id}': unknown view type '${type}'. Allowed: ${Object.keys(VIEW_TYPES).join(', ')}`, it, id); continue }
      const keys = n === 3 ? literalKeys(it.args[2]) : []
      if (keys) {
        const bad = keys.filter((k) => !def.shape[k])
        if (bad.length) push('BAD_SHAPE', `view '${id}': unknown shape key '${bad[0]}' for ${type}. Allowed: ${Object.keys(def.shape).join(', ')}`, it, id)
        const missing = def.required.filter((k) => !keys.includes(k))
        if (missing.length) push('BAD_SHAPE', `view '${id}': ${type} needs shape.${missing[0]}`, it, id)
      }
    }
    const prev = decls.get(id)
    if (!prev) decls.set(id, { type, it, place: placeOf(info, it.afterLine) })
    else if (prev.type === null && type !== null) prev.type = type
  }

  for (const pv of views) {
    const d = decls.get(pv && pv.id)
    if (d && d.type && pv.type && d.type !== pv.type) {
      push('VIEW_TYPE_MISMATCH', `view '${pv.id}' is declared as ${d.type} but the plan has ${pv.type}`, d.it, pv.id)
    }
  }

  const used = new Set()
  let dynamicCall = false
  for (const it of items) {
    if (it.method === 'view' || it.method === 'rec') continue
    const n = it.args.length
    if (it.method === 'begin' || it.method === 'end') {
      if (n) push('BAD_ARGS', `__t.${it.method} takes no arguments`, it)
      continue
    }
    const id = strLit(it.args[0])
    if (id === null) { dynamicCall = true; continue }
    used.add(id)
    const d = decls.get(id)
    if (!d) {
      if (!dynamicDecl) push('UNKNOWN_VIEW', `__t.${it.method}: view '${id}' is never declared with __t.view`, it, id)
      continue
    }
    const here = placeOf(info, it.afterLine)
    if (!here.inFn && !d.place.inFn && (here.top < d.place.top || (it.afterLine === d.it.afterLine && it.index < d.it.index))) {
      push('CALL_BEFORE_VIEW', `__t.${it.method}('${id}') runs before the __t.view('${id}') inserted after line ${d.it.afterLine}`, it, id)
    }
    if (!d.type) continue
    if (it.method === 'sync') {
      if (!SYNC_TYPES.has(d.type)) push('BAD_VERB', `sync is not available for ${d.type} (view '${id}')`, it, id)
      else if (n !== 2) push('BAD_ARGS', `__t.sync takes 2 arguments (id, value), got ${n}`, it, id)
      continue
    }
    const params = paramsOf(d.type, it.method)
    if (!params) { push('BAD_VERB', `${it.method} is not a verb of ${d.type} (view '${id}')`, it, id); continue }
    const required = params.filter((p) => !p.optional).length
    if (n - 1 < required || n - 1 > params.length) {
      push('BAD_ARGS', `${d.type}.${it.method} takes ${required === params.length ? required : `${required}-${params.length}`} argument(s) after the view id, got ${n - 1}`, it, id)
      continue
    }
    params.forEach((p, i) => {
      const tag = strLit(it.args[i + 1])
      if (p.kind === 'tag' && tag !== null && !TAGS.includes(tag)) push('BAD_TAG', `${d.type}.${it.method}: tag '${tag}' must be one of ${TAGS.join(', ')}`, it, id)
    })
  }

  if (kit && !items.some((it) => it.method === 'rec')) push('REC_NONE', 'no __t.rec call: record at least one value with __t.rec({ name: value })', null)
  if (!dynamicCall && !kit) {
    for (const pv of views) {
      if (pv && typeof pv.id === 'string' && !used.has(pv.id)) {
        const d = decls.get(pv.id)
        push('VIEW_UNUSED', `planned view '${pv.id}' has no call that records it${d ? ' (only its __t.view declaration)' : ''}`, d ? d.it : null, pv.id)
      }
    }
  }
  return out
}

function buildCode(info, items, verifyLines) {
  const lines = info.source.split(LINE_BREAK)
  const after = new Map()
  // 함수 본문을 닫는 } 줄 앞에 넣을 줄(줄 번호 -> 문자열)
  const before = new Map()
  const wrapped = new Set()
  for (const it of items) {
    if (!after.has(it.afterLine)) after.set(it.afterLine, [])
    const closeLine = it.method === 'call' ? info.fnBodyClose.get(it.afterLine) : undefined
    const view = it.method === 'call' && it.args[0] ? strLit(it.args[0]) : null
    if (closeLine === undefined || view === null || wrapped.has(it.afterLine)) {
      after.get(it.afterLine).push(insertedLine(it.afterLine, it.text))
      continue
    }
    // 함수 본문 처음의 call: 본문을 try 로 감싸 함수가 어떻게 끝나든 그 호출까지 닫는다
    wrapped.add(it.afterLine)
    const d = `__agmD${wrapped.size}`
    const v = JSON.stringify(view)
    after.get(it.afterLine).push(`__t.__l(${it.afterLine}); const ${d} = __t.__depth(${v}); ${it.text}; try {`)
    before.set(closeLine, `} finally { __t.__leave(${v}, ${d}); }`)
  }
  const out = [...(after.get(0) || [])]
  lines.forEach((l, i) => {
    if (before.has(i + 1)) out.push(before.get(i + 1))
    out.push(l)
    const extra = after.get(i + 1)
    if (extra) out.push(...extra)
  })
  out.push(...verifyLines)
  return out.join('\n')
}

/*
 * 삽입 목록을 검사하고 계측 코드를 만든다.
 * plan: { insertions: [{ afterLine, call }], notes?: [{ afterLine, text }], verify?: [{ id, bind }], views?: [{ id, type }] }
 * 반환: { code, violations, verifyTargets, unbound }. violations 가 비어 있지 않으면 code 는 null
 * 호출 형식·위치 위반과 정적 검사(staticCheck) 위반을 함께 모은다. views 는 계획의 뷰 목록이다.
 * verify 는 bind 가 최상위 범위 변수인 뷰만 프로그램 끝에 __t.__verify(id, bind) 로 넣는다.
 * opts.mode 'kit': rec, begin, end 와 tree 뷰의 view, call, ret, child, enter, exit 만 받고, rec 이 없으면 REC_NONE, VIEW_UNUSED 는 보지 않는다.
 */
export function instrument(source, plan = {}, opts = {}) {
  const kit = opts && opts.mode === 'kit'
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
      const { text, method, args } = parseCall(ins && ins.call, kit ? 'kit' : undefined)
      checkPosition(info, afterLine)
      items.push({ afterLine, text, method, args, index })
    } catch (e) {
      violations.push(record(e, index, afterLine))
    }
  })
  for (const v of staticCheck(info, items, Array.isArray(plan.views) ? plan.views : [], kit)) {
    if (violations.length >= LIMITS.maxViolations) break
    violations.push(v)
  }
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

/*
 * 관측용 코드: 풀이 끝에 최상위 변수(함수·클래스, __ 로 시작하는 이름 제외)를 읽는 한 줄을 붙인다.
 * __agmObserve 는 observe prelude 가 준다. 변수마다 함수로 넘겨 초기화 전 접근이 그 변수만 건너뛰게 한다.
 * 반환: 코드, 풀이가 파싱되지 않거나 최상위 변수가 없으면 null
 */
export function observeCode(source, maxVars = 30, maxName = 40) {
  let info
  try { info = analyzeSource(source) } catch { return null }
  const names = info.topVars.filter((n) => n.length <= maxName && !n.startsWith('__')).slice(0, maxVars)
  if (!names.length) return null
  return `${source}\n;__agmObserve([${names.map((n) => `[${JSON.stringify(n)}, () => ${n}]`).join(', ')}]);\n`
}
