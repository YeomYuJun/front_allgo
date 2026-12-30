// 구성 줄 검사기. 구성 줄은 kit.<이름>(<첫 인자>, <옵션 객체>) 호출식 문자열이고 인자는 리터럴만 받는다.
// 실행하지 않고 acorn 으로 파싱해 값으로 바꾼 뒤 구성 요소의 options 형식으로 검사한다.
// 정적 검사 코드: SCENE_PARSE, SCENE_CALL, SCENE_ARG, SCENE_OPTION, SCENE_REF, SCENE_EMPTY.

import { parse } from 'acorn'
import { TAGS, REC_NAME, WHY_KEY, FROM_KEY } from '../trace/schema.js'
import { getComponent, makeReader, parsePath, PATH_RE } from './registry.js'

export const MAX_LINES = 8
export const MAX_STRING = 40
export const MAX_MARKER_TEXT = 3
// 모든 구성 요소가 받는 옵션. floor: true 면 그 줄의 판을 바닥에 눕힌다(깊이를 그리는 렌더러에서만 뜻이 있다)
export const LINE_OPTIONS = { floor: 'boolean' }
// 첫 인자가 '@<뷰 id>' 이면 삽입 목록의 tree 뷰를 가리킨다
export const VIEW_REF_RE = /^@[A-Za-z_][A-Za-z0-9_-]{0,39}$/

const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'script' }
const TAG_SET = new Set(TAGS)

class SceneError extends Error {
  constructor(code, message) { super(message); this.code = code }
}

/* 리터럴 AST 를 값으로. 리터럴이 아니면 SCENE_ARG */
function literalOf(node) {
  switch (node.type) {
    case 'Literal':
      if (node.regex || typeof node.value === 'bigint') break
      if (typeof node.value === 'string' || typeof node.value === 'number' || typeof node.value === 'boolean') return node.value
      break
    case 'UnaryExpression':
      if (node.operator === '-' && node.argument.type === 'Literal' && typeof node.argument.value === 'number') return -node.argument.value
      break
    case 'ArrayExpression':
      return node.elements.map((el) => {
        if (!el || el.type === 'SpreadElement') throw new SceneError('SCENE_ARG', 'array holes and spread are not allowed')
        return literalOf(el)
      })
    case 'ObjectExpression': {
      const out = {}
      for (const p of node.properties) {
        if (p.type !== 'Property' || p.computed || p.kind !== 'init' || p.method || p.shorthand) {
          throw new SceneError('SCENE_ARG', 'object properties must be key: literal')
        }
        const key = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' && typeof p.key.value === 'string' ? p.key.value : null
        if (key === null) throw new SceneError('SCENE_ARG', 'object keys must be names or strings')
        out[key] = literalOf(p.value)
      }
      return out
    }
    default:
      break
  }
  throw new SceneError('SCENE_ARG', `arguments must be literals (string, number, boolean, array, object), got ${node.type}`)
}

/* 구성 줄 하나를 { name, arg, opts } 로. 형식이 틀리면 SceneError */
export function parseLine(text) {
  if (typeof text !== 'string' || !text.trim()) throw new SceneError('SCENE_PARSE', 'line must be a non-empty string')
  let ast
  try { ast = parse(text, PARSE_OPTS) } catch (e) { throw new SceneError('SCENE_PARSE', `does not parse: ${e.message}`) }
  const st = ast.body.length === 1 ? ast.body[0] : null
  const call = st && st.type === 'ExpressionStatement' ? st.expression : null
  const callee = call && call.type === 'CallExpression' ? call.callee : null
  if (!callee || callee.type !== 'MemberExpression' || callee.computed || callee.object.type !== 'Identifier'
    || callee.object.name !== 'kit' || callee.property.type !== 'Identifier') {
    throw new SceneError('SCENE_PARSE', 'line must be one call kit.<name>(<arg>, <options>)')
  }
  if (call.arguments.length < 1 || call.arguments.length > 2) throw new SceneError('SCENE_PARSE', 'kit call takes 1 or 2 arguments')
  const name = callee.property.name
  const arg = literalOf(call.arguments[0])
  const opts = call.arguments.length === 2 ? literalOf(call.arguments[1]) : {}
  if (!opts || typeof opts !== 'object' || Array.isArray(opts)) throw new SceneError('SCENE_ARG', 'second argument must be an options object')
  return { name, arg, opts }
}

const isPath = (v) => typeof v === 'string' && PATH_RE.test(v)

/*
 * 값 v 가 형식 fmt 에 맞는지 검사하고 그 안의 경로를 paths 에 모은다. 틀리면 문장, 맞으면 null.
 * 형식: 'path', 'viewRef', 'string', 'number', 'boolean', { enum }, { list }, { oneOf }, 'marks', 'gridMarks', 'regions', 'pointers', 'links', 'markers'
 * 'gridMarks' 는 'marks' 에 행·열 전체 표시 { tag, row }, { tag, col }(scalar 경로)을 더한 것이다
 */
export function checkFormat(v, fmt, paths) {
  const path = (x, where) => { if (!isPath(x)) return `${where} must be a path like name, name.field or name[0]`; paths.push(x); return null }
  const objList = (keysOk) => {
    if (!Array.isArray(v)) return 'must be an array of objects'
    for (const it of v) {
      if (!it || typeof it !== 'object' || Array.isArray(it)) return 'must be an array of objects'
      const bad = keysOk(it)
      if (bad) return bad
    }
    return null
  }
  const onlyKeys = (it, allowed) => Object.keys(it).find((k) => !allowed.includes(k))
  // 칸 위치: 경로 하나, 또는 격자의 [행 경로, 열 경로]
  const cellAt = (x, where) => {
    if (!Array.isArray(x)) return path(x, where)
    if (x.length !== 2) return `${where} must be a path or [row path, column path]`
    return path(x[0], where) || path(x[1], where)
  }
  if (fmt && typeof fmt === 'object') {
    if (Array.isArray(fmt.enum)) return fmt.enum.includes(v) ? null : `must be one of ${fmt.enum.join(', ')}`
    if (fmt.list) {
      if (!Array.isArray(v)) return 'must be an array'
      for (const x of v) { const bad = checkFormat(x, fmt.list, paths); if (bad) return bad }
      return null
    }
    if (Array.isArray(fmt.oneOf)) {
      for (const f of fmt.oneOf) { const sub = []; if (!checkFormat(v, f, sub)) { paths.push(...sub); return null } }
      return `must be one of ${fmt.oneOf.map((f) => (typeof f === 'string' ? f : JSON.stringify(f))).join(', ')}`
    }
    return 'unknown option format'
  }
  switch (fmt) {
    case 'path': return path(v, 'value')
    case 'viewRef': return typeof v === 'string' && VIEW_REF_RE.test(v) ? null : "must be '@<view id>'"
    case 'string': return typeof v === 'string' && v.length <= MAX_STRING ? null : `must be a string of <=${MAX_STRING} chars`
    case 'number': return typeof v === 'number' && Number.isFinite(v) ? null : 'must be a number'
    case 'boolean': return typeof v === 'boolean' ? null : 'must be true or false'
    case 'marks':
    case 'gridMarks': {
      const kinds = fmt === 'gridMarks' ? ['at', 'each', 'mask', 'row', 'col'] : ['at', 'each', 'mask']
      return objList((it) => {
        if (!TAG_SET.has(it.tag)) return `mark tag must be one of ${TAGS.join(', ')}`
        const which = kinds.filter((k) => k in it)
        if (which.length !== 1) return `a mark needs exactly one of ${kinds.join(', ')}`
        if (onlyKeys(it, ['tag', ...kinds])) return `unknown mark key ${onlyKeys(it, ['tag', ...kinds])}`
        return which[0] === 'at' ? cellAt(it.at, 'mark at') : path(it[which[0]], `mark ${which[0]}`)
      })
    }
    case 'regions':
      return objList((it) => {
        if (!TAG_SET.has(it.tag)) return `region tag must be one of ${TAGS.join(', ')}`
        if (onlyKeys(it, ['tag', 'rect'])) return `unknown region key ${onlyKeys(it, ['tag', 'rect'])}`
        return path(it.rect, 'region rect')
      })
    case 'pointers':
      return objList((it) => {
        if (typeof it.name !== 'string' || !it.name || it.name.length > MAX_STRING) return `pointer name must be a string of 1..${MAX_STRING} chars`
        if (onlyKeys(it, ['name', 'at'])) return `unknown pointer key ${onlyKeys(it, ['name', 'at'])}`
        return cellAt(it.at, 'pointer at')
      })
    case 'links':
      return objList((it) => {
        if (onlyKeys(it, ['from', 'to'])) return `unknown link key ${onlyKeys(it, ['from', 'to'])}`
        return path(it.from, 'link from') || path(it.to, 'link to')
      })
    case 'markers':
      return objList((it) => {
        if (typeof it.text !== 'string' || !it.text || it.text.length > MAX_MARKER_TEXT) return `marker text must be a string of 1..${MAX_MARKER_TEXT} chars`
        if (onlyKeys(it, ['at', 'text'])) return `unknown marker key ${onlyKeys(it, ['at', 'text'])}`
        return cellAt(it.at, 'marker at')
      })
    default:
      return 'unknown option format'
  }
}

/* 삽입 목록의 __t.rec 호출에서 기록 이름을 모은다. 파싱되지 않는 호출은 건너뛴다 */
export function recNamesOf(insertions) {
  const names = new Set()
  for (const ins of Array.isArray(insertions) ? insertions : []) {
    let ast
    try { ast = parse(String(ins && ins.call), PARSE_OPTS) } catch { continue }
    const ex = ast.body[0] && ast.body[0].expression
    if (!ex || ex.type !== 'CallExpression' || ex.callee.type !== 'MemberExpression' || ex.callee.computed) continue
    if (ex.callee.object.name !== '__t' || ex.callee.property.name !== 'rec') continue
    const obj = ex.arguments[0]
    if (!obj || obj.type !== 'ObjectExpression') continue
    for (const p of obj.properties) {
      if (p.type !== 'Property' || p.computed) continue
      const key = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null
      if (key && REC_NAME.test(key) && key !== WHY_KEY && key !== FROM_KEY) names.add(key)
    }
  }
  return names
}

/* 삽입 목록의 __t.view(id, 'tree') 선언에서 뷰 id 를 모은다 */
export function treeViewsOf(insertions) {
  const ids = new Set()
  for (const ins of Array.isArray(insertions) ? insertions : []) {
    let ast
    try { ast = parse(String(ins && ins.call), PARSE_OPTS) } catch { continue }
    const ex = ast.body[0] && ast.body[0].expression
    if (!ex || ex.type !== 'CallExpression' || ex.callee.type !== 'MemberExpression') continue
    if (ex.callee.object.name !== '__t' || ex.callee.property.name !== 'view') continue
    const [id, type] = ex.arguments
    if (id && id.type === 'Literal' && typeof id.value === 'string' && type && type.type === 'Literal' && type.value === 'tree') ids.add(id.value)
  }
  return ids
}

/*
 * 구성 전체의 정적 검사.
 * scene: 구성 줄 문자열 배열. recNames: 삽입 목록의 rec 이름 Set. treeViews: tree 뷰 id Set.
 * lookup: 이름 -> 구성 요소(없으면 null). customNames: kit.custom 의 use 가 가리킬 수 있는 custom[].name Set.
 * 반환: { lines, violations }. lines 는 [{ line, text, name, comp, arg, opts, names, views }] 이고
 * names 는 줄이 참조한 rec 이름(경로의 첫 토막), views 는 '@<뷰 id>' 로 참조한 뷰 id 다.
 * 위반은 { code, line, message } 이고 line 은 구성 줄 번호(0부터, 구성 전체 위반이면 null)다.
 */
export function checkComposition(scene, { recNames = new Set(), treeViews = new Set(), lookup = getComponent, customNames = new Set() } = {}) {
  const violations = []
  const lines = []
  const bad = (code, line, message) => violations.push({ code, line, message })
  if (!Array.isArray(scene) || !scene.length) { bad('SCENE_EMPTY', null, 'scene needs at least one kit.<name>(...) line'); return { lines, violations } }
  if (scene.length > MAX_LINES) bad('SCENE_PARSE', null, `scene has ${scene.length} lines, at most ${MAX_LINES}`)
  scene.slice(0, MAX_LINES).forEach((text, line) => {
    let parsed
    try { parsed = parseLine(text) } catch (e) {
      if (e instanceof SceneError) { bad(e.code, line, e.message); return }
      throw e
    }
    const comp = lookup(parsed.name)
    if (!comp) { bad('SCENE_CALL', line, `kit.${parsed.name} is not a known component`); return }
    const paths = []
    const argFmt = comp.arg || 'path'
    const argBad = checkFormat(parsed.arg, argFmt, paths)
    if (argBad) { bad('SCENE_OPTION', line, `kit.${parsed.name} first argument ${argBad}`); return }
    const options = { ...LINE_OPTIONS, ...(comp.options || {}) }
    let optBad = false
    for (const [key, val] of Object.entries(parsed.opts)) {
      if (!(key in options)) { bad('SCENE_OPTION', line, `kit.${parsed.name} has no option '${key}'`); optBad = true; continue }
      const why = checkFormat(val, options[key], paths)
      if (why) { bad('SCENE_OPTION', line, `kit.${parsed.name} option '${key}' ${why}`); optBad = true }
    }
    if (optBad) return
    // kit.custom 의 use 는 같은 응답의 custom[].name 이어야 한다
    if (parsed.name === 'custom') {
      if (typeof parsed.opts.use !== 'string') { bad('SCENE_OPTION', line, "kit.custom needs option 'use' naming an entry of custom"); return }
      if (!customNames.has(parsed.opts.use)) { bad('SCENE_REF', line, `'${parsed.opts.use}' is not the name of an entry in custom`); return }
    }
    const views = []
    if (typeof parsed.arg === 'string' && VIEW_REF_RE.test(parsed.arg)) {
      const id = parsed.arg.slice(1)
      if (!treeViews.has(id)) { bad('SCENE_REF', line, `'${parsed.arg}' is not a tree view declared with __t.view('${id}', 'tree')`); return }
      views.push(id)
    }
    const names = [...new Set(paths.map((p) => parsePath(p)[0]))]
    const unknown = names.filter((n) => !recNames.has(n))
    if (unknown.length) { bad('SCENE_REF', line, `not recorded with __t.rec: ${unknown.join(', ')}`); return }
    lines.push({ line, text, name: parsed.name, comp, arg: parsed.arg, opts: parsed.opts, names, views })
  })
  return { lines, violations }
}

/*
 * 검사를 통과한 줄들을 값 저장소로 바인딩한다. 반환: [{ line, props }] 또는 [{ line, error }].
 * values: Map<이름, { kind, value }>, views: Map<뷰 id, 뷰 상태>(replay.at(k) 의 값).
 * fromValues 의 네 번째 인자로 { views } 를 넘긴다('@<뷰 id>' 참조용).
 */
export function bindLines(lines, values, views = new Map()) {
  const read = makeReader(values)
  return lines.map((l) => {
    const r = l.comp.fromValues(l.arg, l.opts, read, { views })
    return r && r.error ? { line: l.line, error: r.error } : { line: l.line, props: r }
  })
}
