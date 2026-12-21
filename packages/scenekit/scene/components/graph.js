// graph: 노드와 간선. 노드 안에 노드별 값을, 노드 옆에 이름(nodeLabels 또는 번호)을 쓴다. 기존 뷰 graph 에 대응한다.
// 첫 인자는 노드별 값 list(길이 = 노드 수), 간선은 edges([u, v] 또는 [u, v, w] table) 또는 adj(인접 목록이나 인접 행렬).
// props: { title, ids, values, labels, edges: [{ u, v, w, tag }], directed, tags, markers, ramp, src, rings, coords }
// coords 옵션: 노드마다 [x, y] 또는 [x, y, z] 좌표(plane 의 점 형식). 있으면 배치 대신 그 좌표에 놓고(y 는 위쪽),
// 세 번째 좌표가 있으면 노드를 공(ball)으로 그 높이에 띄운다. z 는 x, y 와 같은 축척이고 영역 짧은 변의 0.8 배를 넘지 않는다.
// 값의 크기(height, 없으면 ramp)는 노드를 옮기지 않고 노드 둘레의 고리로 보인다. 값이 수가 아닌 노드는 고리가 없다.
// 배치: 갈라지는 노드가 있는 트리 모양(이어져 있고 순환이 없음)이면 트리 배치(treeParents), 아니면 12개 이하는 원형, 그보다 많으면 첫 노드부터의 BFS 깊이별 세로 열.

import { fmt, TITLE_H } from '../text.js'
import { keyOf } from '../../trace/state.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS, BindError, asBindResult, need, resolveCommon, resolveHeight, heightsOf, srcOf, titleNodes, voidNodes, sentinelText, refsAt, refsReader } from '../common.js'
import { layoutTree } from '../layoutRules.js'
import { toPoints, toDepths } from './plane.js'

const { title, area, marks, markers, ramp } = COMMON_OPTIONS
// 값 고리: 노드 원과의 간격(px)과 원을 나누는 점 수
const RING_GAP = 3.5
const RING_STEPS = 32
// coords 의 z 가 차지하는 높이의 상한: 영역 짧은 변에 대한 비율
const Z_CAP = 0.8

const fin = (v) => typeof v === 'number' && Number.isFinite(v)

/* 값 고리의 채움 비율(0..1). 높이 값이 수가 아닌 노드는 null. 높이를 쓰지 않으면 null */
function ringsOf(read, o, flatten, heights, ramp) {
  if (!heights) return null
  const raw = typeof o.height === 'string' ? flatten(need(read, o.height, ['list', 'table'])) : ramp
  if (!raw) return null
  return heights.map((h, i) => (fin(raw[i]) ? h : null))
}

/*
 * coords 를 영역 좌표로. x, y 는 영역에 맞춘 같은 축척, y 는 위쪽이 큰 값이다.
 * 반환 { at(i): [x, y], lift(i): 높이 px, deep: 세 번째 좌표가 있는지 }
 */
export function coordFrame({ xs, ys, zs }, area, pad) {
  const range = (a) => { const f = a.filter(fin); return f.length ? [Math.min(...f), Math.max(...f)] : [0, 0] }
  const [x0, x1] = range(xs), [y0, y1] = range(ys)
  const iw = Math.max(0, area.w - 2 * pad), ih = Math.max(0, area.h - 2 * pad)
  const sx = x1 > x0 ? iw / (x1 - x0) : Infinity, sy = y1 > y0 ? ih / (y1 - y0) : Infinity
  const s = Number.isFinite(Math.min(sx, sy)) ? Math.min(sx, sy) : 1
  const cx = area.x + area.w / 2, cy = area.y + area.h / 2
  const [z0, z1] = zs ? range(zs) : [0, 0]
  const zs1 = z1 > z0 ? Math.min(s, (Math.min(iw, ih) * Z_CAP) / (z1 - z0)) : 0
  return {
    at: (i) => (fin(xs[i]) && fin(ys[i]) ? [cx + (xs[i] - (x0 + x1) / 2) * s, cy - (ys[i] - (y0 + y1) / 2) * s] : [cx, cy]),
    lift: (i) => (zs && fin(zs[i]) ? (zs[i] - z0) * zs1 : 0),
    deep: !!zs,
  }
}

/* 노드 둘레 고리의 점 목록. 위에서 시작해 시계 방향으로 t(0..1)만큼 */
function arcPoints(cx, cy, rr, t) {
  const k = Math.max(2, Math.ceil(RING_STEPS * t))
  const pts = []
  for (let j = 0; j <= k; j++) {
    const a = -Math.PI / 2 + (j / k) * t * Math.PI * 2
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)])
  }
  return pts
}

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

/*
 * 간선이 트리 모양이면 노드마다의 부모 색인 목록(루트는 -1), 아니면 null.
 * 트리 모양: 노드 3개 이상, 같은 쌍과 자기 간선을 뺀 간선 수가 n - 1, 모두 이어져 있고, 이웃이 셋 이상인 노드가 있다(한 줄로 이어진 사슬은 뺀다).
 * 루트는 방향 그래프에서 들어오는 간선이 없는 노드가 하나면 그 노드, 아니면 0번이다
 */
export function treeParents(n, edges, directed = false) {
  if (n < 3) return null
  const adj = Array.from({ length: n }, () => [])
  const indeg = new Array(n).fill(0)
  const seen = new Set()
  for (const e of edges) {
    if (e.u === e.v) continue
    const k = `${Math.min(e.u, e.v)}|${Math.max(e.u, e.v)}`
    if (seen.has(k)) return null
    seen.add(k)
    adj[e.u].push(e.v); adj[e.v].push(e.u); indeg[e.v]++
  }
  if (seen.size !== n - 1 || !adj.some((l) => l.length >= 3)) return null
  const sources = directed ? indeg.map((d, i) => (d === 0 ? i : -1)).filter((i) => i >= 0) : []
  const root = sources.length === 1 ? sources[0] : 0
  const parents = new Array(n).fill(-2)
  parents[root] = -1
  const q = [root]
  while (q.length) { const k = q.shift(); for (const nb of adj[k]) if (parents[nb] === -2) { parents[nb] = k; q.push(nb) } }
  return parents.includes(-2) ? null : parents
}

/* 정규화 좌표. ids 순서의 노드와 u, v 가 ids 색인인 간선으로 계산한다. 반환 { pos: { [id]: { x, y } }, tree(트리 배치이면 true) } */
export function layoutGraph(ids, edges, directed = false) {
  const n = ids.length
  const tree = treeParents(n, edges, directed)
  if (tree) return { pos: layoutTree(ids, tree).pos, tree: true }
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
  options: { title, area, marks, markers, ramp, edges: 'path', adj: 'path', directed: 'boolean', nodeLabels: 'path', coords: 'path', ...DEPTH_OPTIONS },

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
      // 값의 크기: height 옵션, 없으면 ramp. 노드 둘레의 고리로 그린다
      const flatten = (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null)
      const heights = resolveHeight(read, o, flatten, () => (common.ramp ? heightsOf(common.ramp) : null))
      const rings = ringsOf(read, o, flatten, heights, common.ramp)
      let coords = null
      if (typeof o.coords === 'string') {
        const raw = need(read, o.coords, ['table', 'list'])
        const xy = toPoints(raw)
        if (!xy || xy[0].length !== n) throw new BindError('BIND_KIND', o.coords, 'coords must have one [x, y] or [x, y, z] row per node')
        coords = { xs: xy[0], ys: xy[1], zs: toDepths(raw) }
      }
      return {
        heights,
        title: common.title ?? ref,
        ids: refs ? refs.ids.map((id) => `o${id}`) : values.map((_, i) => String(i)),
        values: values.slice(),
        labels: labels ? labels.slice() : values.map((_, i) => (refs ? null : i)),
        edges, directed,
        tags: common.tags, markers: common.markers, ramp: common.ramp,
        src: { values: srcOf(ref), labels: srcOf(o.nodeLabels), edges: srcOf(o.edges || o.adj), ramp: common.src.ramp },
        ...(rings ? { rings } : {}),
        ...(coords ? { coords } : {}),
      }
    })
  },

  // 기존 graph 뷰: 노드 안은 label(없으면 id), 노드 옆은 relax 로 적힌 거리. tag 는 지정 tag, 현재 노드 active, 방문 done.
  // relax(from, to) 는 상태의 current 를 to 로 옮기지만 to 는 갱신된 이웃이다. 그래서 current 가 방문(visit)한 노드일 때만 현재로 그린다.
  // 이 프레임(recent.ops)에 relax 가 있으면 from 이 현재, to 는 compare, 간선 from-to 는 active 다
  fromLegacy(decl, state, recent) {
    const keys = [...state.nodes.keys()]
    const at = new Map(keys.map((k, i) => [k, i]))
    const relaxed = new Map()
    for (const f of (recent && recent.ops) || []) {
      if (f && f.op === 'graph.relax' && f.args && f.args.v === decl.id) relaxed.set(keyOf(f.args.to), keyOf(f.args.from))
    }
    const froms = new Set(relaxed.values())
    const cur = state.current === null ? null : keyOf(state.current)
    const visitedCur = cur !== null && state.visited.has(cur) ? cur : null
    const edges = []
    for (const e of state.edges.values()) {
      const u = at.get(keyOf(e.u)), v = at.get(keyOf(e.v))
      if (u === undefined || v === undefined) continue
      const ku = keyOf(e.u), kv = keyOf(e.v)
      const hot = relaxed.get(kv) === ku || (!decl.directed && relaxed.get(ku) === kv)
      edges.push({ u, v, w: e.w, tag: e.tag || (hot ? 'active' : null) })
    }
    return {
      title: decl.title || decl.id,
      ids: keys,
      values: keys.map((k) => { const nd = state.nodes.get(k); return nd.label !== null ? nd.label : nd.id }),
      labels: keys.map((k) => (state.dist.has(k) ? state.dist.get(k) : null)),
      edges, directed: !!decl.directed,
      tags: keys.map((k) => state.nodes.get(k).tag || (froms.has(k) || (!froms.size && k === visitedCur) ? 'active' : relaxed.has(k) ? 'compare' : state.visited.has(k) ? 'done' : null)),
      markers: [], ramp: null, heights: null,
      src: { values: { view: decl.id }, labels: { view: decl.id }, edges: { view: decl.id }, ramp: null },
    }
  },

  layout(props) { return layoutGraph(props.ids, props.edges, props.directed) },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const n = props.ids.length
    // 기록된 빈 그래프: 빈 틀
    if (!n) { out.push(...voidNodes(area, env)); return out }
    const valueText = sentinelText(props.values, env.sentinel), labelText = sentinelText(props.labels || [], env.sentinel)
    const fixed = env.layout && env.layout.pos
    const ownLayout = fixed && props.ids.every((id) => fixed[id]) ? null : layoutGraph(props.ids, props.edges, props.directed)
    const own = ownLayout ? ownLayout.pos : null
    // 트리 배치에서는 간선이 노드 위아래로만 나가므로 노드 옆 글자를 노드 왼쪽에 둔다(위에 두면 부모에서 내려오는 간선이 지나간다)
    const treeLaid = !props.coords && (ownLayout ? !!ownLayout.tree : !!(env.layout && env.layout.tree))
    const posOf = (i) => (own ? own[props.ids[i]] : fixed[props.ids[i]])
    const total = fixed ? Math.max(n, Object.keys(fixed).length) : n
    let r = Math.max(4, Math.min(18, Math.min(area.w, area.h) / (2 * Math.sqrt(total) + 2)))
    // 고정 배치에서 가장 가까운 두 노드의 간격에 원과 옆 글자(11px)가 들어가게 반지름을 줄인다. 노드가 많으면(400 초과) 보지 않는다
    const layoutPos = fixed && props.ids.every((id) => fixed[id]) ? fixed : null
    if (layoutPos && !props.coords && n <= 400) {
      const iw = Math.max(0, area.w - 2 * (r + 14)), ih = Math.max(0, area.h - 2 * (r + 14))
      let near = Infinity
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = layoutPos[props.ids[i]], b = layoutPos[props.ids[j]]
        near = Math.min(near, Math.hypot((a.x - b.x) * iw, (a.y - b.y) * ih))
      }
      if (Number.isFinite(near)) r = Math.max(4, Math.min(r, (near - 14) / 2))
    }
    const pad = r + 14
    const cf = props.coords ? coordFrame(props.coords, area, pad) : null
    const at = (i) => {
      if (cf) return cf.at(i)
      const p = posOf(i) || { x: 0.5, y: 0.5 }
      return [area.x + pad + p.x * Math.max(0, area.w - 2 * pad), area.y + pad + p.y * Math.max(0, area.h - 2 * pad)]
    }
    const src = props.src || {}
    // 세 번째 좌표가 있으면 노드는 공이고, 노드에 붙는 글자는 그 높이에서 카메라를 향한다
    const deep = !!(cf && cf.deep)
    const liftOf = (i) => (deep ? cf.lift(i) : 0)
    // 공에 붙는 글자는 판 위 자리는 평면과 같고 높이는 공 꼭대기(높이 + r)다
    const up = (node, i) => { if (deep) { node.lift = liftOf(i) + r; node.billboard = true } return node }
    const rings = !deep && props.rings ? props.rings : null
    // 노드 i 의 위쪽 이웃 중 왼쪽에 있는 것이 있는지(트리 배치의 옆 글자 자리를 고른다)
    const fromLeft = (i, cx, cy) => props.edges.some((e) => {
      const j = e.u === i ? e.v : e.v === i ? e.u : -1
      if (j < 0) return false
      const [px, py] = at(j)
      return py < cy - 1 && px < cx - 1
    })

    props.edges.forEach((e) => {
      const [ax, ay] = at(e.u), [bx, by] = at(e.v)
      const d = Math.hypot(bx - ax, by - ay) || 1
      const ux = (bx - ax) / d, uy = (by - ay) / d
      const id = `${props.ids[e.u]}-${props.ids[e.v]}`
      // 공 사이의 간선은 공의 중심을 잇는다(공이 안쪽을 가린다)
      const cut = deep ? 0 : r
      const edge = {
        key: env.key('edge', id), kind: props.directed ? 'arrow' : 'line',
        x1: ax + ux * cut, y1: ay + uy * cut, x2: bx - ux * cut, y2: by - uy * cut, ...edgeStyle(e.tag),
      }
      if (e.tag) edge.tag = e.tag
      if (src.edges) edge.src = { ...src.edges, at: [e.u, e.v] }
      if (liftOf(e.u) > 0 || liftOf(e.v) > 0) { edge.lift1 = liftOf(e.u); edge.lift2 = liftOf(e.v) }
      out.push(edge)
      if (e.w !== null && d > 3 * r) {
        // 간선 옆으로 비켜 쓰고, 공간의 간선이면 간선 가운데 높이에서 카메라를 향한다
        const w = { key: env.key('weight', id), kind: 'text', x: (ax + bx) / 2 - uy * 9, y: (ay + by) / 2 + ux * 9, text: fmt(e.w), font: 'mono', size: 11, align: 'center', fill: 'muted', z: 1 }
        if (src.edges) w.src = { ...src.edges, at: [e.u, e.v] }
        if (deep) { w.lift = (liftOf(e.u) + liftOf(e.v)) / 2; w.billboard = true }
        out.push(w)
      }
    })

    for (let i = 0; i < n; i++) {
      const [cx, cy] = at(i)
      const tag = props.tags ? props.tags[i] : null
      const id = props.ids[i]
      const node = { key: env.key('node', id), kind: deep ? 'ball' : 'circle', cx, cy, r, ...circleStyle(tag, props.ramp ? props.ramp[i] : null), text: valueText(props.values[i]), font: 'mono', z: 2 }
      if (tag) node.tag = tag
      if (src.values) node.src = { ...src.values, at: i }
      if (deep) node.lift = liftOf(i)
      out.push(node)
      const ring = rings ? rings[i] : null
      if (ring !== null) {
        // 바탕 고리는 값이 있다는 표시, 채운 호는 값의 크기(가장 작은 값은 호가 없다)
        const rr = r + RING_GAP
        out.push({ key: env.key('ring', id), kind: 'path', points: arcPoints(cx, cy, rr, 1), closed: true, stroke: 'muted', size: 1.5, opacity: 0.45, z: 1 })
        if (ring > 0.01) out.push({ key: env.key('ringv', id), kind: 'path', points: arcPoints(cx, cy, rr, ring), stroke: 'accent', size: 2.5, z: 1 })
      }
      const lab = props.labels ? labelText(props.labels[i]) : ''
      if (lab) {
        // 트리 배치: 부모(위쪽 이웃)가 왼쪽 위에 있으면 간선이 왼쪽에서 들어오므로 오른쪽에, 아니면 왼쪽에 쓴다
        const right = treeLaid && fromLeft(i, cx, cy)
        const side = r + (ring !== null ? RING_GAP + 4 : 4)
        const t = treeLaid
          ? { key: env.key('label', id), kind: 'text', x: right ? cx + side : cx - side, y: cy, text: lab, font: 'mono', size: 11, align: right ? 'left' : 'right', fill: 'muted', z: 3 }
          : { key: env.key('label', id), kind: 'text', x: cx, y: cy - r - (ring !== null ? 13 : 8), text: lab, font: 'mono', size: 11, align: 'center', fill: 'muted', z: 3 }
        if (src.labels) t.src = { ...src.labels, at: i }
        out.push(up(t, i))
      }
    }

    props.markers.forEach((m, j) => {
      const [cx, cy] = at(m.at)
      out.push(up({ key: env.key('marker', j), kind: 'text', x: cx + r + (rings ? RING_GAP + 4 : 2), y: cy - r, text: m.text, font: 'sans', size: 10, fill: 'accent', z: 4 }, m.at))
    })
    return out
  },
}
