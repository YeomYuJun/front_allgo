// 추적 뷰 어휘(1차 11종)의 동사, 인자 이름, shape 키와 그 검사. __t.rec 값 기록의 한도와 프레임 검사도 둔다.
// runtime.js(기록 시점)와 게이트 C(기록 전체 검사)가 같은 validateFrame 을 쓴다.
// Worker 안에서도 돌도록 DOM, import.meta, 다른 앱 모듈을 참조하지 않는다.

export const SCHEMA_ID = 'agm-trace/1'

// 범례 순서이기도 하다(done, candidate, active, compare, path, reject)
export const TAGS = ['done', 'candidate', 'active', 'compare', 'path', 'reject']
const TAG_SET = new Set(TAGS)

export const LIMITS = {
  maxFrames: 10000,
  maxBytes: 5 * 1024 * 1024,
  maxArrayValue: 64,
  maxString: 200,
  maxViews: 12,
  maxViolations: 50,
  maxArray1d: 4096,
  maxGridSide: 512,
  maxGridCells: 65536,
  maxHeap: 1024,
  maxGroupOps: 256,
  maxSyncOps: 4096,
  maxSyncCells: 5000000,
  maxViolationsPerCode: 20,
  // __t.rec 값 기록 한도
  maxRecNames: 24,
  maxRecItems: 4096,
  maxRecRows: 512,
  maxRecCells: 65536,
  maxRecFields: 8,
  maxRefNodes: 512,
}

// __t.rec 의 이름 규칙과 값 종류
export const REC_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/

// __t.rec 객체에서 값이 아니라 그 기록의 근거를 적는 두 이름.
// __why: 그 단계에서 규칙을 실제 값으로 채운 문장. __from: 그 값을 만드는 데 읽은 칸 { 기록 이름: [색인 경로, ...] }
export const WHY_KEY = '__why', FROM_KEY = '__from'
export const WHY_LIMITS = { text: 200, names: 6, cells: 64, depth: 3 }

/*
 * __why, __from 의 실행 값을 프레임의 why({ text, from? })로 다듬는다. 형식이 맞지 않는 부분은 버린다. 문장이 없으면 null.
 * 색인 경로는 정수 하나(배열 칸)이거나 정수 배열(표 칸 [행, 열], 3축 [층, 행, 열])이고 from 에는 늘 배열로 담는다
 */
export function normalizeWhy(text, from) {
  if (typeof text !== 'string' || !text.trim()) return null
  const out = { text: text.trim().slice(0, WHY_LIMITS.text) }
  if (!from || typeof from !== 'object' || Array.isArray(from)) return out
  const cells = {}
  for (const name of Object.keys(from).slice(0, WHY_LIMITS.names)) {
    if (!REC_NAME.test(name) || !Array.isArray(from[name])) continue
    const list = []
    for (const p of from[name]) {
      const path = Array.isArray(p) ? p : [p]
      if (!path.length || path.length > WHY_LIMITS.depth || !path.every((i) => Number.isInteger(i) && i >= 0)) continue
      list.push(path.slice())
      if (list.length >= WHY_LIMITS.cells) break
    }
    if (list.length) cells[name] = list
  }
  if (Object.keys(cells).length) out.from = cells
  return out
}
// cube 는 3단 배열(층, 행, 칸), refs 는 객체 참조로 이어진 구조를 노드와 간선으로 펼친 값
export const REC_KINDS = ['scalar', 'list', 'table', 'dict', 'records', 'cube', 'refs']

// kit 모드의 삽입 목록이 부를 수 있는 메서드. view 는 tree 유형만 받는다
export const KIT_CALLABLE = new Set(['rec', 'begin', 'end', 'view', 'child', 'enter', 'exit', 'call', 'ret'])

// 기록을 즉시 끝내는 위반(규모 한도). 나머지 위반은 그 호출만 건너뛰고 실행을 계속한다
export const FATAL_CODES = new Set(['FRAME_LIMIT', 'TRACE_TOO_LARGE', 'SYNC_BUDGET'])

// 인자 종류: idx(정수 인덱스), cell([r, c]), val(값), key(식별자), tag, num(유한 수), text(문자열), ptr(포인터 위치)
// 이름 뒤 '?' 는 생략 가능. args 의 v 는 뷰 id 라서 인자 이름으로 쓰지 않는다(간선 끝점은 from, to)
export const VIEW_TYPES = {
  array1d: {
    shape: { size: 'size1d', title: 'title', chars: 'bool', fill: 'val' },
    required: [],
    verbs: {
      set: ['at:idx', 'value:val'],
      mark: ['at:idx', 'tag:tag'],
      unmark: ['at:idx'],
      swap: ['i:idx', 'j:idx'],
      pointer: ['name:key', 'at:ptr'],
    },
  },
  array2d: {
    shape: { rows: 'side', cols: 'side', title: 'title', fill: 'val', wall: 'val' },
    required: [],
    verbs: {
      set: ['at:cell', 'value:val'],
      mark: ['at:cell', 'tag:tag'],
      unmark: ['at:cell'],
    },
  },
  graph: {
    shape: { title: 'title', directed: 'bool' },
    required: [],
    verbs: {
      node: ['id:key', 'label?:val'],
      edge: ['from:key', 'to:key', 'w?:val'],
      visit: ['id:key'],
      relax: ['from:key', 'to:key', 'value:val'],
      mark: ['target:keyOrEdge', 'tag:tag'],
    },
  },
  tree: {
    shape: { title: 'title' },
    required: [],
    verbs: {
      child: ['parent:keyOrNull', 'id:key', 'label?:val'],
      enter: ['id:key'],
      exit: ['id:key', 'value?:val'],
      // 호출 스택으로 부모와 id 를 정하는 쌍. 재귀 함수 본문 처음에 call, 반환 직전에 ret
      call: ['label?:val'],
      ret: ['value?:val'],
      mark: ['id:key', 'tag:tag'],
    },
  },
  stack: {
    shape: { title: 'title' },
    required: [],
    verbs: { push: ['value:val'], pop: [] },
  },
  queue: {
    shape: { title: 'title' },
    required: [],
    verbs: { pushBack: ['value:val'], pushFront: ['value:val'], popFront: [], popBack: [] },
  },
  heap: {
    shape: { capacity: 'heapCap', title: 'title' },
    required: ['capacity'],
    verbs: {
      set: ['at:idx', 'value:val'],
      swap: ['i:idx', 'j:idx'],
      size: ['n:heapSize'],
    },
  },
  map: {
    shape: { title: 'title', empty: 'val' },
    required: [],
    verbs: {
      put: ['key:key', 'value?:val'],
      remove: ['key:key'],
      mark: ['key:key', 'tag:tag'],
    },
  },
  scalars: {
    shape: { title: 'title' },
    required: [],
    verbs: { set: ['name:key', 'value:val'] },
  },
  intervals: {
    shape: { title: 'title', min: 'num', max: 'num' },
    required: [],
    verbs: {
      add: ['id:key', 's:num', 'e:num'],
      mark: ['id:key', 'tag:tag'],
      sweep: ['x:num'],
    },
  },
  log: {
    shape: { title: 'title' },
    required: [],
    verbs: { write: ['text:text'] },
  },
}

// __t 에 붙는 동사 이름 전체(유형 간 중복 제거)
export const VERB_NAMES = [...new Set(Object.values(VIEW_TYPES).flatMap((t) => Object.keys(t.verbs)))]

// 변수의 현재 값과 뷰 상태의 차이를 기존 동사로 기록하는 호출. 이 유형의 뷰에만 쓸 수 있다
export const SYNC_TYPES = new Set(['array1d', 'array2d', 'map', 'stack', 'queue', 'heap', 'scalars'])

// 삽입 목록의 call 이 부를 수 있는 메서드. __verify, __l 은 기계만 넣는다
export const CALLABLE = new Set(['view', 'begin', 'end', 'sync', ...VERB_NAMES])

// 단건 위반. code 는 게이트 C 보고와 LLM 수정 요청에 그대로 쓴다
export class TraceViolation extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'TraceViolation'
    this.code = code
    this.detail = detail || null
  }
}

function fail(code, message, detail) { throw new TraceViolation(code, message, detail) }

function parseParam(p) {
  const [rawName, kind] = p.split(':')
  const optional = rawName.endsWith('?')
  return { name: optional ? rawName.slice(0, -1) : rawName, kind, optional }
}

const PARAMS = {}
for (const [type, def] of Object.entries(VIEW_TYPES)) {
  PARAMS[type] = {}
  for (const [verb, list] of Object.entries(def.verbs)) PARAMS[type][verb] = list.map(parseParam)
}

export function paramsOf(type, verb) { return PARAMS[type]?.[verb] || null }

/* 값 정규화: BigInt 는 십진 문자열로, 배열은 원소별로. 허용하지 않는 형태면 undefined */
export function normalizeValue(v, depth = 0) {
  const t = typeof v
  if (v === null) return null
  if (t === 'number' || t === 'boolean') return v
  if (t === 'bigint') return v.toString(10)
  if (t === 'string') return v.length <= LIMITS.maxString ? v : undefined
  if (Array.isArray(v) && depth === 0) {
    if (v.length > LIMITS.maxArrayValue) return undefined
    const out = new Array(v.length)
    for (let i = 0; i < v.length; i++) {
      const n = normalizeValue(v[i], 1)
      if (n === undefined) return undefined
      out[i] = n
    }
    return out
  }
  return undefined
}

export function normalizeKey(v) {
  if (typeof v === 'string') return v.length <= LIMITS.maxString ? v : undefined
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'bigint') return v.toString(10)
  return undefined
}

function toInt(v) {
  if (typeof v === 'bigint') return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : NaN
  return v
}

function unsized(where, decl) {
  fail('BAD_SHAPE', `${where}: view '${decl.id}' has no size yet. Give shape.size (rows, cols) or call __t.sync first`)
}

/* 뷰 크기(shape)에 대한 인덱스 검사가 필요한 인자 종류 */
function checkArg(kind, value, decl, verbLabel, name) {
  const where = `${verbLabel} ${name}`
  switch (kind) {
    case 'val': {
      const n = normalizeValue(value)
      if (n === undefined) fail('BAD_VALUE', `${where}: value must be number, string(<=${LIMITS.maxString}), boolean, BigInt, null or an array of <=${LIMITS.maxArrayValue} of those`)
      return n
    }
    case 'key': {
      const n = normalizeKey(value)
      if (n === undefined) fail('BAD_VALUE', `${where}: id must be a string, finite number or BigInt`)
      return n
    }
    case 'keyOrNull':
      return value === null || value === undefined ? null : checkArg('key', value, decl, verbLabel, name)
    case 'keyOrEdge':
      if (Array.isArray(value)) {
        if (value.length !== 2) fail('BAD_VALUE', `${where}: edge target must be [u, v]`)
        return [checkArg('key', value[0], decl, verbLabel, name), checkArg('key', value[1], decl, verbLabel, name)]
      }
      return checkArg('key', value, decl, verbLabel, name)
    case 'tag':
      if (!TAG_SET.has(value)) fail('BAD_TAG', `${where}: tag must be one of ${TAGS.join(', ')}`)
      return value
    case 'num': {
      const n = typeof value === 'bigint' ? Number(value) : value
      if (typeof n !== 'number' || !Number.isFinite(n)) fail('BAD_VALUE', `${where}: must be a finite number`)
      return n
    }
    case 'text':
      if (typeof value !== 'string') fail('BAD_VALUE', `${where}: must be a string`)
      if (value.length > LIMITS.maxString) fail('BAD_VALUE', `${where}: longer than ${LIMITS.maxString}`)
      return value
    case 'idx': {
      const i = toInt(value)
      const max = decl.type === 'heap' ? decl.capacity : decl.size
      if (max === undefined) unsized(where, decl)
      if (!Number.isInteger(i)) fail('BAD_INDEX', `${where}: index must be an integer`)
      if (i < 0 || i >= max) fail('OUT_OF_RANGE', `${where}: index ${i} outside 0..${max - 1}`, { at: i })
      return i
    }
    case 'ptr': {
      if (decl.size === undefined) unsized(where, decl)
      if (value === null) return null
      const i = toInt(value)
      if (!Number.isInteger(i)) fail('BAD_INDEX', `${where}: pointer must be an integer or null`)
      if (i < -1 || i > decl.size) fail('OUT_OF_RANGE', `${where}: pointer ${i} outside -1..${decl.size}`, { at: i })
      return i
    }
    case 'cell': {
      if (decl.rows === undefined || decl.cols === undefined) unsized(where, decl)
      if (!Array.isArray(value) || value.length !== 2) fail('BAD_INDEX', `${where}: must be [row, col]`)
      const r = toInt(value[0]), c = toInt(value[1])
      if (!Number.isInteger(r) || !Number.isInteger(c)) fail('BAD_INDEX', `${where}: row and col must be integers`)
      if (r < 0 || r >= decl.rows || c < 0 || c >= decl.cols) {
        fail('OUT_OF_RANGE', `${where}: [${r}, ${c}] outside ${decl.rows}x${decl.cols}`, { at: [r, c] })
      }
      return [r, c]
    }
    case 'heapSize': {
      const n = toInt(value)
      if (!Number.isInteger(n)) fail('BAD_INDEX', `${where}: size must be an integer`)
      if (n < 0 || n > decl.capacity) fail('OUT_OF_RANGE', `${where}: size ${n} outside 0..${decl.capacity}`, { at: n })
      return n
    }
    default:
      fail('BAD_ARGS', `${where}: unknown parameter kind ${kind}`)
  }
}

/* 동사 호출의 위치 인자를 이름 붙은 args 로 바꾸고 검사한다. 반환: args 객체 */
export function buildArgs(decl, verb, positional) {
  const params = paramsOf(decl.type, verb)
  if (!params) fail('BAD_VERB', `${verb} is not a verb of ${decl.type} (view '${decl.id}')`)
  const label = `${decl.type}.${verb}`
  const required = params.filter((p) => !p.optional).length
  positional = positional.slice()
  while (positional.length > required && positional[positional.length - 1] === undefined) positional.pop()
  if (positional.length < required || positional.length > params.length) {
    fail('BAD_ARGS', `${label} takes ${required === params.length ? required : `${required}-${params.length}`} argument(s) after the view id, got ${positional.length}`)
  }
  const args = { v: decl.id }
  params.forEach((p, i) => {
    if (i >= positional.length) return
    args[p.name] = checkArg(p.kind, positional[i], decl, label, p.name)
  })
  return args
}

/* __t.view(id, type, shape) 검사. 반환: meta.views 에 들어갈 선언 */
export function buildViewDecl(id, type, shape) {
  if (typeof id !== 'string' || !id || id.length > 40) fail('BAD_SHAPE', 'view id must be a non-empty string of <=40 chars')
  const def = VIEW_TYPES[type]
  if (!def) fail('UNKNOWN_TYPE', `unknown view type '${type}'. Allowed: ${Object.keys(VIEW_TYPES).join(', ')}`)
  if (shape !== undefined && (shape === null || typeof shape !== 'object' || Array.isArray(shape))) {
    fail('BAD_SHAPE', `view '${id}': shape must be an object`)
  }
  const s = shape || {}
  const decl = { id, type }
  for (const key of Object.keys(s)) {
    const kind = def.shape[key]
    if (!kind) fail('BAD_SHAPE', `view '${id}': unknown shape key '${key}' for ${type}. Allowed: ${Object.keys(def.shape).join(', ')}`)
    decl[key] = shapeValue(id, key, kind, s[key])
  }
  for (const key of def.required) {
    if (decl[key] === undefined) fail('BAD_SHAPE', `view '${id}': ${type} needs shape.${key}`)
  }
  if (type === 'array2d' && decl.rows !== undefined && decl.cols !== undefined && decl.rows * decl.cols > LIMITS.maxGridCells) {
    fail('SHAPE_TOO_LARGE', `view '${id}': ${decl.rows}x${decl.cols} exceeds ${LIMITS.maxGridCells} cells`)
  }
  if (type === 'intervals' && decl.min !== undefined && decl.max !== undefined && decl.min >= decl.max) {
    fail('BAD_SHAPE', `view '${id}': min must be less than max`)
  }
  return decl
}

function shapeValue(id, key, kind, raw) {
  const where = `view '${id}' shape.${key}`
  const int = (max) => {
    const n = toInt(raw)
    if (!Number.isInteger(n) || n < 1) fail('BAD_SHAPE', `${where} must be a positive integer`)
    if (n > max) fail('SHAPE_TOO_LARGE', `${where} ${n} exceeds ${max}`)
    return n
  }
  switch (kind) {
    case 'size1d': return int(LIMITS.maxArray1d)
    case 'side': return int(LIMITS.maxGridSide)
    case 'heapCap': return int(LIMITS.maxHeap)
    case 'title':
      if (typeof raw !== 'string' || raw.length > 60) fail('BAD_SHAPE', `${where} must be a string of <=60 chars`)
      return raw
    case 'bool':
      if (typeof raw !== 'boolean') fail('BAD_SHAPE', `${where} must be a boolean`)
      return raw
    case 'num': {
      const n = typeof raw === 'bigint' ? Number(raw) : raw
      if (typeof n !== 'number' || !Number.isFinite(n)) fail('BAD_SHAPE', `${where} must be a finite number`)
      return n
    }
    case 'val': {
      const n = normalizeValue(raw)
      if (n === undefined || Array.isArray(n)) fail('BAD_SHAPE', `${where} must be a single value`)
      return n
    }
    default: fail('BAD_SHAPE', `${where}: unknown kind`)
  }
}

function sameDecl(a, b) {
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => a[k] === b[k])
}

/* 같은 id 재선언은 내용이 같으면 허용(함수 안 선언이 여러 번 실행되는 경우) */
export function mergeViewDecl(declsById, decl) {
  const prev = declsById.get(decl.id)
  if (prev) {
    if (!sameDecl(prev, decl)) fail('VIEW_REDECLARED', `view '${decl.id}' declared again with a different type or shape`)
    return false
  }
  if (declsById.size >= LIMITS.maxViews) fail('TOO_MANY_VIEWS', `at most ${LIMITS.maxViews} views`)
  declsById.set(decl.id, decl)
  return true
}

function isRecCell(v) {
  const t = typeof v
  return v === null || t === 'number' || t === 'boolean' || (t === 'string' && v.length <= LIMITS.maxString)
}

/* rec 프레임의 args.set 형식 검사. 값은 전체 값(스칼라나 배열) 또는 패치 { p, n? } 다.
   names: 이름 -> kind(meta.names). 주어지면 이름이 거기 있어야 한다 */
function validateRecFrame(frame, names) {
  const set = frame.args.set
  if (!set || typeof set !== 'object' || Array.isArray(set)) fail('BAD_FRAME', 'rec frame needs args.set object')
  const keys = Object.keys(set)
  if (!keys.length) fail('BAD_FRAME', 'rec frame needs at least one name')
  for (const name of keys) {
    if (!REC_NAME.test(name)) fail('BAD_FRAME', `rec name '${name}' is not an identifier of <=40 chars`)
    const kind = names ? names.get(name) : undefined
    if (names && !kind) fail('BAD_FRAME', `rec name '${name}' is not in meta.names`)
    const e = set[name]
    // refs 는 값 전체({ ids, nodes, parent, edges })만 기록한다. 그 전에 기록된 null 과 dict 쌍 목록도 받는다
    if (kind === 'refs') {
      if (e === null || Array.isArray(e) || (e && typeof e === 'object' && Array.isArray(e.nodes) && Array.isArray(e.edges))) continue
      fail('BAD_FRAME', `rec '${name}' of kind refs needs { ids, nodes, parent, edges }, null or dict pairs`)
    }
    if (isRecCell(e) || Array.isArray(e)) {
      if (kind && kind !== 'scalar' && !Array.isArray(e)) fail('BAD_FRAME', `rec '${name}' of kind ${kind} needs an array value`)
      if (kind === 'scalar' && Array.isArray(e)) fail('BAD_FRAME', `rec '${name}' of kind scalar needs a single value`)
      continue
    }
    if (!e || typeof e !== 'object' || !Array.isArray(e.p)) fail('BAD_FRAME', `rec '${name}' needs a value or a patch { p }`)
    if (kind && kind !== 'list' && kind !== 'table' && kind !== 'cube') fail('BAD_FRAME', `rec '${name}' of kind ${kind} cannot be patched`)
    const width = kind === 'cube' ? 4 : kind === 'table' ? 3 : 2
    if ('n' in e && (width !== 2 || !Number.isInteger(e.n) || e.n < 0 || e.n > LIMITS.maxRecItems)) fail('BAD_FRAME', `rec '${name}' patch n must be a list length`)
    for (const c of e.p) {
      if (!Array.isArray(c) || (kind && c.length !== width) || !c.slice(0, -1).every((i) => Number.isInteger(i) && i >= 0) || !isRecCell(c[c.length - 1])) {
        fail('BAD_FRAME', `rec '${name}' patch entries must be [index, value], [row, col, value] or [layer, row, col, value]`)
      }
    }
  }
}

/* 기록된 프레임 1개 검사(게이트 C 의 기록 스키마). group 은 안의 op 을 하나씩 본다 */
export function validateFrame(frame, declsById, names) {
  if (!frame || typeof frame.op !== 'string' || !frame.args || typeof frame.args !== 'object') {
    fail('BAD_FRAME', 'frame needs op and args')
  }
  if (frame.op === 'group') {
    const ops = frame.args.ops
    if (!Array.isArray(ops) || !ops.length) fail('BAD_FRAME', 'group frame needs a non-empty ops array')
    for (const sub of ops) {
      if (sub.op === 'group') fail('BAD_FRAME', 'group frames do not nest')
      validateFrame(sub, declsById, names)
    }
    return
  }
  if (frame.op === 'rec') {
    validateRecFrame(frame, names)
    return
  }
  const dot = frame.op.indexOf('.')
  const type = frame.op.slice(0, dot), verb = frame.op.slice(dot + 1)
  const decl = declsById.get(frame.args.v)
  if (!decl) fail('UNKNOWN_VIEW', `view '${frame.args.v}' was not declared with __t.view`)
  if (decl.type !== type) fail('BAD_VERB', `op ${frame.op} does not match view '${decl.id}' of type ${decl.type}`)
  const params = paramsOf(type, verb)
  if (!params) fail('BAD_VERB', `${verb} is not a verb of ${type}`)
  const positional = []
  for (const p of params) {
    if (!(p.name in frame.args)) {
      if (p.optional) break
      fail('BAD_ARGS', `${frame.op} is missing ${p.name}`)
    }
    positional.push(frame.args[p.name])
  }
  buildArgs(decl, verb, positional)
}

/* 봉투 전체 검사. 반환: 위반 목록(최대 maxViolations) */
export function validateTrace(envelope) {
  const out = []
  const declsById = new Map()
  try {
    for (const v of envelope?.meta?.views || []) mergeViewDecl(declsById, buildViewDecl(v.id, v.type, shapeOf(v)))
  } catch (e) {
    out.push(violationRecord(e, null))
    return out
  }
  const list = envelope?.meta?.names
  const names = Array.isArray(list) ? new Map(list.map((n) => [n && n.name, n && n.kind])) : null
  const frames = envelope?.frames || []
  for (let i = 0; i < frames.length && out.length < LIMITS.maxViolations; i++) {
    try { validateFrame(frames[i], declsById, names) } catch (e) { out.push(violationRecord(e, i)) }
  }
  return out
}

/* meta.views 의 선언에서 id, type 을 뺀 shape */
export function shapeOf(decl) {
  const s = {}
  for (const [k, v] of Object.entries(decl)) if (k !== 'id' && k !== 'type') s[k] = v
  return s
}

export function violationRecord(e, frameIndex, line) {
  const out = {
    code: e && e.code ? e.code : 'ERROR',
    message: e && e.message ? e.message : String(e),
    frame: frameIndex,
    line: line === undefined ? null : line,
  }
  if (e && typeof e.view === 'string') out.view = e.view
  return out
}
