// 좌표 (x, y) 에 놓인 노드 찾기. src 가 있는 노드만 보고 위에 그려진(z 가 큰) 것부터 판정한다.

import { zOrder } from './draw.js'

const LINE_TOL = 4

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function inPolygon(px, py, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j]
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/* 텍스트 노드의 대략 상자. 글자 폭을 크기의 0.6 배로 잡는다 */
function textBox(n) {
  const size = n.size || 12
  const w = (n.text || '').length * size * 0.6
  const x = n.align === 'center' ? n.x - w / 2 : n.align === 'right' ? n.x - w : n.x
  return { x, y: n.y - size / 2, w, h: size }
}

/* 노드 하나가 점을 덮는지 */
export function contains(n, x, y) {
  switch (n.kind) {
    case 'rect': case 'box': return x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h
    case 'circle': case 'ball': return Math.hypot(x - n.cx, y - n.cy) <= n.r
    case 'line':
    case 'arrow': return distToSegment(x, y, n.x1, n.y1, n.x2, n.y2) <= LINE_TOL
    case 'path': {
      if (n.closed && inPolygon(x, y, n.points)) return true
      for (let i = 1; i < n.points.length; i++) {
        const [x1, y1] = n.points[i - 1], [x2, y2] = n.points[i]
        if (distToSegment(x, y, x1, y1, x2, y2) <= LINE_TOL) return true
      }
      return false
    }
    case 'text': {
      const b = textBox(n)
      return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
    }
    default: return false
  }
}

/* 점 위의 가장 위 노드. 없으면 null */
export function hitNode(nodes, x, y) {
  const ordered = zOrder(nodes.filter((n) => n.src && !n.ghost && (n.opacity ?? 1) > 0))
  for (let i = ordered.length - 1; i >= 0; i--) if (contains(ordered[i], x, y)) return ordered[i]
  return null
}

/* 점 위 노드의 출처. 없으면 null */
export function hitSrc(nodes, x, y) {
  const n = hitNode(nodes, x, y)
  return n ? n.src : null
}
