// 장면 품질 지표. 캔버스 밖으로 나간 노드 수와 겹친 글자 수를 센다.
// 겹친 글자는 글자 상자끼리 겹친 쌍과, 따로 놓인 글자(text 노드, 눈금·라벨 등)가 원이나 선을 덮는 쌍의 합이다.
// 글자 상자는 글자 폭을 크기의 0.6 배로 잡은 대략값이다(hit.js 와 같은 규칙).
// 도형 안 글자는 도형 안쪽 폭으로 자르고, 도형의 짧은 변이 14 미만이면 그리지 않으므로 세지 않는다.

import { flatShape } from '../scene/node.js'

const TOL = 1
const MIN_OVERLAP = 2
const SHAPE_PAD = 1

function textBox(n) {
  const size = n.size || 12
  const w = (n.text || '').length * size * 0.6
  const x = n.align === 'center' ? n.x - w / 2 : n.align === 'right' ? n.x - w : n.x
  return { x, y: n.y - size / 2, w, h: size }
}

/* 노드의 경계 상자. 그릴 것이 없으면 null */
export function boundsOf(n) {
  switch (n.kind) {
    case 'rect': case 'box': return { x: n.x, y: n.y, w: n.w, h: n.h }
    case 'circle': case 'ball': return { x: n.cx - n.r, y: n.cy - n.r, w: 2 * n.r, h: 2 * n.r }
    case 'line':
    case 'arrow': return { x: Math.min(n.x1, n.x2), y: Math.min(n.y1, n.y2), w: Math.abs(n.x2 - n.x1), h: Math.abs(n.y2 - n.y1) }
    case 'path': {
      if (!Array.isArray(n.points) || !n.points.length) return null
      const xs = n.points.map((p) => p[0]), ys = n.points.map((p) => p[1])
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
    }
    case 'text': return n.text ? textBox(n) : null
    default: return null
  }
}

/* 노드가 그리는 글자의 상자. 글자가 없거나 그려지지 않으면 null */
export function glyphBox(node) {
  const n = flatShape(node)
  if (typeof n.text !== 'string' || !n.text) return null
  if (n.kind === 'text') return textBox(n)
  if (n.kind !== 'rect' && n.kind !== 'circle') return null
  const b = boundsOf(n)
  const side = Math.min(b.w, b.h)
  if (side < 14) return null
  const size = n.size || 13
  const maxW = n.kind === 'rect' ? n.w - 4 : n.r * 1.7
  const w = Math.min(n.text.length * size * 0.6, maxW)
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2
  return { x: cx - w / 2, y: cy - size / 2, w, h: size }
}

/* W x H 캔버스 밖으로 TOL 넘게 나간 노드 수. 보이지 않는 노드(opacity 0)는 세지 않는다 */
export function countOutside(nodes, W, H) {
  let n = 0
  for (const node of nodes) {
    if ((node.opacity ?? 1) <= 0) continue
    const b = boundsOf(node)
    if (!b) continue
    if (b.x < -TOL || b.y < -TOL || b.x + b.w > W + TOL || b.y + b.h > H + TOL) n++
  }
  return n
}

/* 겹친 넓이가 MIN_OVERLAP 넘는 글자 상자 쌍의 수. x 로 정렬해 겹칠 수 있는 쌍만 본다 */
export function countTextOverlaps(nodes) {
  const boxes = nodes.filter((n) => (n.opacity ?? 1) > 0).map(glyphBox).filter(Boolean).sort((a, b) => a.x - b.x)
  let count = 0
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i]
    for (let j = i + 1; j < boxes.length && boxes[j].x < a.x + a.w; j++) {
      const b = boxes[j]
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      if (ox > 0 && oy > 0 && ox * oy > MIN_OVERLAP) count++
    }
  }
  return count
}

const sameSrc = (a, b) => !!(a.src && b.src) && JSON.stringify(a.src) === JSON.stringify(b.src)

/* 선분이 상자 안을 지나는지(Liang-Barsky) */
export function segmentHitsBox(x1, y1, x2, y2, b) {
  let t0 = 0, t1 = 1
  const dx = x2 - x1, dy = y2 - y1
  const edges = [[-dx, x1 - b.x], [dx, b.x + b.w - x1], [-dy, y1 - b.y], [dy, b.y + b.h - y1]]
  for (const [p, q] of edges) {
    if (p === 0) { if (q < 0) return false; continue }
    const r = q / p
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r }
  }
  return t0 < t1
}

/*
 * 따로 놓인 글자가 원이나 선(line, arrow)을 덮는 쌍의 수. 글자 상자는 SHAPE_PAD 만큼 넓혀 원에 닿는 것도 센다.
 * 같은 값에서 나온 노드끼리(src 가 같음, 예: 간선과 그 가중치 글자)는 세지 않는다
 */
export function countTextShapeOverlaps(nodes) {
  const vis = nodes.filter((n) => (n.opacity ?? 1) > 0)
  const texts = vis.filter((n) => n.kind === 'text' && n.text).map((n) => ({ n, b: textBox(n) }))
  const shapes = vis.map(flatShape).filter((n) => n.kind === 'circle' || n.kind === 'line' || n.kind === 'arrow')
  let count = 0
  for (const { n: t, b } of texts) {
    const pb = { x: b.x - SHAPE_PAD, y: b.y - SHAPE_PAD, w: b.w + 2 * SHAPE_PAD, h: b.h + 2 * SHAPE_PAD }
    for (const s of shapes) {
      if (sameSrc(t, s)) continue
      if (s.kind === 'circle') {
        const cx = Math.max(pb.x, Math.min(s.cx, pb.x + pb.w)), cy = Math.max(pb.y, Math.min(s.cy, pb.y + pb.h))
        if (Math.hypot(s.cx - cx, s.cy - cy) < s.r) count++
      } else if (segmentHitsBox(s.x1, s.y1, s.x2, s.y2, b)) count++
    }
  }
  return count
}

/* outside: 캔버스 밖 노드 수. overlaps: 글자끼리 겹친 쌍 + 글자가 원·선을 덮는 쌍. textText, textShape 는 그 둘 */
export function sceneMetrics(all, W, H) {
  // ghost 노드는 평면에 그리지 않으므로 세지 않는다
  const nodes = all.filter((n) => !n.ghost)
  const textText = countTextOverlaps(nodes)
  const textShape = countTextShapeOverlaps(nodes)
  return { outside: countOutside(nodes, W, H), overlaps: textText + textShape, textText, textShape }
}
