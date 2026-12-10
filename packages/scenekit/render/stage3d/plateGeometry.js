// 판 하나의 노드를 3차원 도형 자료로 바꾼다. three 와 DOM 에 기대지 않는 순수 함수만 둔다.
// 판 좌표: 판의 가운데가 원점, x 는 오른쪽, y 는 위, z 는 보는 쪽이다. 노드 좌표(px)에 unit 을 곱하고 높이에는 depth 를 더 곱한다.
// 텍스처 좌표: 판 그림의 왼쪽 아래가 (0, 0) 이다.

import { zOrder } from '../draw.js'
import { extentOf } from '../model.js'
import { liftOf } from '../../scene/depth.js'
import { fillRgb, strokeRgb } from '../color.js'

// 떠오른 노드의 그림을 잘라 올 때 범위 밖으로 더 잡는 여백(px). 외곽선과 강조 테두리, 글자 폭 어림의 오차를 덮는다
const PAD_SHAPE = 3
const PAD_TEXT = 6
// 옆면의 밝기(채움 색에 곱한다): 아래, 오른쪽, 위, 왼쪽
const SHADE = [0.62, 0.5, 0.86, 0.72]
// 옆면 색에 더하는 밝기. 바탕과 비슷하게 어두운 채움의 옆면이 바탕에 묻히지 않게 한다
const SHADE_LIFT = 0.07
// 이보다 흐린 도형은 옆면을 세우지 않는다
const WALL_MIN_OPACITY = 0.5

const isLine = (n) => n.kind === 'line' || n.kind === 'arrow' || n.kind === 'path'

/*
 * 노드를 그리는 방식별로 나눈다.
 * floor: 판 그림에 그리는 노드, tops: 떠올라 따로 붙이는 rect, circle, text, lines: 떠오른 선(line, arrow, path)
 */
export function partition(nodes) {
  const floor = [], tops = [], lines = []
  for (const n of nodes) {
    if ((n.opacity ?? 1) <= 0) continue
    if (liftOf(n) <= 0) floor.push(n)
    else if (isLine(n)) lines.push(n)
    else {
      tops.push(n)
      // 떠오른 원이 판의 어느 자리 위에 있는지 보이게 판에 옅은 원을 남긴다
      if (n.kind === 'circle' && n.lift > 2) floor.push({ key: `${n.key}:foot`, kind: 'circle', cx: n.cx, cy: n.cy, r: n.r * 0.8, fill: 'muted', opacity: 0.22 * (n.opacity ?? 1) })
    }
  }
  return { floor, tops, lines }
}

function boundsOf(n) {
  const b = extentOf(n)
  if (!b) return null
  const pad = n.kind === 'text' ? PAD_TEXT : PAD_SHAPE
  return { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }
}

/*
 * 떠오른 노드마다 판과 나란한 사각형 하나. 낮은 것부터(같으면 그리기 순서대로) 놓아 뒤의 것이 앞의 것을 덮게 한다.
 * 반환: { position, uv, index, order }. order 는 사각형 순서의 노드 배열이다.
 */
export function buildTops(tops, box, unit, depth) {
  const order = zOrder(tops).map((n, i) => ({ n, i })).sort((a, b) => (a.n.lift || 0) - (b.n.lift || 0) || a.i - b.i).map((x) => x.n)
  const position = [], uv = [], index = []
  const kept = []
  for (const n of order) {
    const b = boundsOf(n)
    if (!b) continue
    const x0 = (b.x - box.x - box.w / 2) * unit, x1 = (b.x + b.w - box.x - box.w / 2) * unit
    const y0 = (box.y + box.h / 2 - b.y - b.h) * unit, y1 = (box.y + box.h / 2 - b.y) * unit
    const z = (n.lift || 0) * unit * depth
    const u0 = (b.x - box.x) / box.w, u1 = (b.x + b.w - box.x) / box.w
    const v0 = 1 - (b.y + b.h - box.y) / box.h, v1 = 1 - (b.y - box.y) / box.h
    const base = position.length / 3
    position.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    index.push(base, base + 1, base + 2, base, base + 2, base + 3)
    kept.push(n)
  }
  return { position, uv, index, order: kept }
}

/*
 * 떠오른 rect 의 옆면 네 장(판에서 높이까지). 색은 채움 색에 면마다 다른 밝기를 곱한 것이다.
 * uv 는 그 rect 의 가운데로 두어, 옆면을 가리켜도 같은 칸으로 판정되게 한다.
 * 반환: { position, color, uv, index }
 */
export function buildWalls(tops, box, unit, depth) {
  const position = [], color = [], uv = [], index = []
  for (const n of tops) {
    if (n.kind !== 'rect' || !(n.lift > 0) || (n.opacity ?? 1) < WALL_MIN_OPACITY || !n.fill) continue
    const x0 = (n.x - box.x - box.w / 2) * unit, x1 = (n.x + n.w - box.x - box.w / 2) * unit
    const y1 = (box.y + box.h / 2 - n.y) * unit, y0 = (box.y + box.h / 2 - n.y - n.h) * unit
    const z = n.lift * unit * depth
    const rgb = fillRgb(n)
    const cu = (n.x + n.w / 2 - box.x) / box.w, cv = 1 - (n.y + n.h / 2 - box.y) / box.h
    // 아래(y0), 오른쪽(x1), 위(y1), 왼쪽(x0)
    const sides = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]
    sides.forEach(([ax, ay, bx, by], s) => {
      const base = position.length / 3
      position.push(ax, ay, 0, bx, by, 0, bx, by, z, ax, ay, z)
      for (let k = 0; k < 4; k++) { color.push(rgb[0] * SHADE[s] + SHADE_LIFT, rgb[1] * SHADE[s] + SHADE_LIFT, rgb[2] * SHADE[s] + SHADE_LIFT * 1.3); uv.push(cu, cv) }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3)
    })
  }
  return { position, color, uv, index }
}

/*
 * 떠오른 선의 선분 목록. arrow 는 끝에 화살촉 선분 둘을 더하고, 떠오른 circle 마다 판까지 내린 기둥 선분을 더한다.
 * 반환: { position: [x1, y1, z1, x2, y2, z2, ...], color: [r, g, b, r, g, b, ...] }(선분마다 점 둘)
 */
export function buildLines(lines, tops, box, unit, depth) {
  const position = [], color = []
  const P = (x, y, lift) => [(x - box.x - box.w / 2) * unit, (box.y + box.h / 2 - y) * unit, lift * unit * depth]
  const seg = (a, b, rgb, alpha = 1) => {
    position.push(...a, ...b)
    for (let k = 0; k < 2; k++) color.push(rgb[0] * alpha, rgb[1] * alpha, rgb[2] * alpha)
  }
  for (const n of lines) {
    const rgb = strokeRgb(n, 'muted')
    const fade = Math.max(0.15, n.opacity ?? 1)
    if (n.kind === 'path') {
      const pts = n.points.map(([x, y], i) => P(x, y, (n.lifts && n.lifts[i]) || 0))
      for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], rgb, fade)
      if (n.closed && pts.length > 2) seg(pts[pts.length - 1], pts[0], rgb, fade)
      continue
    }
    const l1 = n.lift1 ?? n.lift ?? 0, l2 = n.lift2 ?? n.lift ?? 0
    seg(P(n.x1, n.y1, l1), P(n.x2, n.y2, l2), rgb, fade)
    if (n.kind === 'arrow') {
      const ang = Math.atan2(n.y2 - n.y1, n.x2 - n.x1)
      const hl = Math.max(6, (n.size || 2) * 3.5)
      for (const d of [-0.45, 0.45]) seg(P(n.x2, n.y2, l2), P(n.x2 - hl * Math.cos(ang + d), n.y2 - hl * Math.sin(ang + d), l2), rgb, fade)
    }
  }
  for (const n of tops) {
    if (n.kind !== 'circle' || !(n.lift > 2) || (n.opacity ?? 1) < WALL_MIN_OPACITY) continue
    seg(P(n.cx, n.cy, 0), P(n.cx, n.cy, n.lift), strokeRgb({ stroke: 'muted' }), 0.7)
  }
  return { position, color }
}

/* 판 그림이 바뀌었는지 가리는 값. 노드의 자리, 모양, 글자, 색, 강조를 섞은 32비트 수 */
export function signature(nodes) {
  let h = 2166136261
  const mix = (v) => { h ^= v; h = Math.imul(h, 16777619) }
  const str = (s) => { for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i)) }
  const num = (v) => mix(Math.round((v || 0) * 16))
  for (const n of nodes) {
    str(n.key); str(n.kind)
    num(n.x); num(n.y); num(n.w); num(n.h); num(n.cx); num(n.cy); num(n.r); num(n.x1); num(n.y1); num(n.x2); num(n.y2)
    num(n.lift); num(n.lift1); num(n.lift2); num(n.opacity ?? 1); num(n.flash); num(n.size)
    if (n.text) str(n.text)
    if (n.tag) str(n.tag)
    if (typeof n.fill === 'string') str(n.fill)
    else if (n.fill && typeof n.fill === 'object') num(n.fill.ramp ?? n.fill.series)
    if (typeof n.stroke === 'string') str(n.stroke)
    mix(n.recent ? 1 : 0); mix(n.dash ? 2 : 0)
    if (n.points) for (const [x, y] of n.points) { num(x); num(y) }
    if (n.lifts) for (const v of n.lifts) num(v)
  }
  return h >>> 0
}
