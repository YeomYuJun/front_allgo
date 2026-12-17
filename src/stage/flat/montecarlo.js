// 표본을 뽑는 범위의 상자, 영역의 경계, 무작위로 찍은 표본을 그린다.
import { colorsOf } from '../../lib/palette.js'
import { bg, cell, fgMute, line2 } from '../../lib/theme.js'
import { TAU } from '../points.js'
import { textRoom } from './cells.js'

const H = Math.PI / 2, STEPS = 24
// 쌍곡선 |xy| = π 에서 범위 ±2 안에 드는 조각을 사분면 (sx, sy) 에 놓는다
const hyperbola = (sx, sy) => Array.from({ length: STEPS + 1 }, (_, i) => { const x = H * (2 / H) ** (i / STEPS); return [sx * x, sy * Math.PI / x] })
const arc = (a, b) => Array.from({ length: 121 }, (_, i) => [a * Math.cos(i / 120 * TAU), b * Math.sin(i / 120 * TAU)])
const diamond = [[2, 0], [0, 2], [-2, 0], [0, -2], [2, 0]]

/* 영역마다 식, 표본을 뽑는 범위, 안쪽인지, 안쪽을 채울 도형(fill), 경계선(edge) */
export const REGIONS = {
  square: { label: 'Circle', eq: 'x² + y² ≤ 4', bounds: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, inside: (x, y) => x * x + y * y <= 4, fill: [arc(2, 2)], edge: [arc(2, 2)] },
  ellipse: { label: 'Ellipse', eq: 'x²/4 + y² ≤ 1', bounds: { xMin: -2.5, xMax: 2.5, yMin: -1.5, yMax: 1.5 }, inside: (x, y) => x * x / 4 + y * y <= 1, fill: [arc(2, 1)], edge: [arc(2, 1)] },
  diamond: { label: 'Diamond', eq: '|x| + |y| ≤ 2', bounds: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5 }, inside: (x, y) => Math.abs(x) + Math.abs(y) <= 2, fill: [diamond], edge: [diamond] },
  sin_product: {
    label: 'sin(xy) ≥ 0', eq: 'sin(xy) ≥ 0', bounds: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, inside: (x, y) => Math.sin(x * y) >= 0,
    fill: [[[0, 0], [0, 2], ...hyperbola(1, 1), [2, 0]], [[0, 0], [0, -2], ...hyperbola(-1, -1), [-2, 0]], [...hyperbola(1, -1), [2, -2]], [...hyperbola(-1, 1), [-2, 2]]],
    edge: [[[-2, 0], [2, 0]], [[0, -2], [0, 2]], ...[[1, 1], [-1, -1], [1, -1], [-1, 1]].map(([a, b]) => hyperbola(a, b))],
  },
}

/* 범위의 상자가 무대에 놓이는 자리와 길이 1 의 px */
export function regionBox(key, w, h) {
  const { xMin, xMax, yMin, yMax } = REGIONS[key].bounds, [top, bottom, side] = textRoom(w)
  const k = Math.min((w - side * 2) / (xMax - xMin), (h - top - bottom) / (yMax - yMin)), bw = (xMax - xMin) * k, bh = (yMax - yMin) * k
  return { k, x: (w - bw) / 2, y: top + (h - top - bottom - bh) / 2, w: bw, h: bh }
}

/* samples 는 응답의 points({ x, y, inside }) 이고 앞에서부터 count 개만 그린다 */
export function paintRegion(c, w, h, key, samples = [], count = 0) {
  const { bounds: { xMin, xMax, yMin, yMax }, fill, edge } = REGIONS[key], { acc } = colorsOf('montecarlo'), b = regionBox(key, w, h)
  const X = (x) => b.x + (x - xMin) * b.k, Y = (y) => b.y + (yMax - y) * b.k
  const path = (lists) => { c.beginPath(); for (const list of lists) list.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](X(x), Y(y))) }

  path(fill)
  c.fillStyle = cell()
  c.fill()
  c.strokeStyle = line2()
  c.lineWidth = 1
  c.strokeRect(b.x, b.y, b.w, b.h)

  // 표본의 둘레에 바탕색을 둘러 겹친 원도 하나씩 갈라 보인다
  const r = Math.max(1.6, (samples.length > 1500 ? 3 : samples.length > 600 ? 4 : 5) * Math.min(1, b.h / 620))
  const outer = fgMute(), ring = bg()
  for (let i = 0; i < count; i++) {
    const s = samples[i], x = X(s.x), y = Y(s.y)
    c.beginPath()
    c.arc(x, y, r + 0.8, 0, TAU)
    c.fillStyle = ring
    c.fill()
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.fillStyle = s.inside ? acc : outer
    c.fill()
  }

  path(edge)
  c.strokeStyle = acc
  c.lineWidth = 2.5
  c.lineJoin = 'round'
  c.stroke()
}
