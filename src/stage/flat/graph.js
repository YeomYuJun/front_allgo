// 가중치 그래프를 정면에 그린다. 노드는 이름이 든 원, 간선은 선과 가운데의 가중치다. 방향이 있으면 끝에 화살촉을 단다.
// 상태와 편집은 lib/graphLab.js 에 있다.
import { accent, bg, cell, fg, fgMute, stColor, wall } from '../../lib/theme.js'
import { nameOf } from '../../lib/graphLab.js'
import { mix } from './cells.js'

const FONT = 'Pretendard, sans-serif'
const REACH = 22 // 노드의 중심에서 이 거리 안을 누르면 그 노드다(손가락으로 누를 수 있는 44px)
const EDGE_REACH = 10 // 간선에서 이 거리 안을 누르면 그 간선이다
const BEND = 0.16 // 두 노드를 양쪽으로 잇는 방향 간선이 휘는 정도(길이에 대한 비)
const HEAD = 10 // 화살촉의 길이

/**
 * 그래프를 놓을 자리. rect 는 { x, y, w, h }(CSS px).
 * 돌려주는 것: r 노드의 반지름, xy(node) 화면 좌표, unit(x, y) 0~1 좌표, pick(x, y, graph) 그 자리의 노드나 간선
 */
export function fitGraph(rect) {
  const r = Math.min(rect.w, rect.h) < 300 ? 13 : 16, pad = r + 12
  const wide = Math.max(1, rect.w - pad * 2), tall = Math.max(1, rect.h - pad * 2)
  const xy = (n) => [rect.x + pad + n.x * wide, rect.y + pad + n.y * tall]
  const at = {
    r, xy,
    unit: (x, y) => [(x - rect.x - pad) / wide, (y - rect.y - pad) / tall],
    /* { node: id } 나 { edge: [u, v] }. 없으면 null. 노드가 간선보다 먼저다 */
    pick(x, y, graph) {
      let best = null, near = Math.max(REACH, r + 6)
      for (const n of graph.nodes) {
        const [nx, ny] = xy(n), d = Math.hypot(x - nx, y - ny)
        if (d <= near) { near = d; best = { node: n.id } }
      }
      if (best) return best
      near = EDGE_REACH
      for (const e of graph.edges) {
        const d = Math.min(...curveOf(at, graph, e).points.map(([px, py]) => Math.hypot(x - px, y - py)))
        if (d <= near) { near = d; best = { edge: [e.u, e.v] } }
      }
      return best
    },
  }
  return at
}

/* 간선 하나의 선. 노드의 테두리에서 시작해 테두리에서 끝난다. points 는 선 위의 점 17개, mid 는 가중치를 쓰는 자리, turn 은 끝의 방향 */
function curveOf(at, graph, e) {
  const [ax, ay] = at.xy(graph.nodes[e.u]), [bx, by] = at.xy(graph.nodes[e.v])
  const long = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / long, uy = (by - ay) / long
  // 반대 방향의 간선이 함께 있으면 서로 겹치지 않게 진행 방향의 왼쪽으로 휜다
  const bend = graph.directed && graph.edge(e.v, e.u) ? long * BEND : 0
  const cx = (ax + bx) / 2 + uy * bend, cy = (ay + by) / 2 - ux * bend
  const cut = Math.min(at.r, long / 2 - 1) / long, points = []
  for (let i = 0; i <= 16; i++) {
    const t = cut + (1 - cut * 2) * i / 16, s = 1 - t
    points.push([s * s * ax + 2 * s * t * cx + t * t * bx, s * s * ay + 2 * s * t * cy + t * t * by])
  }
  const [px, py] = points[15], [qx, qy] = points[16]
  return { points, mid: points[8], turn: Math.atan2(qy - py, qx - px) }
}

/* 뒤의 선에 묻히지 않게 바탕색 테두리를 두른 글자 */
function label(c, text, x, y, color, size, align = 'center') {
  c.font = `600 ${size}px ${FONT}`
  c.textAlign = align
  c.textBaseline = 'middle'
  c.lineWidth = 5
  c.lineJoin = 'round'
  c.strokeStyle = bg()
  c.strokeText(text, x, y)
  c.fillStyle = color
  c.fillText(text, x, y)
}

/* 간선의 상태별 [색, 굵기, 점선, 가중치 글자색] */
function edgeLook(state, acc) {
  const reject = mix(bg(), stColor('reject'), 0.7)
  return {
    idle: [mix(wall(), fg(), 0.3), 2, null, fg()],
    done: [stColor('done'), 2, null, fgMute()],
    path: [acc, 4, null, fg()],
    active: [fg(), 3, null, fg()],
    candidate: [stColor('candidate'), 2.5, null, fg()],
    compare: [stColor('compare'), 2.5, null, fg()],
    reject: [reject, 2, [5, 4], reject],
  }[state || 'idle']
}

/* 노드의 상태별 [면, 테두리, 테두리 굵기, 글자색] */
function nodeLook(state, acc) {
  return {
    idle: [cell(), fgMute(), 1.5, fg()],
    done: [stColor('done'), null, 0, fg()],
    path: [acc, null, 0, bg()],
    active: [fg(), null, 0, bg()],
    candidate: [cell(), stColor('candidate'), 2.5, fg()],
    compare: [cell(), stColor('compare'), 2.5, fg()],
    reject: [cell(), stColor('reject'), 2.5, fg()],
  }[state || 'idle']
}

function ring(c, x, y, r, color, width, dash = null) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.setLineDash(dash || [])
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
  c.setLineDash([])
}

/* 이름이 든 원 하나. 포레스트처럼 그래프 밖에서 같은 모양의 노드를 그릴 때도 쓴다 */
export function paintNode(c, x, y, r, id, state, acc = accent()) {
  const [fill, edge, width, ink] = nodeLook(state, acc)
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = fill
  c.fill()
  if (edge) ring(c, x, y, r - width / 2, edge, width)
  c.font = `600 ${r < 15 ? 13 : 14}px ${FONT}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = ink
  c.fillText(nameOf(id), x, y + 1)
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {{x:number, y:number, w:number, h:number}} rect  그래프가 쓰는 자리
 * @param {object} graph  createGraphLab 이 돌려준 것
 * @param {object} [marks]
 * @param {Map<number, string>} [marks.nodes]  노드 id -> 상태. 상태는 idle, done, path, active, candidate, compare, reject
 * @param {Map<string, string>} [marks.edges]  graph.key(u, v) -> 상태
 * @param {Map<number, string>} [marks.notes]  노드 옆에 쓰는 글자(거리 값 등)
 * @param {string} [marks.acc]  강조색. 없으면 사이트의 강조색
 * @param {object} [marks.picked]  고른 것. { node } 나 { edge: [u, v] }. over 는 가리킨 것
 * @param {object} [marks.rubber]  잇는 동안의 선 { from, x, y }
 * @param {number} [marks.anchor]  키보드로 잇기를 시작한 노드
 * @returns {object} fitGraph(rect). 포인터의 자리를 찾는 데 쓴다
 */
export function paintGraph(c, rect, graph, marks = {}) {
  const at = fitGraph(rect), { nodes, edges } = graph, acc = marks.acc || accent(), size = at.r < 15 ? 13 : 14
  const stateOf = (e) => marks.edges?.get(graph.key(e.u, e.v)) || 'idle'
  const isEdge = (m, e) => !!m?.edge && graph.key(...m.edge) === graph.key(e.u, e.v)
  const shapes = edges.map((e) => ({ e, state: stateOf(e), ...curveOf(at, graph, e) }))
  // 상태가 있는 간선을 나중에 그려 기본 간선에 덮이지 않게 한다
  shapes.sort((a, b) => (a.state !== 'idle') - (b.state !== 'idle'))

  c.lineCap = 'round'
  c.lineJoin = 'round'
  for (const { e, state, points, turn } of shapes) {
    const [color, width, dash] = edgeLook(state, acc), held = isEdge(marks.picked, e), aimed = isEdge(marks.over, e)
    const [ex, ey] = points[16]
    // 화살촉이 있으면 선은 화살촉의 밑변에서 멈춘다
    const stop = graph.directed ? [ex - Math.cos(turn) * HEAD * 0.8, ey - Math.sin(turn) * HEAD * 0.8] : [ex, ey]
    const trace = () => { c.beginPath(); points.slice(0, 16).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.lineTo(...stop) }
    if (held || aimed) { trace(); c.strokeStyle = held ? fg() : fgMute(); c.lineWidth = width + (held ? 6 : 4); c.globalAlpha = held ? 0.35 : 0.3; c.stroke(); c.globalAlpha = 1 }
    trace()
    c.setLineDash(dash || [])
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
    c.setLineDash([])
    if (!graph.directed) continue
    const wing = HEAD * 0.5 + width * 0.5
    c.beginPath()
    c.moveTo(ex, ey)
    for (const s of [-1, 1]) c.lineTo(ex - Math.cos(turn) * HEAD + Math.sin(turn) * wing * s, ey - Math.sin(turn) * HEAD - Math.cos(turn) * wing * s)
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  for (const { e, state, mid } of shapes) label(c, String(e.w), mid[0], mid[1] + 1, edgeLook(state, acc)[3], size)

  if (marks.rubber && nodes[marks.rubber.from]) {
    const [x, y] = at.xy(nodes[marks.rubber.from])
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(marks.rubber.x, marks.rubber.y)
    c.setLineDash([5, 4])
    c.strokeStyle = fg()
    c.lineWidth = 2
    c.stroke()
    c.setLineDash([])
  }

  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2
  for (const n of nodes) {
    const [x, y] = at.xy(n)
    paintNode(c, x, y, at.r, n.id, marks.nodes?.get(n.id), acc)
    if (marks.picked?.node === n.id || marks.rubber?.from === n.id) ring(c, x, y, at.r + 4, fg(), 2)
    else if (marks.over?.node === n.id) ring(c, x, y, at.r + 4, fgMute(), 1.5)
    if (marks.anchor === n.id) ring(c, x, y, at.r + 8, fg(), 2, [4, 4])
    const note = marks.notes?.get(n.id)
    if (note === undefined || note === '') continue
    // 글자는 그래프의 가운데에서 먼 쪽에 둔다
    const left = x < cx, up = y < cy
    label(c, note, x + (left ? -1 : 1) * (at.r + 6), y + (up ? -1 : 1) * (at.r + 2), fg(), size, left ? 'right' : 'left')
  }
  return at
}
