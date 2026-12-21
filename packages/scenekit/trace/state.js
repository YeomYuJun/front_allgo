// 뷰 유형별 상태 초기화, 프레임 적용, 복제, 실제 값 대조.
// runtime.js(__verify)와 traceViews 렌더러가 같은 적용 규칙을 쓴다.
// Worker 안에서도 돌도록 DOM 과 다른 앱 모듈을 참조하지 않는다(schema.js 만 import).

import { normalizeValue, normalizeKey, LIMITS, TraceViolation, SYNC_TYPES, REC_NAME } from './schema.js'

export function keyOf(k) { return typeof k === 'number' ? `n:${k}` : `s:${k}` }

/* 선언의 칸 수. 크기를 생략하고 아직 sync 로 정하지 않은 뷰는 0 */
export function cellCount(decl) {
  if (decl.type === 'array1d') return decl.size || 0
  if (decl.type === 'array2d') return decl.rows && decl.cols ? decl.rows * decl.cols : 0
  return 0
}

/* 선언 하나의 빈 상태 */
export function initState(decl) {
  const fill = decl.fill === undefined ? null : decl.fill
  switch (decl.type) {
    case 'array1d':
    case 'array2d': {
      const n = cellCount(decl)
      const st = { values: new Array(n).fill(fill), tags: new Array(n).fill(null) }
      if (decl.type === 'array1d') st.pointers = {}
      return st
    }
    case 'graph':
      // nodes, edges 는 등장 순서를 유지하는 Map. 간선 키는 'u|v'(무방향이면 정렬)
      return { nodes: new Map(), edges: new Map(), visited: new Set(), dist: new Map(), current: null }
    case 'tree':
      return { nodes: new Map(), order: [], callStack: [] }
    case 'stack':
    case 'queue':
      return { items: [] }
    case 'heap':
      return { values: new Array(decl.capacity).fill(null), size: 0 }
    case 'map':
      return { entries: new Map(), tags: new Map() }
    case 'scalars':
      return { vars: new Map() }
    case 'intervals':
      return { items: new Map(), sweep: null }
    case 'log':
      return { text: null }
    default:
      return {}
  }
}

export function edgeKey(decl, u, v) {
  if (decl.directed) return `${keyOf(u)}|${keyOf(v)}`
  const a = keyOf(u), b = keyOf(v)
  return a <= b ? `${a}|${b}` : `${b}|${a}`
}

function ensureNode(st, id) {
  const k = keyOf(id)
  let n = st.nodes.get(k)
  if (!n) { n = { id, label: null, tag: null }; st.nodes.set(k, n) }
  return n
}

function ensureEdge(decl, st, u, v) {
  const k = edgeKey(decl, u, v)
  let e = st.edges.get(k)
  if (!e) { e = { u, v, w: null, tag: null }; st.edges.set(k, e) }
  ensureNode(st, u); ensureNode(st, v)
  return e
}

/* 프레임 op 하나(그룹 아님)를 상태에 적용한다. k 는 프레임 번호(0부터) */
export function applyOp(decl, st, verb, a, k) {
  switch (decl.type) {
    case 'array1d':
      if (verb === 'set') st.values[a.at] = a.value
      else if (verb === 'mark') st.tags[a.at] = a.tag
      else if (verb === 'unmark') st.tags[a.at] = null
      else if (verb === 'swap') {
        const v = st.values[a.i]; st.values[a.i] = st.values[a.j]; st.values[a.j] = v
        const t = st.tags[a.i]; st.tags[a.i] = st.tags[a.j]; st.tags[a.j] = t
      } else if (verb === 'pointer') {
        if (a.at === null) delete st.pointers[a.name]
        else st.pointers[a.name] = a.at
      }
      return
    case 'array2d': {
      const i = a.at[0] * decl.cols + a.at[1]
      if (verb === 'set') st.values[i] = a.value
      else if (verb === 'mark') st.tags[i] = a.tag
      else if (verb === 'unmark') st.tags[i] = null
      return
    }
    case 'graph':
      if (verb === 'node') { const n = ensureNode(st, a.id); if ('label' in a) n.label = a.label }
      else if (verb === 'edge') { const e = ensureEdge(decl, st, a.from, a.to); if ('w' in a) e.w = a.w }
      else if (verb === 'visit') { ensureNode(st, a.id); st.visited.add(keyOf(a.id)); st.current = a.id }
      else if (verb === 'relax') { ensureEdge(decl, st, a.from, a.to); st.dist.set(keyOf(a.to), a.value); st.current = a.to }
      else if (verb === 'mark') {
        if (Array.isArray(a.target)) ensureEdge(decl, st, a.target[0], a.target[1]).tag = a.tag
        else ensureNode(st, a.target).tag = a.tag
      }
      return
    case 'tree': {
      if (verb === 'child') {
        const key = keyOf(a.id)
        let n = st.nodes.get(key)
        if (!n) {
          n = { id: a.id, parent: a.parent === null ? null : keyOf(a.parent), label: null, value: null, tag: null, exited: false, children: [] }
          st.nodes.set(key, n); st.order.push(key)
          if (n.parent !== null) {
            const p = st.nodes.get(n.parent)
            if (p) p.children.push(key)
          }
        }
        if ('label' in a) n.label = a.label
      } else if (verb === 'call') {
        // 지금 열린 호출(없으면 뿌리)의 자식 노드를 만들고 들어간다. id 는 뷰 안의 순번이다
        const id = `#${st.order.length + 1}`
        const key = keyOf(id)
        const parent = st.callStack.length ? st.callStack[st.callStack.length - 1] : null
        st.nodes.set(key, { id, parent, label: 'label' in a ? a.label : '', value: null, tag: null, exited: false, children: [] })
        st.order.push(key)
        const p = parent === null ? null : st.nodes.get(parent)
        if (p) p.children.push(key)
        st.callStack.push(key)
      } else if (verb === 'ret') {
        // 가장 안쪽에 열린 호출에서 나온다. 열린 호출이 없으면 아무 일도 하지 않는다
        const n = st.callStack.length ? st.nodes.get(st.callStack.pop()) : null
        if (n) { n.exited = true; if ('value' in a) n.value = a.value }
      } else if (verb === 'enter') {
        st.callStack.push(keyOf(a.id))
      } else if (verb === 'exit') {
        const key = keyOf(a.id)
        const at = st.callStack.lastIndexOf(key)
        if (at >= 0) st.callStack.length = at
        const n = st.nodes.get(key)
        if (n) { n.exited = true; if ('value' in a) n.value = a.value }
      } else if (verb === 'mark') {
        const n = st.nodes.get(keyOf(a.id))
        if (n) n.tag = a.tag
      }
      return
    }
    case 'stack':
      if (verb === 'push') st.items.push(a.value)
      else if (verb === 'pop') st.items.pop()
      return
    case 'queue':
      if (verb === 'pushBack') st.items.push(a.value)
      else if (verb === 'pushFront') st.items.unshift(a.value)
      else if (verb === 'popFront') st.items.shift()
      else if (verb === 'popBack') st.items.pop()
      return
    case 'heap':
      if (verb === 'set') st.values[a.at] = a.value
      else if (verb === 'swap') { const v = st.values[a.i]; st.values[a.i] = st.values[a.j]; st.values[a.j] = v }
      else if (verb === 'size') st.size = a.n
      return
    case 'map': {
      const key = keyOf(a.key)
      if (verb === 'put') st.entries.set(key, { key: a.key, value: 'value' in a ? a.value : null })
      else if (verb === 'remove') st.entries.delete(key)
      else if (verb === 'mark') st.tags.set(key, { key: a.key, tag: a.tag })
      return
    }
    case 'scalars':
      st.vars.set(keyOf(a.name), { name: a.name, value: a.value, at: k })
      return
    case 'intervals':
      if (verb === 'add') {
        const prev = st.items.get(keyOf(a.id))
        st.items.set(keyOf(a.id), { id: a.id, s: a.s, e: a.e, tag: prev ? prev.tag : null })
      } else if (verb === 'mark') {
        const it = st.items.get(keyOf(a.id))
        if (it) it.tag = a.tag
      } else if (verb === 'sweep') st.sweep = a.x
      return
    case 'log':
      st.text = a.text
      return
  }
}

// JSON.stringify 는 NaN·Infinity·undefined 를 null 로 바꾸므로 그 값은 따로 이름을 붙여 비교한다([NaN] 과 [null] 은 다른 값)
const exactJson = (v) => JSON.stringify(v, (_, x) => (x === undefined ? '\u0000undefined' : typeof x === 'number' && !Number.isFinite(x) ? `\u0000${x}` : x))
const sameValue = (x, y) => Object.is(x, y) || (x !== null && y !== null && typeof x === 'object' && typeof y === 'object' && exactJson(x) === exactJson(y))

/*
 * 이 op 를 적용해도 뷰 상태가 그대로인가(scalars·map 의 같은 값, 같은 표시의 mark, 같은 자리의 pointer, 이미 있는 정점·간선의 재선언).
 * 트레이서가 이런 기록의 프레임을 내지 않는 데 쓴다. 판정하지 않는 동사와 유형은 false 다(프레임을 낸다).
 * 배열·격자 칸의 set 은 값이 같아도 false 다. 채움값 0 위에 계산 결과 0 을 쓰는 단계는 그 칸을 계산했다는 기록이라 남긴다.
 * scalars 는 같은 값이어도 상태의 at(마지막으로 쓴 프레임 번호)이 바뀌지만, 화면의 "방금 바뀐 값" 표시는 값이 바뀐 프레임을 가리키는 쪽이 맞으므로 같은 상태로 본다
 */
export function isNoOp(decl, st, verb, a) {
  if (!decl || !st || !a) return false
  switch (decl.type) {
    case 'array1d':
      if (verb === 'mark') return st.tags[a.at] === a.tag
      if (verb === 'unmark') return a.at < st.tags.length && (st.tags[a.at] === null || st.tags[a.at] === undefined)
      if (verb === 'swap') return a.i === a.j
      if (verb === 'pointer') return a.at === null ? !(a.name in st.pointers) : st.pointers[a.name] === a.at
      return false
    case 'array2d': {
      if (!Array.isArray(a.at)) return false
      const i = a.at[0] * decl.cols + a.at[1]
      if (verb === 'mark') return st.tags[i] === a.tag
      if (verb === 'unmark') return i < st.tags.length && (st.tags[i] === null || st.tags[i] === undefined)
      return false
    }
    case 'graph': {
      if (verb === 'node') {
        const n = st.nodes.get(keyOf(a.id))
        return !!n && (!('label' in a) || sameValue(n.label, a.label))
      }
      if (verb === 'edge') {
        const e = st.edges.get(edgeKey(decl, a.from, a.to))
        return !!e && (!('w' in a) || sameValue(e.w, a.w))
      }
      return false
    }
    case 'map': {
      if (verb !== 'put') return false
      const e = st.entries.get(keyOf(a.key))
      return !!e && sameValue(e.value, 'value' in a ? a.value : null)
    }
    case 'scalars': {
      const v = st.vars.get(keyOf(a.name))
      return !!v && sameValue(v.value, a.value)
    }
    default:
      return false
  }
}

/* 프레임(그룹 포함)을 뷰별 상태 Map(states: id -> state)에 적용한다 */
export function applyFrame(declsById, states, frame, k) {
  const ops = frame.op === 'group' ? frame.args.ops : [frame]
  for (const f of ops) {
    if (f.op === 'rec') continue
    const decl = declsById.get(f.args.v)
    const st = states.get(f.args.v)
    if (!decl || !st) continue
    applyOp(decl, st, f.op.slice(f.op.indexOf('.') + 1), f.args, k)
  }
}

export function initStates(decls) {
  const states = new Map()
  for (const d of decls) states.set(d.id, initState(d))
  return states
}

/* 스냅샷용 깊은 복제. 값은 원시값이나 원시값 배열뿐이라 구조만 따라 복사한다 */
export function cloneState(type, st) {
  switch (type) {
    case 'array1d': return { values: st.values.slice(), tags: st.tags.slice(), pointers: { ...st.pointers } }
    case 'array2d': return { values: st.values.slice(), tags: st.tags.slice() }
    case 'graph': {
      const nodes = new Map(), edges = new Map()
      for (const [k, n] of st.nodes) nodes.set(k, { ...n })
      for (const [k, e] of st.edges) edges.set(k, { ...e })
      return { nodes, edges, visited: new Set(st.visited), dist: new Map(st.dist), current: st.current }
    }
    case 'tree': {
      const nodes = new Map()
      for (const [k, n] of st.nodes) nodes.set(k, { ...n, children: n.children.slice() })
      return { nodes, order: st.order.slice(), callStack: st.callStack.slice() }
    }
    case 'stack':
    case 'queue': return { items: st.items.slice() }
    case 'heap': return { values: st.values.slice(), size: st.size }
    case 'map': {
      const entries = new Map(), tags = new Map()
      for (const [k, e] of st.entries) entries.set(k, { ...e })
      for (const [k, t] of st.tags) tags.set(k, { ...t })
      return { entries, tags }
    }
    case 'scalars': {
      const vars = new Map()
      for (const [k, v] of st.vars) vars.set(k, { ...v })
      return { vars }
    }
    case 'intervals': {
      const items = new Map()
      for (const [k, it] of st.items) items.set(k, { ...it })
      return { items, sweep: st.sweep }
    }
    case 'log': return { text: st.text }
    default: return {}
  }
}

export function cloneStates(declsById, states) {
  const out = new Map()
  for (const [id, st] of states) out.set(id, cloneState(declsById.get(id).type, st))
  return out
}

// __verify 로 대조할 수 있는 유형
export const VERIFIABLE = new Set(['array1d', 'array2d', 'map', 'scalars', 'stack', 'queue', 'heap'])

export function same(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((x, i) => same(x, b[i]))
  }
  if (typeof a === 'number' && typeof b === 'number') return a === b || (Number.isNaN(a) && Number.isNaN(b))
  return a === b
}

function show(v) {
  try { return JSON.stringify(v) ?? String(v) } catch { return String(v) }
}

/* 실제 값 하나를 기록 값 형식으로. 배열 원소는 하나씩 정규화하므로 64 상한에 걸리지 않는다 */
function norm(v) {
  if (v === undefined) return null
  const n = normalizeValue(v)
  return n === undefined ? { unsupported: Object.prototype.toString.call(v) } : n
}

function toList(v) {
  if (Array.isArray(v)) return v
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v)
  return null
}

function compareList(expect, actualList, what) {
  if (!actualList) return `${what}: actual value is not an array`
  if (actualList.length !== expect.length) return `${what}: length ${actualList.length}, view has ${expect.length}`
  for (let i = 0; i < expect.length; i++) {
    const got = norm(actualList[i])
    if (!same(expect[i], got)) return `${what}[${i}]: actual ${show(got)}, view has ${show(expect[i])}`
  }
  return null
}

function mapEntriesOf(actual) {
  if (actual instanceof Map) return [...actual.entries()].map(([k, v]) => [String(k), v, true])
  if (actual instanceof Set) return [...actual.values()].map((k) => [String(k), null, false])
  if (actual && typeof actual === 'object' && !Array.isArray(actual)) return Object.entries(actual).map(([k, v]) => [k, v, true])
  return null
}

/* 배열에 묶인 map 뷰에서 비어 있다고 보는 칸. shape.empty 가 있으면 정규화한 값이 그와 같은 칸도 빈 칸이다 */
function isEmptyCell(v, decl) {
  if (v === undefined || v === null || v === false || v === '' || v === 0 || v === 0n) return true
  return decl.empty !== undefined && same(norm(v), decl.empty)
}

/* 배열에 묶인 map 뷰: 인덱스를 키로 보고, 빈 칸이 아닌 칸은 모두 뷰에 있어야 하며 뷰의 키는 같은 값이어야 한다.
   값 없이 put 한 키는 그 칸이 비어 있지 않은지만 본다 */
function compareIndexedMap(decl, st, list) {
  const view = new Map()
  for (const e of st.entries.values()) {
    const i = typeof e.key === 'number' ? e.key : Number(e.key)
    if (!Number.isInteger(i) || i < 0 || i >= list.length) return `${decl.id}: key ${show(e.key)} is not an index of the array (length ${list.length})`
    view.set(i, e.value)
  }
  for (const [i, v] of view) {
    if (v === null) {
      if (isEmptyCell(list[i], decl)) return `${decl.id}[${i}]: array cell is empty, view has the key`
    } else if (!same(v, norm(list[i]))) return `${decl.id}[${i}]: actual ${show(norm(list[i]))}, view has ${show(v)}`
  }
  for (let i = 0; i < list.length; i++) {
    if (!isEmptyCell(list[i], decl) && !view.has(i)) return `${decl.id}: key ${i} missing in view (actual ${show(norm(list[i]))})`
  }
  return null
}

/* 뷰 상태와 프로그램의 실제 값을 비교한다. 반환: 불일치 사유 문자열, 일치하면 null */
export function compareState(decl, st, actual) {
  switch (decl.type) {
    case 'array1d': {
      const list = decl.chars && typeof actual === 'string' ? actual.split('') : toList(actual)
      return compareList(st.values, list, decl.id)
    }
    case 'array2d': {
      const rows = toList(actual)
      if (!rows) return `${decl.id}: actual value is not an array`
      const nr = decl.rows && decl.cols ? decl.rows : 0
      if (rows.length !== nr) return `${decl.id}: ${rows.length} rows, view has ${nr}`
      for (let r = 0; r < nr; r++) {
        const row = typeof rows[r] === 'string' ? rows[r].split('') : toList(rows[r])
        const why = compareList(st.values.slice(r * decl.cols, (r + 1) * decl.cols), row, `${decl.id}[${r}]`)
        if (why) return why
      }
      return null
    }
    case 'stack':
    case 'queue':
      return compareList(st.items, toList(actual), decl.id)
    case 'heap':
      return compareList(st.values.slice(0, st.size), toList(actual), decl.id)
    case 'map': {
      const list = toList(actual)
      if (list) return compareIndexedMap(decl, st, list)
      const entries = mapEntriesOf(actual)
      if (!entries) return `${decl.id}: actual value is not a Map, Set, object or array`
      if (entries.length !== st.entries.size) return `${decl.id}: ${entries.length} keys, view has ${st.entries.size}`
      const byKey = new Map()
      for (const e of st.entries.values()) byKey.set(String(e.key), e.value)
      for (const [k, v, hasValue] of entries) {
        if (!byKey.has(k)) return `${decl.id}: key ${k} missing in view`
        if (hasValue && !same(byKey.get(k), norm(v))) return `${decl.id}[${k}]: actual ${show(norm(v))}, view has ${show(byKey.get(k))}`
      }
      return null
    }
    case 'scalars': {
      const vars = [...st.vars.values()]
      if (actual && typeof actual === 'object' && !Array.isArray(actual)) {
        for (const x of vars) {
          const got = norm(actual[x.name])
          if (!same(x.value, got)) return `${decl.id}.${x.name}: actual ${show(got)}, view has ${show(x.value)}`
        }
        return null
      }
      if (vars.length !== 1) return `${decl.id}: a single value can only be compared with a view of one variable`
      return same(vars[0].value, norm(actual)) ? null : `${decl.id}.${vars[0].name}: actual ${show(norm(actual))}, view has ${show(vars[0].value)}`
    }
    default:
      return `${decl.type} views are not compared`
  }
}

// ---------- __t.sync: 변수의 현재 값과 뷰 상태의 차이 ----------

function syncFail(code, message) { throw new TraceViolation(code, message) }

/* 비교할 칸 수를 계수기에 더한다. 한 실행의 합이 상한을 넘으면 기록을 끝낸다 */
function charge(meter, n, who = '__t.sync') {
  meter.cells += n
  if (meter.cells > LIMITS.maxSyncCells) syncFail('SYNC_BUDGET', `${who} compared more than ${LIMITS.maxSyncCells} cells in one run`)
}

/* 원소 하나를 기록 값으로. undefined 는 null */
function syncCell(v, where) {
  if (v === undefined) return null
  const n = normalizeValue(v)
  if (n === undefined) syncFail('BAD_VALUE', `${where}: value must be number, string(<=${LIMITS.maxString}), boolean, BigInt, null or an array of <=${LIMITS.maxArrayValue} of those`)
  return n
}

function plainObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const p = Object.getPrototypeOf(v)
  return p === Object.prototype || p === null
}

/* 객체 키. 정수 표기 문자열은 수로 바꿔 put 으로 넣은 수 키와 같은 키가 되게 한다 */
function objectKey(k) {
  return /^(0|-?[1-9]\d{0,14})$/.test(k) ? Number(k) : normalizeKey(k)
}

function syncList(value, where) {
  const list = toList(value)
  if (!list) syncFail('BAD_VALUE', `${where}: value must be an array or a typed array`)
  return list
}

/* 공통 앞부분 길이 */
function commonPrefix(a, b) {
  const n = Math.min(a.length, b.length)
  let p = 0
  while (p < n && same(a[p], b[p])) p++
  return p
}

/*
 * sync 한 번의 차이를 계산한다. 상태는 바꾸지 않는다.
 * 반환: { ops: [[verb, positional]], size }. size 는 크기를 생략한 뷰에 이번에 정할 shape 키({ size } 또는 { rows, cols }), 아니면 null
 * meter: 한 실행의 비교 칸 수 계수기({ cells })
 */
export function syncDiff(decl, st, value, meter) {
  const where = `${decl.type}.sync('${decl.id}')`
  if (!SYNC_TYPES.has(decl.type)) syncFail('BAD_VERB', `sync is not available for ${decl.type} (view '${decl.id}')`)
  const fill = decl.fill === undefined ? null : decl.fill
  const ops = []
  switch (decl.type) {
    case 'array1d': {
      const list = decl.chars && typeof value === 'string' ? value.split('') : syncList(value, where)
      charge(meter, list.length)
      let size = null
      let base = st.values
      if (decl.size === undefined) {
        if (!list.length) return { ops, size: null }
        if (list.length > LIMITS.maxArray1d) syncFail('SHAPE_TOO_LARGE', `${where}: length ${list.length} exceeds ${LIMITS.maxArray1d}`)
        size = { size: list.length }
        base = new Array(list.length).fill(fill)
      } else if (list.length !== decl.size) {
        syncFail('SYNC_MISMATCH', `${where}: value has length ${list.length}, view size is ${decl.size}`)
      }
      for (let i = 0; i < list.length; i++) {
        const v = syncCell(list[i], `${where}[${i}]`)
        if (!same(base[i], v)) ops.push(['set', [i, v]])
      }
      return { ops, size }
    }
    case 'array2d': {
      const rows = syncList(value, where).map((r, i) => (typeof r === 'string' ? r.split('') : syncList(r, `${where}[${i}]`)))
      const R = rows.length
      const C = R ? rows[0].length : 0
      if (rows.some((r) => r.length !== C)) syncFail('SYNC_MISMATCH', `${where}: rows have different lengths`)
      charge(meter, R * C)
      let size = null
      let base = st.values
      if (decl.rows === undefined || decl.cols === undefined) {
        if ((decl.rows !== undefined && decl.rows !== R) || (decl.cols !== undefined && decl.cols !== C)) {
          syncFail('SYNC_MISMATCH', `${where}: value is ${R}x${C}, view is ${decl.rows ?? '?'}x${decl.cols ?? '?'}`)
        }
        if (!R || !C) return { ops, size: null }
        if (R > LIMITS.maxGridSide || C > LIMITS.maxGridSide || R * C > LIMITS.maxGridCells) {
          syncFail('SHAPE_TOO_LARGE', `${where}: ${R}x${C} exceeds ${LIMITS.maxGridSide} per side or ${LIMITS.maxGridCells} cells`)
        }
        size = { rows: R, cols: C }
        base = new Array(R * C).fill(fill)
      } else if (R !== decl.rows || C !== decl.cols) {
        syncFail('SYNC_MISMATCH', `${where}: value is ${R}x${C}, view is ${decl.rows}x${decl.cols}`)
      }
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          const v = syncCell(rows[r][c], `${where}[${r}][${c}]`)
          if (!same(base[r * C + c], v)) ops.push(['set', [[r, c], v]])
        }
      }
      return { ops, size }
    }
    case 'map': {
      // 원하는 항목: keyOf -> [key, value, hasValue]
      const want = new Map()
      const list = toList(value)
      if (list) {
        charge(meter, list.length)
        for (let i = 0; i < list.length; i++) {
          if (!isEmptyCell(list[i], decl)) want.set(keyOf(i), [i, syncCell(list[i], `${where}[${i}]`), true])
        }
      } else if (value instanceof Map) {
        charge(meter, value.size)
        for (const [k, v] of value) {
          const key = normalizeKey(k)
          if (key === undefined) syncFail('BAD_VALUE', `${where}: Map keys must be strings, finite numbers or BigInt`)
          want.set(keyOf(key), [key, syncCell(v, `${where}[${String(key)}]`), true])
        }
      } else if (value instanceof Set) {
        charge(meter, value.size)
        for (const k of value) {
          const key = normalizeKey(k)
          if (key === undefined) syncFail('BAD_VALUE', `${where}: Set items must be strings, finite numbers or BigInt`)
          want.set(keyOf(key), [key, null, false])
        }
      } else if (plainObject(value)) {
        const entries = Object.entries(value)
        charge(meter, entries.length)
        for (const [k, v] of entries) {
          const key = objectKey(k)
          if (key === undefined) syncFail('BAD_VALUE', `${where}: key ${k} is longer than ${LIMITS.maxString}`)
          want.set(keyOf(key), [key, syncCell(v, `${where}[${k}]`), true])
        }
      } else {
        syncFail('BAD_VALUE', `${where}: value must be a Map, Set, plain object or array`)
      }
      charge(meter, st.entries.size)
      for (const [k, [key, v, hasValue]] of want) {
        const cur = st.entries.get(k)
        if (hasValue) { if (!cur || !same(cur.value, v)) ops.push(['put', [key, v]]) }
        else if (!cur) ops.push(['put', [key]])
      }
      for (const [k, cur] of st.entries) if (!want.has(k)) ops.push(['remove', [cur.key]])
      return { ops, size: null }
    }
    case 'stack': {
      const list = syncList(value, where)
      charge(meter, list.length + st.items.length)
      const next = list.map((v, i) => syncCell(v, `${where}[${i}]`))
      const p = commonPrefix(st.items, next)
      for (let i = st.items.length; i > p; i--) ops.push(['pop', []])
      for (let i = p; i < next.length; i++) ops.push(['push', [next[i]]])
      return { ops, size: null }
    }
    case 'queue': {
      const list = syncList(value, where)
      const old = st.items
      charge(meter, list.length + old.length)
      const next = list.map((v, i) => syncCell(v, `${where}[${i}]`))
      // 앞에서 k 개를 빼고 뒤에 붙인 꼴(가장 작은 k)
      let k = -1
      for (let s = 0; s < old.length && k < 0; s++) {
        const m = old.length - s
        if (m > next.length) continue
        let j = 0
        while (j < m && same(old[s + j], next[j])) j++
        charge(meter, j + 1)
        if (j === m) k = s
      }
      const p = commonPrefix(old, next)
      const front = k >= 0 ? k + (next.length - (old.length - k)) : Infinity
      const back = (old.length - p) + (next.length - p)
      if (front < back) {
        for (let i = 0; i < k; i++) ops.push(['popFront', []])
        for (let i = old.length - k; i < next.length; i++) ops.push(['pushBack', [next[i]]])
      } else {
        for (let i = old.length; i > p; i--) ops.push(['popBack', []])
        for (let i = p; i < next.length; i++) ops.push(['pushBack', [next[i]]])
      }
      return { ops, size: null }
    }
    case 'heap': {
      const list = syncList(value, where)
      if (list.length > decl.capacity) syncFail('OUT_OF_RANGE', `${where}: length ${list.length} exceeds capacity ${decl.capacity}`)
      charge(meter, list.length)
      for (let i = 0; i < list.length; i++) {
        const v = syncCell(list[i], `${where}[${i}]`)
        if (!same(st.values[i], v)) ops.push(['set', [i, v]])
      }
      if (st.size !== list.length) ops.push(['size', [list.length]])
      return { ops, size: null }
    }
    case 'scalars': {
      if (!plainObject(value)) syncFail('BAD_VALUE', `${where}: value must be a plain object of name: value`)
      const entries = Object.entries(value)
      charge(meter, entries.length)
      for (const [name, v] of entries) {
        const val = syncCell(v, `${where}.${name}`)
        const cur = st.vars.get(keyOf(name))
        if (!cur || !same(cur.value, val)) ops.push(['set', [name, val]])
      }
      return { ops, size: null }
    }
  }
  return { ops, size: null }
}

// ---------- __t.rec: 이름 붙은 값 기록 ----------

function recFail(code, message) { throw new TraceViolation(code, message) }

// 빈 배열로 먼저 기록된 이름이 나중에 가질 수 있는 kind
const REC_ARRAY_KINDS = new Set(['list', 'table', 'records', 'cube', 'refs'])

/* 스칼라 하나를 기록 값으로. 스칼라가 아니면 undefined */
function recScalar(v) {
  const t = typeof v
  if (v === null || t === 'number' || t === 'boolean') return v
  if (t === 'bigint') return v.toString(10)
  if (t === 'string') return v.length <= LIMITS.maxString ? v : undefined
  return undefined
}

/* 스칼라 목록을 스칼라 배열로 복사한다 */
function recRow(list, where) {
  const out = new Array(list.length)
  for (let i = 0; i < list.length; i++) {
    const s = recScalar(list[i])
    if (s === undefined) recFail('REC_VALUE', `${where}[${i}]: items must be numbers, booleans, null, BigInt or strings of <=${LIMITS.maxString}`)
    out[i] = s
  }
  return out
}

function recCount(where, n, max) {
  if (n > max) recFail('REC_TOO_LARGE', `${where}: ${n} items exceeds ${max}`)
}

/* 3단 배열(층, 행, 칸)을 복사한다. 층은 행의 배열이어야 한다 */
function recCube(v, where) {
  if (v.length > LIMITS.maxRecRows) recFail('REC_TOO_LARGE', `${where}: ${v.length} layers exceeds ${LIMITS.maxRecRows}`)
  let cells = 0
  return v.map((layer, i) => {
    if (!Array.isArray(layer)) recFail('REC_VALUE', `${where}[${i}]: every layer must be an array of rows`)
    if (layer.length > LIMITS.maxRecRows) recFail('REC_TOO_LARGE', `${where}[${i}]: ${layer.length} rows exceeds ${LIMITS.maxRecRows}`)
    return layer.map((r, j) => {
      const row = toList(r)
      if (!row) recFail('REC_VALUE', `${where}[${i}][${j}]: every row of a layer must be an array`)
      cells += row.length
      if (cells > LIMITS.maxRecCells) recFail('REC_TOO_LARGE', `${where}: more than ${LIMITS.maxRecCells} cells`)
      return recRow(row, `${where}[${i}][${j}]`)
    })
  })
}

/* 참조 구조의 노드가 될 수 있는 값: 배열, Map, Set, 형식 배열이 아닌 객체 */
function nodeLike(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Map) && !(x instanceof Set) && !ArrayBuffer.isView(x)
}

/* 클래스 인스턴스이거나, 다른 객체를 필드나 배열 필드나 Map 필드로 가리키는 노드. 자식이 아직 없는 빈 배열, 빈 Map 필드도 센다 */
function refNode(x) {
  if (!nodeLike(x)) return false
  if (!plainObject(x)) return true
  return Object.keys(x).some((k) => {
    const y = x[k]
    if (Array.isArray(y)) return !y.length || y.some(nodeLike)
    if (y instanceof Map) return !y.size || [...y.values()].some(nodeLike)
    return nodeLike(y)
  })
}

/* 노드에 쓸 값: 스칼라 필드가 하나면 그 값, 여럿이면 REF_VALUE_KEYS 순, 그것도 없으면 첫 스칼라 필드. scalars 는 [필드, 값] 목록 */
function refDisplay(scalars) {
  const named = scalars.length > 1 ? REF_VALUE_KEYS.map((k) => scalars.find((p) => p[0] === k)).find(Boolean) : null
  return named ? named[1] : scalars.length ? scalars[0][1] : null
}

/* dict 로 기록된 값([키, 값] 쌍)을 노드 하나짜리 참조 구조로. 다른 객체를 가리키기 전의 노드가 dict 로 기록된 프레임을 재생할 때 쓴다 */
export function refsFromPairs(pairs) {
  const scalars = (Array.isArray(pairs) ? pairs : []).filter((p) => Array.isArray(p) && p[1] !== null)
  return { ids: [-1], nodes: [refDisplay(scalars)], parent: [-1], edges: [] }
}

// 노드 안에 쓸 값을 고를 때 먼저 보는 필드 이름
const REF_VALUE_KEYS = ['val', 'value', 'key', 'data', 'ch', 'char', 'c', 'name', 'id', 'label', 'x']
export const EMPTY_REFS = Object.freeze({ ids: [], nodes: [], parent: [], edges: [] })

/*
 * 객체 참조로 이어진 구조를 roots 에서 너비 우선으로 따라가 노드와 간선으로 펼친다.
 * 반환: { ids, nodes, parent, edges }. 배열의 색인이 노드 번호이고 ids 는 실행 동안 같은 객체에 같은 번호(reg 가 준다)다.
 * nodes 는 노드에 쓸 값(refDisplay),
 * parent 는 처음 닿은 쪽의 노드 번호(뿌리는 -1), edges 는 [from, to, 필드 이름이나 색인이나 키] 다.
 * 객체 필드, 객체 배열 필드, Map 필드, 값이 모두 객체인 일반 객체 필드를 따라간다.
 */
function recRefs(roots, where, reg) {
  const order = [], pos = new Map(), parent = [], edges = []
  const visit = (o, from) => {
    if (pos.has(o)) return pos.get(o)
    if (order.length >= LIMITS.maxRefNodes) recFail('REC_TOO_LARGE', `${where}: more than ${LIMITS.maxRefNodes} linked objects`)
    pos.set(o, order.length); order.push(o); parent.push(from)
    return order.length - 1
  }
  for (const r of roots) if (nodeLike(r)) visit(r, -1)
  const nodes = []
  for (let u = 0; u < order.length; u++) {
    const o = order[u]
    const scalars = []
    const link = (x, label) => { if (nodeLike(x)) edges.push([u, visit(x, u), label]) }
    for (const k of Object.keys(o)) {
      const x = o[k]
      if (x === null || x === undefined) continue
      const s = recScalar(x)
      if (s !== undefined) { scalars.push([k, s]); continue }
      if (Array.isArray(x)) x.forEach((y, i) => link(y, i))
      else if (x instanceof Map) { for (const [mk, y] of x) link(y, recScalar(mk) ?? null) }
      else if (plainObject(x) && Object.keys(x).length && Object.keys(x).every((mk) => x[mk] === null || nodeLike(x[mk]))) { for (const mk of Object.keys(x)) link(x[mk], mk) }
      else link(x, k)
    }
    nodes.push(refDisplay(scalars))
  }
  const ids = order.map((o) => {
    let id = reg.map.get(o)
    if (id === undefined) { id = reg.next++; reg.map.set(o, id) }
    return id
  })
  return { ids, nodes, parent, edges }
}

/*
 * __t.rec 값 하나를 복사해 정규화한다. 반환: { kind, value }. 빈 배열은 kind 가 null 이다.
 * 받지 않는 값은 REC_VALUE, 한도를 넘으면 REC_TOO_LARGE 를 던진다.
 * reg: 참조 구조의 객체에 번호를 매기는 { map: WeakMap, next }. 실행 동안 하나를 넘기면 같은 객체의 번호가 유지된다.
 * asRefs: 이 이름이 이미 참조 구조로 기록됐으면 참. 다른 객체를 가리키지 않는 노드(잎)도 참조 구조로 받는다.
 */
export function normalizeRecValue(v, name, reg = { map: new WeakMap(), next: 0 }, asRefs = false) {
  const where = `rec '${name}'`
  const s = recScalar(v)
  if (s !== undefined) return { kind: 'scalar', value: s }
  // 다른 객체를 가리키지 않는 노드(잎)는 이미 번호가 있는 객체일 때도 참조 구조로 받는다(구조 안을 가리키는 포인터 변수)
  if (refNode(v) || (nodeLike(v) && (asRefs || reg.map.has(v)))) return { kind: 'refs', value: recRefs([v], where, reg) }
  if (asRefs && Array.isArray(v) && v.some(nodeLike)) return { kind: 'refs', value: recRefs(v, where, reg) }
  if (Array.isArray(v) && v.some(refNode)) return { kind: 'refs', value: recRefs(v, where, reg) }
  if (v instanceof Map && [...v.values()].some(nodeLike)) return { kind: 'refs', value: recRefs([...v.values()], where, reg) }
  if (Array.isArray(v)) {
    if (!v.length) return { kind: null, value: [] }
    const first = v[0]
    if (Array.isArray(first) && first.length && toList(first[0])) return { kind: 'cube', value: recCube(v, where) }
    if (toList(first)) {
      if (v.length > LIMITS.maxRecRows) recFail('REC_TOO_LARGE', `${where}: ${v.length} rows exceeds ${LIMITS.maxRecRows}`)
      const rows = new Array(v.length)
      let cells = 0
      for (let i = 0; i < v.length; i++) {
        const row = toList(v[i])
        if (!row) recFail('REC_VALUE', `${where}[${i}]: every row of a table must be an array`)
        cells += row.length
        if (cells > LIMITS.maxRecCells) recFail('REC_TOO_LARGE', `${where}: more than ${LIMITS.maxRecCells} cells`)
        rows[i] = recRow(row, `${where}[${i}]`)
      }
      return { kind: 'table', value: rows }
    }
    recCount(where, v.length, LIMITS.maxRecItems)
    if (plainObject(first)) {
      const out = new Array(v.length)
      for (let i = 0; i < v.length; i++) {
        const o = v[i]
        if (!plainObject(o)) recFail('REC_VALUE', `${where}[${i}]: every record must be a plain object`)
        const keys = Object.keys(o)
        if (keys.length > LIMITS.maxRecFields) recFail('REC_VALUE', `${where}[${i}]: a record has at most ${LIMITS.maxRecFields} fields`)
        const r = {}
        for (const k of keys) {
          const x = recScalar(o[k])
          if (x === undefined) recFail('REC_VALUE', `${where}[${i}].${k}: record fields must be scalars`)
          r[k] = x
        }
        out[i] = r
      }
      return { kind: 'records', value: out }
    }
    return { kind: 'list', value: recRow(v, where) }
  }
  const typed = toList(v)
  if (typed) {
    recCount(where, typed.length, LIMITS.maxRecItems)
    return { kind: 'list', value: recRow(typed, where) }
  }
  if (v instanceof Set) {
    recCount(where, v.size, LIMITS.maxRecItems)
    return { kind: 'list', value: recRow([...v], where) }
  }
  if (v instanceof Map || plainObject(v)) {
    const isMap = v instanceof Map
    recCount(where, isMap ? v.size : Object.keys(v).length, LIMITS.maxRecItems)
    const pairs = []
    for (const [k, x] of isMap ? v.entries() : Object.entries(v)) {
      const key = isMap ? normalizeKey(k) : k
      if (key === undefined) recFail('REC_VALUE', `${where}: Map keys must be strings, finite numbers or BigInt`)
      const val = recScalar(x)
      if (val === undefined) recFail('REC_VALUE', `${where}[${String(key)}]: dictionary values must be scalars`)
      pairs.push([key, val])
    }
    return { kind: 'dict', value: pairs }
  }
  recFail('REC_VALUE', `${where}: value must be a scalar, an array of scalars, an array of arrays, a Map or plain object of scalars, or an array of plain objects`)
}

/* 이름의 기존 kind(처음이면 undefined, 빈 배열만 기록했으면 null)와 새 값의 kind 로 정할 kind. 맞지 않으면 REC_KIND */
export function resolveRecKind(prevKind, nextKind, name) {
  if (nextKind === null) {
    if (prevKind === undefined || prevKind === null || REC_ARRAY_KINDS.has(prevKind)) return prevKind ?? null
  } else if (prevKind === undefined || prevKind === nextKind || (prevKind === null && REC_ARRAY_KINDS.has(nextKind))) {
    return nextKind
  }
  recFail('REC_KIND', `rec '${name}' was ${prevKind ?? 'an empty array'}, now ${nextKind ?? 'an empty array'}; a name keeps one kind in a run`)
}

/* 정규화한 rec 값끼리 비교한다(배열은 원소별, 객체는 키 순서와 값) */
function sameRecValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameRecValue(a[i], b[i])) return false
    return true
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b)
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]))
  }
  return same(a, b)
}

function recCells(kind, value) {
  if (kind === 'scalar') return 1
  if (kind === 'refs') return value.nodes.length + value.edges.length
  if (kind === 'cube') return value.reduce((n, l) => n + l.reduce((m, r) => m + r.length, 0), 0)
  if (kind === 'table') return value.reduce((n, r) => n + r.length, 0)
  if (kind === 'records') return value.reduce((n, r) => n + Object.keys(r).length, 0)
  return value.length
}

/*
 * 직전 값(prev: { kind, value } 또는 undefined)과 새 값의 차이를 args.set 항목으로 만든다.
 * 반환: 같으면 null, 다르면 { e }. e 는 전체 값이거나 패치다.
 * 패치: list 는 { p: [[i, v]...], n? }(n 은 길이가 바뀐 때 새 길이), table 은 행 수와 행 길이가 같을 때 { p: [[r, c, v]...] },
 * cube 는 모양이 같을 때 { p: [[층, r, c, v]...] }. refs 는 늘 전체 값이다.
 * 비교한 칸 수를 meter 에 더한다.
 */
export function recEntry(prev, kind, value, meter) {
  if (!prev) return { e: value }
  charge(meter, recCells(kind, value), '__t.sync and __t.rec')
  if (kind === 'list' && prev.kind === 'list') {
    const a = prev.value, p = []
    for (let i = 0; i < value.length; i++) if (i >= a.length || !same(a[i], value[i])) p.push([i, value[i]])
    if (!p.length && a.length === value.length) return null
    if (p.length * 2 > value.length) return { e: value }
    return { e: a.length === value.length ? { p } : { p, n: value.length } }
  }
  const a = prev.value
  if (kind === 'table' && prev.kind === 'table' && a.length === value.length && a.every((r, i) => r.length === value[i].length)) {
    const p = []
    let cells = 0
    for (let r = 0; r < value.length; r++) {
      for (let c = 0; c < value[r].length; c++) if (!same(a[r][c], value[r][c])) p.push([r, c, value[r][c]])
      cells += value[r].length
    }
    if (!p.length) return null
    return { e: p.length * 2 > cells ? value : { p } }
  }
  if (kind === 'refs') {
    if (prev.kind !== 'refs' || !a) return { e: value }
    return ['ids', 'nodes', 'parent', 'edges'].every((k) => same(a[k], value[k])) ? null : { e: value }
  }
  if (kind === 'cube' && prev.kind === 'cube' && a.length === value.length
    && a.every((l, i) => l.length === value[i].length && l.every((r, j) => r.length === value[i][j].length))) {
    const p = []
    let cells = 0
    value.forEach((l, i) => l.forEach((r, j) => {
      for (let c = 0; c < r.length; c++) if (!same(a[i][j][c], r[c])) p.push([i, j, c, r[c]])
      cells += r.length
    }))
    if (!p.length) return null
    return { e: p.length * 2 > cells ? value : { p } }
  }
  return sameRecValue(a, value) ? null : { e: value }
}

/* 재생용 사본. 패치가 제자리에서 바꾸는 list, table 만 복사한다 */
export function cloneRecValue(kind, value) {
  if (!Array.isArray(value)) return value
  if (kind === 'cube') return value.map((l) => l.map((r) => r.slice()))
  if (kind === 'table') return value.map((r) => r.slice())
  return kind === 'list' ? value.slice() : value
}

export function cloneRecValues(values) {
  const out = new Map()
  for (const [name, x] of values) out.set(name, { kind: x.kind, value: cloneRecValue(x.kind, x.value) })
  return out
}

/* rec 프레임의 args.set 을 값 저장소(Map: 이름 -> { kind, value })에 적용한다. kinds: 이름 -> kind(meta.names) */
export function applyRecSet(values, set, kinds) {
  for (const name of Object.keys(set)) {
    if (!REC_NAME.test(name)) continue
    const e = set[name]
    const kind = kinds.get(name) || 'list'
    if (kind === 'refs') { values.set(name, { kind, value: Array.isArray(e) ? refsFromPairs(e) : e }); continue }
    if (e !== null && typeof e === 'object' && !Array.isArray(e)) {
      const cur = values.get(name)
      if (!cur || !Array.isArray(cur.value) || !Array.isArray(e.p)) continue
      const v = cur.value
      if (kind === 'cube') {
        for (const [i, r, c, x] of e.p) if (Array.isArray(v[i]) && Array.isArray(v[i][r])) v[i][r][c] = x
      } else if (kind === 'table') {
        for (const [r, c, x] of e.p) if (Array.isArray(v[r])) v[r][c] = x
      } else {
        if (Number.isInteger(e.n)) v.length = e.n
        for (const [i, x] of e.p) v[i] = x
      }
    } else {
      values.set(name, { kind, value: cloneRecValue(kind, e) })
    }
  }
}
