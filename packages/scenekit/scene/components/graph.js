// graph: 노드와 간선. 노드 안에 노드별 값을, 노드 옆에 이름(nodeLabels 또는 번호)을 쓴다. 기존 뷰 graph 에 대응한다.
// 첫 인자는 노드별 값 list(길이 = 노드 수), 간선은 edges([u, v] 또는 [u, v, w] table) 또는 adj(인접 목록이나 인접 행렬).
// props: { title, ids, values, labels, edges: [{ u, v, w, tag }], directed, tags, markers, ramp, src, space }
// space 옵션을 켜면 노드를 공(ball)으로 내고 높이를 세 번째 좌표로 쓴다. 높이 범위는 그리는 영역의 짧은 변에 비례한다.
// 배치는 traceViews/graph.js 와 같다: 12개 이하는 원형, 그보다 많으면 첫 노드부터의 BFS 깊이별 세로 열.

import { fmt, TITLE_H } from '../text.js'
import { keyOf } from '../../trace/state.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS, BindError, asBindResult, need, resolveCommon, resolveHeight, heightsOf, srcOf, titleNodes, emptyNode, refsAt, refsReader } from '../common.js'

const { title, area, marks, markers, ramp } = COMMON_OPTIONS
// 가장 높은 노드가 떠오르는 높이(px)
const LIFT_MAX = 72
// space 옵션에서 가장 높은 노드의 높이: 영역 짧은 변에 대한 비율
export const SPACE_SPAN = 0.5

/* 노드 원 하나의 채움과 외곽선. tag 가 없으면 cell 채움에 muted 외곽선 */
export function circleStyle(tag, rampT) {
  if (tag) {
    const outline = tag === 'candidate' || tag === 'compare' || tag === 'path' || tag === 'reject'
    return { fill: `st:${tag}`, stroke: outline ? `st:${tag}` : undefined, dash: tag === 'reject' }
  }
  if (typeof rampT === 'number') return { fill: { ramp: rampT } }
  return { fill: 'cell', stroke: 'muted' }
}

/* 간선 선 색과 굵기. tag 가 없거나 done 이면 muted, reject 는 점선 */
export function edgeStyle(tag) {
  if (!tag) return { stroke: 'muted', size: 1.5 }
  return { stroke: tag === 'done' ? 'muted' : `st:${tag}`, size: tag === 'path' || tag === 'active' ? 2.5 : 2, dash: tag === 'reject' }
}

const isIdx = (v, n) => Number.isInteger(v) && v >= 0 && v < n

/*
 * 간선 목록을 만든다. edges 는 [u, v] 또는 [u, v, w] 행, adj 는 n x n 행렬(true/1 또는 가중치) 또는 인접 목록.
 * 범위 밖 노드를 가리키는 간선은 건너뛴다. 무방향이면 같은 쌍을 한 번만 둔다.
 */
export function edgeList(n, { edges, adj }, directed) {
  const out = []
  const seen = new Set()
  const add = (u, v, w) => {
    if (!isIdx(u, n) || !isIdx(v, n)) return
    const k = directed ? `${u}|${v}` : `${Math.min(u, v)}|${Math.max(u, v)}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ u, v, w: w === undefined ? null : w, tag: null })
  }
  if (edges) for (const row of edges) if (Array.isArray(row) && row.length >= 2) add(row[0], row[1], row.length >= 3 ? row[2] : undefined)
  if (adj) {
    const square = adj.length === n && adj.every((r) => Array.isArray(r) && r.length === n && r.every((x) => x === null || typeof x === 'number' || typeof x === 'boolean'))
    if (square) {
      const binary = adj.every((r) => r.every((x) => x === null || x === true || x === false || x === 0 || x === 1))
      adj.forEach((r, u) => r.forEach((x, v) => {
        if (u === v || x === null || x === false || x === 0) return
        if (typeof x === 'number' && !Number.isFinite(x)) return
        add(u, v, binary ? undefined : x)
      }))
    } else adj.forEach((r, u) => { if (Array.isArray(r)) r.forEach((v) => add(u, v)) })
  }
  return out
}

/* 정규화 좌표. ids 순서의 노드와 u, v 가 ids 색인인 간선으로 계산한다. 반환 { pos: { [id]: { x, y } } } */
export function layoutGraph(ids, edges) {
  const n = ids.length
  const pos = {}
  if (n <= 12) {
    ids.forEach((id, i) => {
      const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2
      pos[id] = { x: n === 1 ? 0.5 : 0.5 + 0.5 * Math.cos(a), y: n === 1 ? 0.5 : 0.5 + 0.5 * Math.sin(a) }
    })
    return { pos }
  }
  const adj = ids.map(() => [])
  for (const e of edges) { adj[e.u].push(e.v); adj[e.v].push(e.u) }
  const depth = new Array(n).fill(-1)
  const layers = []
  for (let s = 0; s < n; s++) {
    if (depth[s] >= 0) continue
    depth[s] = layers.length
    const q = [s]
    while (q.length) {
      const k = q.shift()
      ;(layers[depth[k]] ||= []).push(k)
      for (const nb of adj[k]) if (depth[nb] < 0) { depth[nb] = depth[k] + 1; q.push(nb) }
    }
  }
  layers.forEach((layer, li) => layer.forEach((k, i) => {
    pos[ids[k]] = { x: layers.length === 1 ? 0.5 : li / (layers.length - 1), y: layer.length === 1 ? 0.5 : i / (layer.length - 1) }
  }))
  return { pos }
}

/* marks 중 값이 [u, v] 쌍이거나 쌍의 table 인 것을 간선 tag 로 붙인다 */
function markEdges(read, opts, edges, directed) {
  const byPair = new Map()
  const key = (u, v) => (directed ? `${u}|${v}` : `${Math.min(u, v)}|${Math.max(u, v)}`)
  edges.forEach((e) => byPair.set(key(e.u, e.v), e))
  const isPair = (p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1])
  for (const m of Array.isArray(opts?.marks) ? opts.marks : []) {
    if (!m || typeof m.tag !== 'string') continue
    const path = 'at' in m ? m.at : 'each' in m ? m.each : null
    const got = typeof path === 'string' ? read(path) : undefined
    if (!got) continue
    const pairs = 'at' in m ? (isPair(got.value) ? [got.value] : []) : Array.isArray(got.value) ? got.value.filter(isPair) : []
    for (const [u, v] of pairs) { const e = byPair.get(key(u, v)); if (e) e.tag = m.tag }
  }
}

export default {
  name: 'graph',
  legacyType: 'graph',
  area: 'main',
  weight: 3,
  options: { title, area, marks, markers, ramp, edges: 'path', adj: 'path', directed: 'boolean', nodeLabels: 'path', space: 'boolean', ...DEPTH_OPTIONS },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      const o = opts || {}
      // 참조 구조(kind refs)는 노드 값과 간선을 함께 갖는다. 간선은 가리키는 방향이 있다
      const refs = refsAt(read, ref)
      if (refs) read = refsReader(read, refs)
      const values = refs ? refs.nodes : need(read, ref, ['list'])
      const n = values.length
      const directed = refs ? o.directed !== false : !!o.directed
      const edges = edgeList(n, {
        edges: typeof o.edges === 'string' ? need(read, o.edges, ['table', 'list']) : refs ? refs.edges : null,
        adj: typeof o.adj === 'string' ? need(read, o.adj, ['table', 'list']) : null,
      }, directed)
      let labels = null
      if (typeof o.nodeLabels === 'string') {
        labels = need(read, o.nodeLabels, ['list'])
        if (labels.length !== n) throw new BindError('BIND_KIND', o.nodeLabels, 'nodeLabels must have one entry per node')
      }
      // 노드 marks 는 공통 해석(수 색인), [u, v] 쌍 marks 는 간선에 붙인다
      const common = resolveCommon(read, { title: o.title, marks: o.marks, markers: o.markers, ramp: o.ramp }, {
        n,
        idxKinds: ['scalar', 'list'],
        listKinds: ['list', 'table'],
        toIndex: (v) => (typeof v === 'number' ? v : -1),
        flatten: (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null),
      })
      markEdges(read, o, edges, directed)
      // 높이: height 옵션, 없으면 ramp. 노드와 그 노드에 닿는 간선 끝이 함께 떠오른다
      const flatten = (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null)
      const heights = resolveHeight(read, o, flatten, () => (common.ramp ? heightsOf(common.ramp) : null))
      return {
        heights,
        title: common.title ?? ref,
        ids: refs ? refs.ids.map((id) => `o${id}`) : values.map((_, i) => String(i)),
        values: values.slice(),
        labels: labels ? labels.slice() : values.map((_, i) => (refs ? null : i)),
        edges, directed,
        tags: common.tags, markers: common.markers, ramp: common.ramp,
        src: { values: srcOf(ref), labels: srcOf(o.nodeLabels), edges: srcOf(o.edges || o.adj), ramp: common.src.ramp },
        ...(o.space === true ? { space: true } : {}),
      }
    })
  },

  // 기존 graph 뷰: 노드 안은 label(없으면 id), 노드 옆은 relax 로 적힌 거리. tag 는 지정 tag, 현재 노드 active, 방문 done
  fromLegacy(decl, state) {
    const keys = [...state.nodes.keys()]
    const at = new Map(keys.map((k, i) => [k, i]))
    const cur = state.current === null ? null : keyOf(state.current)
    const edges = []
    for (const e of state.edges.values()) {
      const u = at.get(keyOf(e.u)), v = at.get(keyOf(e.v))
      if (u !== undefined && v !== undefined) edges.push({ u, v, w: e.w, tag: e.tag })
    }
    return {
      title: decl.title || decl.id,
      ids: keys,
      values: keys.map((k) => { const nd = state.nodes.get(k); return nd.label !== null ? nd.label : nd.id }),
      labels: keys.map((k) => (state.dist.has(k) ? state.dist.get(k) : null)),
      edges, directed: !!decl.directed,
      tags: keys.map((k) => state.nodes.get(k).tag || (k === cur ? 'active' : state.visited.has(k) ? 'done' : null)),
      markers: [], ramp: null, heights: null,
      src: { values: { view: decl.id }, labels: { view: decl.id }, edges: { view: decl.id }, ramp: null },
    }
  },

  layout(props) { return layoutGraph(props.ids, props.edges) },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const n = props.ids.length
    if (!n) { if (area.h >= 20) out.push(emptyNode(area, env)); return out }
    const fixed = env.layout && env.layout.pos
    const own = fixed && props.ids.every((id) => fixed[id]) ? null : layoutGraph(props.ids, props.edges).pos
    const posOf = (i) => (own ? own[props.ids[i]] : fixed[props.ids[i]])
    const total = fixed ? Math.max(n, Object.keys(fixed).length) : n
    const r = Math.max(4, Math.min(18, Math.min(area.w, area.h) / (2 * Math.sqrt(total) + 2)))
    const pad = r + 14
    const at = (i) => {
      const p = posOf(i) || { x: 0.5, y: 0.5 }
      return [area.x + pad + p.x * Math.max(0, area.w - 2 * pad), area.y + pad + p.y * Math.max(0, area.h - 2 * pad)]
    }
    const src = props.src || {}
    const span = props.space ? Math.min(area.w, area.h) * SPACE_SPAN : LIFT_MAX
    const liftOf = (i) => (props.heights ? props.heights[i] * span : 0)
    const up = (node, i, extra = 0) => { const h = liftOf(i); if (h > 0) node.lift = h + extra; return node }

    props.edges.forEach((e) => {
      const [ax, ay] = at(e.u), [bx, by] = at(e.v)
      const d = Math.hypot(bx - ax, by - ay) || 1
      const ux = (bx - ax) / d, uy = (by - ay) / d
      const id = `${props.ids[e.u]}-${props.ids[e.v]}`
      const edge = {
        key: env.key('edge', id), kind: props.directed ? 'arrow' : 'line',
        x1: ax + ux * r, y1: ay + uy * r, x2: bx - ux * r, y2: by - uy * r, ...edgeStyle(e.tag),
      }
      if (e.tag) edge.tag = e.tag
      if (src.edges) edge.src = { ...src.edges, at: [e.u, e.v] }
      if (liftOf(e.u) > 0 || liftOf(e.v) > 0) { edge.lift1 = liftOf(e.u); edge.lift2 = liftOf(e.v) }
      out.push(edge)
      if (e.w !== null && d > 3 * r) {
        const w = { key: env.key('weight', id), kind: 'text', x: (ax + bx) / 2 - uy * 9, y: (ay + by) / 2 + ux * 9, text: fmt(e.w), font: 'mono', size: 11, align: 'center', fill: 'muted', z: 1 }
        if (src.edges) w.src = { ...src.edges, at: [e.u, e.v] }
        const mid = (liftOf(e.u) + liftOf(e.v)) / 2
        if (mid > 0) w.lift = mid
        out.push(w)
      }
    })

    for (let i = 0; i < n; i++) {
      const [cx, cy] = at(i)
      const tag = props.tags ? props.tags[i] : null
      const id = props.ids[i]
      const node = { key: env.key('node', id), kind: props.space ? 'ball' : 'circle', cx, cy, r, ...circleStyle(tag, props.ramp ? props.ramp[i] : null), text: fmt(props.values[i]), font: 'mono', z: 2 }
      if (tag) node.tag = tag
      if (src.values) node.src = { ...src.values, at: i }
      out.push(up(node, i))
      const lab = props.labels ? fmt(props.labels[i]) : ''
      if (lab) {
        const t = { key: env.key('label', id), kind: 'text', x: cx, y: cy - r - 8, text: lab, font: 'mono', size: 11, align: 'center', fill: 'muted', z: 3 }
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
