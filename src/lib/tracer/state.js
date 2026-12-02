// 뷰 유형별 상태 초기화, 프레임 적용, 복제, 실제 값 대조.
// runtime.js(__verify)와 traceViews 렌더러가 같은 적용 규칙을 쓴다.
// Worker 안에서도 돌도록 DOM 과 다른 앱 모듈을 참조하지 않는다(schema.js 만 import).

import { normalizeValue, normalizeKey, LIMITS, TraceViolation, SYNC_TYPES } from './schema.js'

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
function charge(meter, n) {
  meter.cells += n
  if (meter.cells > LIMITS.maxSyncCells) syncFail('SYNC_BUDGET', `__t.sync compared more than ${LIMITS.maxSyncCells} cells in one run`)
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
