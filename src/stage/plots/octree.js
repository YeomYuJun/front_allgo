// Octree Nearest Neighbor 의 그림. 점은 점 무대의 좌표로 바꾸고, 상자와 구와 표시는 겹침 캔버스에 3차원 자리를 화면 px 로 바꿔 그린다.
import { colorsOf } from '../../lib/palette.js'
import { boxEdges, bornAt, faintDepth, ringsOf, searchState, splitAt, splitEdges } from '../../lib/octreeLab.js'
import { fgMute, stColor, tokenColor } from '../../lib/theme.js'
import { textRoom } from '../flat/cells.js'
import { INK, TAU, dot, tag } from '../points.js'
import { FACE } from './plane.js'

const HALF = 0.8 // 무대에서 자료 0~1 의 절반 길이
const BLOB = 0.0042 // 자료 점 하나를 이루는 무대 점들의 반지름
const PER_MOST = 24 // 자료 점 하나에 쓰는 무대 점의 상한
const FAINT_LIMIT = 2400 // 흐린 상자에 쓰는 선분 수의 상한
const SCAN_MOST = 120 // 테두리를 그리는 열어 본 상자 수의 상한
const kept = {} // 마지막으로 만든 선분 목록
const SOLID = [0.6, 0.42, 0.6, 0, 0.05, 1.25] // 입체의 시점

/* 평면의 시점. 정사각형이 글자가 쓰는 여백을 뺀 자리에 들어가게 크기를 정한다 */
function planeView(w, h) {
  const [top, bottom, side] = textRoom(w), fit = Math.max(40, Math.min(h - top - bottom - 20, w - side * 2 - 20))
  return [0, 0, fit / h / (HALF * FACE.scale), 0, (bottom - top) / h, 1.5]
}
export const octreeView = (flat, w, h) => (flat ? planeView(w, h) : SOLID)

/* 자료 좌표를 무대 좌표로. 평면의 점은 흐려지지 않는 깊이(FACE.z)에 둔다. scale 은 평면 시점의 크기 */
export function toStage(p, dims, scale) {
  return [(p[0] - 0.5) * 2 * HALF, (p[1] - 0.5) * 2 * HALF, dims === 2 ? FACE.z / scale : ((p[2] ?? 0.5) - 0.5) * 2 * HALF]
}

const hash = (i) => { const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v) }

/* 자료 점 하나에 쓰는 무대 점의 수 */
export const perPoint = (N, count) => Math.max(1, Math.min(PER_MOST, Math.floor(N * 0.8 / count)))

/* 점 N개의 좌표. 자료 점마다 작은 공 안에 무대 점을 모으고 순서 값에 넣은 순서를 담는다. 남는 무대 점은 꺼 둔다 */
export function octreePoints(N, points, dims, scale = 1) {
  const out = new Float32Array(N * 5), n = points.length, per = perPoint(N, n)
  for (let i = 0, o = 0; i < N; i++, o += 5) {
    const k = Math.floor(i / per)
    if (k >= n) { out[o + 3] = -0.05; out[o + 4] = -1; continue }
    const p = toStage(points[k], dims, scale), rad = BLOB * Math.cbrt(hash(i * 3 + 1)), t = hash(i * 3 + 2) * TAU
    const z = dims === 2 ? 0 : hash(i * 3 + 3) * 2 - 1, s = Math.sqrt(1 - z * z)
    out[o] = p[0] + rad * s * Math.cos(t)
    out[o + 1] = p[1] + rad * s * Math.sin(t)
    out[o + 2] = p[2] + rad * z
    out[o + 3] = 0.62
    out[o + 4] = 1.02 + 0.6 * k / n
  }
  return out
}

/* 점 k 개를 넣은 때의 켜짐 값. 다 만든 뒤에는 3 을 돌려줘 막 켜진 점에 더해지는 밝기가 남지 않게 한다 */
export const octreeProgress = (k, count, done) => (done ? 3 : 1.02 + 0.6 * k / Math.max(1, count))

/**
 * 무대 위에 겹치는 표시: 상자, 구, 찾을 위치, 가장 가까운 점.
 * @param {Function} pr  무대 좌표를 화면 px 로
 * @param {object} s  { dims, scale, points, nodes, boxes, steps, query, view: { phase, built, step } }
 */
export function octreeInk(c, pr, { dims, scale, points, nodes, boxes, steps, query, view }, w) {
  const at = (p) => pr(toStage(p, dims, scale)), acc = colorsOf('octree').acc
  const k = view.phase === 'build' ? Math.floor(view.built) : points.length
  const lines = (list, color, width) => {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    for (const [a, b] of list) { c.moveTo(...at(a)); c.lineTo(...at(b)) }
    c.stroke()
  }
  c.lineCap = c.lineJoin = 'round'

  // 회전하는 동안에는 매 프레임 다시 그린다. 선분의 자료 좌표는 단계가 바뀔 때만 다시 만들고 프레임마다는 화면 자리만 구한다
  if (kept.nodes !== nodes || kept.k !== k) {
    // 흐린 상자: 바깥 상자와 쪼개진 상자를 가르는 선. 선분이 많으면 얕은 깊이까지만 그린다
    const split = boxes.filter((_, i) => splitAt(nodes, i, k)), deep = faintDepth(split, FAINT_LIMIT, dims === 2 ? 2 : 15)
    kept.faint = [...boxEdges(boxes[0], dims), ...split.filter((b) => b.depth <= deep).flatMap((b) => splitEdges(b, dims))]
    kept.fresh = [...new Set(bornAt(nodes, k).map((i) => nodes.parent[i]))].flatMap((i) => splitEdges(boxes[i], dims))
    kept.nodes = nodes
    kept.k = k
  }
  lines(kept.faint, tokenColor('--line', 'rgba(160,210,210,.14)'), 1)
  if (view.phase === 'build') lines(kept.fresh, INK.fg, 2)

  const q = query.slice(0, dims), Q = at(q)
  let reach = 0 // 화면에 그려진 구의 가장 먼 자리까지의 거리(px)
  let away = [0, -1] // 가장 가까운 점의 반대쪽을 가리키는 화면 방향
  if (view.phase === 'find' || view.phase === 'done') {
    const n = Math.floor(view.step)
    if (kept.steps !== steps || kept.n !== n || kept.of !== nodes) {
      kept.state = searchState(steps, n)
      // 열어 본 상자가 많으면 가장 나중에 연 것부터 SCAN_MOST 개만 그린다
      kept.scanned = kept.state.scanned.slice(-SCAN_MOST).flatMap((i) => boxEdges(boxes[i], dims))
      kept.steps = steps
      kept.n = n
      kept.of = nodes
    }
    const st = kept.state, now = view.phase === 'find' ? st.now : null
    lines(kept.scanned, fgMute(), 1)
    if (now && now.type !== 'prune') lines(boxEdges(boxes[now.node], dims), INK.fg, 2)
    if (now && now.type === 'prune') lines(now.nodes.flatMap((i) => boxEdges(boxes[i], dims)), stColor('reject'), 2)
    if (st.best >= 0) {
      c.strokeStyle = acc
      c.lineWidth = 2
      c.beginPath()
      for (const ring of ringsOf(q, st.radius, dims)) {
        ring.forEach((p, i) => {
          const s = at(p)
          reach = Math.max(reach, Math.hypot(s[0] - Q[0], s[1] - Q[1]))
          if (i) c.lineTo(...s); else c.moveTo(...s)
        })
      }
      const B = at(points[st.best]), far = Math.hypot(Q[0] - B[0], Q[1] - B[1])
      if (far > 1) away = [(Q[0] - B[0]) / far, (Q[1] - B[1]) / far]
      c.moveTo(...Q)
      c.lineTo(...B)
      c.stroke()
      if (now && now.type === 'scan') for (const i of now.points) if (i !== st.best) dot(c, at(points[i]), 5, null, stColor('compare'))
      dot(c, B, 6, acc, INK.panel)
    }
  }
  dot(c, Q, 6, INK.panel, INK.fg)
  // 구가 작으면(60px 미만) 이름이 구의 선과 겹치므로 구의 테두리 밖 8px 에 둔다. 위에 자리가 없으면 아래에 둔다.
  // 구가 크면 찾을 위치 옆, 가장 가까운 점과 잇는 선의 반대쪽에 둔다
  let x = Q[0] + away[0] * 44, y = Q[1] + away[1] * 22
  if (reach < 60) { const gap = Math.max(16, reach + 16); x = Q[0]; y = Q[1] - gap > 64 ? Q[1] - gap : Q[1] + gap }
  tag(c, '찾을 위치', Math.max(40, Math.min(w - 40, x)), y, 'center')
  if (dims === 3) for (const [p, t] of [[[1.08, 0, 0], 'x'], [[0, 1.08, 0], 'y'], [[0, 0, 1.08], 'z']]) tag(c, t, ...at(p), 'center', 'italic 18px Newsreader, serif')
}
