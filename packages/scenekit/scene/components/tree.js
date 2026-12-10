// tree: 부모 목록, 힙 순서 배열, 또는 기존 tree 뷰 상태로 그리는 트리. 기존 뷰 tree 에 대응한다.
// 첫 인자: parent list 의 경로(루트는 -1, 자기 자신을 가리켜도 루트), heapArray: true 이면 힙 순서 값 list,
// '@<뷰 id>' 이면 fromValues 의 네 번째 인자 { views } 에서 읽은 기존 tree 뷰 상태.
// props: { title, ids, parents(ids 색인, 루트는 -1), values(노드 안 글자), labels(노드 아래 글자), empties, tags, markers, src }
// empties: 빈 노드면 true. 글자 없이 점선 원으로 그린다. heapArray 에서 옵션 leaves(실제 잎 수)가 있으면 덮는 잎 구간이
// 전부 leaves 이상인 노드, 옵션 empty 가 있으면 그 값(힙이면 노드 값, 부모 목록이면 values)을 가진 노드다.
// space 옵션을 켜면 노드를 공(ball)으로 내고 height 값을 세 번째 좌표로 쓴다. 높이 범위는 그리는 영역의 짧은 변에 비례한다.
// 배치는 traceViews/tree.js 와 같다: 잎 순서대로 x, 부모는 자식들 가운데, 깊이별 y.

import { fmt, TITLE_H } from '../text.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS, BindError, asBindResult, need, resolveCommon, resolveHeight, srcOf, titleNodes, emptyNode, refsAt, refsReader } from '../common.js'
import { circleStyle, edgeStyle, SPACE_SPAN } from './graph.js'

const { title, area, marks, markers } = COMMON_OPTIONS
// 가장 높은 노드가 떠오르는 높이(px)
const LIFT_MAX = 72
// 이웃한 잎 사이와 깊이 사이 간격의 상한(px)
const SPAN_X = 84, SPAN_Y = 92

/* 정규화 배치. 반환 { pos: { [id]: { x, y } }(0..1), leaves, depth }. 순환은 처음 만난 곳에서 끊는다 */
export function layoutTree(ids, parents) {
  const n = ids.length
  const kids = ids.map(() => [])
  const roots = []
  parents.forEach((p, i) => (Number.isInteger(p) && p >= 0 && p < n && p !== i ? kids[p].push(i) : roots.push(i)))
  const pos = {}
  const seen = new Set()
  let leaf = 0, maxDepth = 0
  const place = (k, d) => {
    seen.add(k)
    maxDepth = Math.max(maxDepth, d)
    const cs = kids[k].filter((c) => !seen.has(c))
    if (!cs.length) { pos[ids[k]] = { x: leaf++, d }; return }
    for (const c of cs) place(c, d + 1)
    pos[ids[k]] = { x: (pos[ids[cs[0]]].x + pos[ids[cs[cs.length - 1]]].x) / 2, d }
  }
  for (const r of roots) place(r, 0)
  // 루트에 닿지 않는 순환 위의 노드는 따로 루트로 둔다
  for (let i = 0; i < n; i++) if (!seen.has(i)) place(i, 0)
  const leaves = Math.max(1, leaf)
  for (const id of Object.keys(pos)) {
    const p = pos[id]
    pos[id] = { x: leaves === 1 ? 0.5 : p.x / (leaves - 1), y: maxDepth === 0 ? 0 : p.d / maxDepth }
  }
  return { pos, leaves, depth: maxDepth }
}

/* 기존 tree 뷰 상태를 props 로. tag 가 없는 노드는 호출 스택 맨 위 active, 스택 안 candidate, exit 한 노드 done */
function fromTreeState(title, state, src) {
  const ids = state.order.filter((k) => state.nodes.has(k))
  const at = new Map(ids.map((k, i) => [k, i]))
  const top = state.callStack[state.callStack.length - 1]
  return {
    title,
    ids,
    parents: ids.map((k) => { const p = state.nodes.get(k).parent; return p !== null && at.has(p) ? at.get(p) : -1 }),
    values: ids.map((k) => { const nd = state.nodes.get(k); return nd.label !== null ? nd.label : nd.id }),
    labels: ids.map((k) => state.nodes.get(k).value),
    tags: ids.map((k) => {
      const nd = state.nodes.get(k)
      if (nd.tag) return nd.tag
      if (k === top) return 'active'
      if (state.callStack.includes(k)) return 'candidate'
      return nd.exited ? 'done' : null
    }),
    empties: null, heights: null,
    markers: [],
    src: { values: src, labels: src, parents: null },
  }
}

/*
 * 힙 순서 배열(루트 0)의 노드마다 덮는 잎 색인 구간이 전부 leaves 이상인지.
 * 길이 + 1 이 2의 거듭제곱이면 채운 완전 이진 트리(잎은 마지막 (길이 + 1) / 2 칸)로, 아니면 [0, leaves - 1] 을
 * 가운데에서 나누는 재귀 배치(4n 배열)로 본다. 재귀가 닿지 않는 칸은 빈 노드다.
 */
export function emptyByLeaves(len, leaves) {
  if (!Number.isInteger(leaves) || leaves < 0 || len <= 0) return null
  const out = new Array(len).fill(true)
  if ((len & (len + 1)) === 0) {
    const size = (len + 1) / 2
    for (let i = 0; i < len; i++) {
      const d = 31 - Math.clz32(i + 1)
      const span = size / 2 ** d
      out[i] = (i + 1 - 2 ** d) * span >= leaves
    }
    return out
  }
  const visit = (i, l, r) => {
    if (i >= len || l > r) return
    out[i] = false
    if (l === r) return
    const mid = (l + r - ((l + r) % 2)) / 2
    visit(2 * i + 1, l, mid)
    visit(2 * i + 2, mid + 1, r)
  }
  if (leaves > 0) visit(0, 0, leaves - 1)
  return out
}

/* 값 목록에서 empty 와 같은 칸. empty 가 수가 아니거나 값 목록이 없으면 null */
export function emptyOf(values, empty) {
  if (typeof empty !== 'number' || !Array.isArray(values)) return null
  return values.map((v) => v === empty)
}

/* leaves 옵션 값: 수 리터럴이나 scalar 경로 */
function leavesOf(read, v) {
  if (typeof v === 'number') return v
  if (typeof v !== 'string') return null
  const x = need(read, v, ['scalar'])
  return typeof x === 'number' ? x : null
}

/* 두 빈 노드 판정의 합. 둘 다 없으면 null */
function mergeEmpty(a, b) {
  if (!a) return b
  if (!b) return a
  return a.map((x, i) => x || !!b[i])
}

const tree = {
  name: 'tree',
  legacyType: 'tree',
  area: 'main',
  weight: 3,
  arg: { oneOf: ['path', 'viewRef'] },
  options: { title, area, marks, markers, heapArray: 'boolean', values: 'path', empty: 'number', leaves: { oneOf: ['path', 'number'] }, space: 'boolean', ...DEPTH_OPTIONS },

  /* bindValues 결과에 space 옵션을 붙인다 */
  fromValues(ref, opts, read, ctx) {
    const props = tree.bindValues(ref, opts, read, ctx)
    return props && !props.error && opts && opts.space === true ? { ...props, space: true } : props
  },

  bindValues(ref, opts, read, ctx) {
    return asBindResult(() => {
      const o = opts || {}
      if (typeof ref === 'string' && ref.startsWith('@')) {
        const id = ref.slice(1)
        const st = ctx && ctx.views instanceof Map ? ctx.views.get(id) : undefined
        if (!st) throw new BindError('BIND_MISSING', ref, `no tree view ${id}`)
        if (!Array.isArray(st.order) || !(st.nodes instanceof Map)) throw new BindError('BIND_KIND', ref, `${ref} is not a tree view`)
        return fromTreeState(o.title ?? id, st, { view: id })
      }
      // 참조 구조(kind refs): 처음 닿은 쪽을 부모로 하는 트리. 노드 안에 노드 값을 쓴다
      const refs = refsAt(read, ref)
      if (refs) {
        const common = resolveCommon(refsReader(read, refs), { title: o.title, marks: o.marks, markers: o.markers }, {
          n: refs.ids.length,
          idxKinds: ['scalar'],
          listKinds: ['list'],
          toIndex: (v) => (typeof v === 'number' ? v : -1),
          flatten: (v) => (Array.isArray(v) && v.length === refs.ids.length && !v.some(Array.isArray) ? v : null),
        })
        return {
          title: common.title ?? ref,
          ids: refs.ids.map((id) => `o${id}`),
          parents: refs.parent.slice(),
          values: refs.nodes.slice(),
          labels: null, empties: null,
          heights: resolveHeight(read, o, (v) => (Array.isArray(v) && v.length === refs.ids.length && !v.some(Array.isArray) ? v : null)),
          tags: common.tags, markers: common.markers,
          src: { values: srcOf(ref), labels: null, parents: srcOf(ref) },
        }
      }
      const main = need(read, ref, ['list'])
      const n = main.length
      const heap = !!o.heapArray
      let extra = null
      if (typeof o.values === 'string') {
        extra = need(read, o.values, ['list'])
        if (extra.length !== n) throw new BindError('BIND_KIND', o.values, 'values must have one entry per node')
      }
      const common = resolveCommon(read, { title: o.title, marks: o.marks, markers: o.markers }, {
        n,
        idxKinds: ['scalar'],
        listKinds: ['list'],
        toIndex: (v) => (typeof v === 'number' ? v : -1),
        flatten: (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null),
      })
      // 힙이면 노드 안은 힙 값, 부모 목록이면 노드 안은 번호이고 values 를 아래에 쓴다
      return {
        title: common.title ?? ref,
        ids: main.map((_, i) => String(i)),
        parents: heap ? main.map((_, i) => (i === 0 ? -1 : (i - 1 - ((i - 1) % 2)) / 2)) : main.map((p) => (Number.isInteger(p) ? p : -1)),
        values: heap ? main.slice() : main.map((_, i) => i),
        labels: extra ? extra.slice() : null,
        empties: mergeEmpty(emptyOf(heap ? main : extra, o.empty), heap ? emptyByLeaves(n, leavesOf(read, o.leaves)) : null),
        heights: resolveHeight(read, o, (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null)),
        tags: common.tags,
        markers: common.markers,
        src: { values: heap ? srcOf(ref) : null, labels: srcOf(o.values), parents: heap ? null : srcOf(ref) },
      }
    })
  },

  fromLegacy(decl, state) {
    return fromTreeState(decl.title || decl.id, state, { view: decl.id })
  },

  layout(props) { return layoutTree(props.ids, props.parents) },

  build(props, box, env) {
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const n = props.ids.length
    if (!n) { const none = titleNodes(props, box, env); if (area.h >= 20) none.push(emptyNode(area, env)); return none }
    const fixed = env.layout && env.layout.pos && props.ids.every((id) => env.layout.pos[id]) ? env.layout : null
    const { pos, leaves, depth } = fixed || layoutTree(props.ids, props.parents)
    const r = Math.max(3, Math.min(18, area.w / (leaves * 2.4), area.h / ((depth + 1) * 3.2)))
    const padX = r + 4, padY = r + 4
    // 잎 사이는 SPAN_X, 깊이 사이는 SPAN_Y 까지만 벌리고 남는 자리는 양쪽에 고르게 둔다
    const fullW = Math.max(0, area.w - 2 * padX), fullH = Math.max(0, area.h - 2 * padY - 14)
    const spanW = Math.min(fullW, Math.max(0, leaves - 1) * SPAN_X), spanH = Math.min(fullH, depth * SPAN_Y)
    const offX = area.x + padX + (fullW - spanW) / 2, offY = area.y + padY + 6
    // 제목은 트리의 왼쪽 끝에서 시작한다
    const out = titleNodes(props, box, env, undefined, leaves === 1 ? area.x + area.w / 2 - r : offX - r)
    const at = (i) => {
      const p = pos[props.ids[i]] || { x: 0.5, y: 0 }
      return [leaves === 1 ? area.x + area.w / 2 : offX + p.x * spanW, offY + p.y * spanH]
    }
    const hasKid = new Set(props.parents.filter((p, i) => Number.isInteger(p) && p >= 0 && p < n && p !== i))
    const src = props.src || {}
    const span = props.space ? Math.min(area.w, area.h) * SPACE_SPAN : LIFT_MAX
    const liftOf = (i) => (props.heights ? props.heights[i] * span : 0)
    const up = (node, i, extra = 0) => { const h = liftOf(i); if (h > 0) node.lift = h + extra; return node }

    props.parents.forEach((p, i) => {
      if (!Number.isInteger(p) || p < 0 || p >= n || p === i) return
      const [ax, ay] = at(p), [bx, by] = at(i)
      const d = Math.hypot(bx - ax, by - ay) || 1
      const ux = (bx - ax) / d, uy = (by - ay) / d
      const edge = { key: env.key('edge', props.ids[i]), kind: 'line', x1: ax + ux * r, y1: ay + uy * r, x2: bx - ux * r, y2: by - uy * r, ...edgeStyle(null) }
      if (props.empties && props.empties[i]) edge.dash = true
      if (src.parents) edge.src = { ...src.parents, at: i }
      if (liftOf(p) > 0 || liftOf(i) > 0) { edge.lift1 = liftOf(p); edge.lift2 = liftOf(i) }
      out.push(edge)
    })

    for (let i = 0; i < n; i++) {
      const [cx, cy] = at(i)
      const tag = props.tags ? props.tags[i] : null
      const id = props.ids[i]
      const empty = !!(props.empties && props.empties[i])
      const node = { key: env.key('node', id), kind: props.space ? 'ball' : 'circle', cx, cy, r, ...circleStyle(tag, null), text: fmt(props.values[i]), font: 'mono', z: 2 }
      if (empty) { node.text = ''; if (!tag) { node.fill = 'bg'; node.stroke = 'muted'; node.dash = true } }
      if (tag) node.tag = tag
      const s = src.values || src.parents
      if (s) node.src = { ...s, at: i }
      // 원 안에 들어가지 않는 글자(호출 인자 등)는 원 위에 작은 글자로 쓴다
      const inside = node.text
      if (inside.length * 6.6 > r * 1.7 && r >= 6) {
        node.text = ''
        // tag 가 없는 노드는 같은 높이의 이웃과 글자가 겹치면 쓰지 않는다
        const shownLen = Math.min(inside.length, 16) * 6
        const crowded = !tag && props.ids.some((_, j) => {
          if (j === i) return false
          const [ox, oy] = at(j)
          return Math.abs(oy - cy) < 1 && Math.abs(ox - cx) < shownLen
        })
        const above = crowded ? null : { key: env.key('name', id), kind: 'text', x: cx, y: cy - r - 7, text: inside.length > 16 ? `${inside.slice(0, 14)}..` : inside, font: 'mono', size: 10, align: 'center', fill: tag ? `st:${tag}` : 'muted', z: 3 }
        if (above && s) above.src = { ...s, at: i }
        if (above) out.push(up(above, i))
      }
      out.push(up(node, i))
      const lab = props.labels && !empty ? fmt(props.labels[i]) : ''
      if (lab && r >= 6) {
        // 자식이 있는 노드의 값은 아래로 내려가는 간선과 겹치므로 원의 오른쪽 위에, 잎의 값은 원 아래에 쓴다
        const t = hasKid.has(i)
          ? { key: env.key('label', id), kind: 'text', x: cx + r + 4, y: cy - r * 0.6, text: lab, font: 'mono', size: 11, fill: 'fg', z: 3 }
          : { key: env.key('label', id), kind: 'text', x: cx, y: cy + r + 8, text: lab, font: 'mono', size: 11, align: 'center', fill: 'fg', z: 3 }
        if (src.labels) t.src = { ...src.labels, at: i }
        out.push(up(t, i))
      }
    }

    props.markers.forEach((m, j) => {
      const [cx, cy] = at(m.at)
      out.push(up({ key: env.key('marker', j), kind: 'text', x: cx + r + 2, y: cy - r, text: m.text, font: 'sans', size: 10, fill: 'accent', z: 4 }, m.at))
    })
    return out
  },
}

export default tree
