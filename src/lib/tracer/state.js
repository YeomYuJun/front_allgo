// 뷰 유형별 상태 초기화, 프레임 적용, 복제, 실제 값 대조.
// runtime.js(__verify)와 traceViews 렌더러가 같은 적용 규칙을 쓴다.
// Worker 안에서도 돌도록 DOM 과 다른 앱 모듈을 참조하지 않는다(schema.js 만 import).

import { normalizeValue } from './schema.js'

export function keyOf(k) { return typeof k === 'number' ? `n:${k}` : `s:${k}` }

/* 선언 하나의 빈 상태 */
export function initState(decl) {
  const fill = decl.fill === undefined ? null : decl.fill
  switch (decl.type) {
    case 'array1d':
      return { values: new Array(decl.size).fill(fill), tags: new Array(decl.size).fill(null), pointers: {} }
    case 'array2d':
      return { values: new Array(decl.rows * decl.cols).fill(fill), tags: new Array(decl.rows * decl.cols).fill(null) }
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

/* 프레임(그룹 포함)을 뷰별 상태 Map(states: id -> state)에 적용한다 */
export function applyFrame(declsById, states, frame, k) {
  const ops = frame.op === 'group' ? frame.args.ops : [frame]
  for (const f of ops) {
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

function same(a, b) {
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

// 배열에 묶인 map 뷰에서 비어 있다고 보는 칸
const isEmptyCell = (v) => v === undefined || v === null || v === false || v === '' || v === 0 || v === 0n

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
      if (isEmptyCell(list[i])) return `${decl.id}[${i}]: array cell is empty, view has the key`
    } else if (!same(v, norm(list[i]))) return `${decl.id}[${i}]: actual ${show(norm(list[i]))}, view has ${show(v)}`
  }
  for (let i = 0; i < list.length; i++) {
    if (!isEmptyCell(list[i]) && !view.has(i)) return `${decl.id}: key ${i} missing in view (actual ${show(norm(list[i]))})`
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
      if (rows.length !== decl.rows) return `${decl.id}: ${rows.length} rows, view has ${decl.rows}`
      for (let r = 0; r < decl.rows; r++) {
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
