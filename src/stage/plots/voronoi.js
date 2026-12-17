// 보로노이 응답(격자 칸마다 가장 가까운 기준점의 번호)을 점 좌표로 바꾼다.
// 점마다 응답에서 이웃한 칸의 기준점만 견주어 경계가 격자보다 매끈하게 나온다.
import { colorsOf } from '../../lib/palette.js'
import { INK, dot, fill } from '../points.js'
import { stage } from '../stage.js'
import { fitPlane, hash01, isNarrow, stageAspect } from './plane.js'

const SIZE = 2 // 무대에서 단위 정사각형의 한 변
const NEAR = 0.25 // 흐려지지 않는 깊이
const RING = 0.05 // 기준점에서 같은 거리에 있는 곳을 잇는 선의 간격

const DIST = {
  euclid: (x, y, s) => Math.hypot(x - s[0], y - s[1]),
  manhattan: (x, y, s) => Math.abs(x - s[0]) + Math.abs(y - s[1]),
}
// 거리의 기울기
const GRAD = {
  euclid: (x, y, s) => { const d = Math.hypot(x - s[0], y - s[1]) || 1; return [(x - s[0]) / d, (y - s[1]) / d] },
  manhattan: (x, y, s) => [Math.sign(x - s[0]), Math.sign(y - s[1])],
}

export function voronoiView() {
  const asp = stageAspect(), f = fitPlane(SIZE, SIZE, asp)
  if (isNarrow(asp)) return [0, 0.02, f.scale, 0, f.up, 3]
  // 오른쪽 위의 안내(폭 310px)와 겹치지 않는 크기
  const [w, h] = stage.size()
  return [0, 0.02, Math.min(f.scale, Math.max(0.6, (w - 620) / h)), 0, f.up, 3]
}
export const voronoiAt = (u, v) => [(u - 0.5) * SIZE, (0.5 - v) * SIZE, NEAR]

/* 이웃한 칸의 주인이 다른 자리마다 두 거리가 같아지는 점과 경계의 방향을 구한다 */
export function borderPoints(owner, sites, metric) {
  const g = owner.length, dist = DIST[metric], grad = GRAD[metric], out = []
  const cross = (x0, y0, x1, y1, i, j) => {
    const a = sites[i], b = sites[j], f0 = dist(x0, y0, a) - dist(x0, y0, b), f1 = dist(x1, y1, a) - dist(x1, y1, b)
    const t = f0 === f1 ? 0.5 : Math.max(0, Math.min(1, f0 / (f0 - f1))), x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t
    const p = grad(x, y, a), q = grad(x, y, b), dx = p[0] - q[0], dy = p[1] - q[1], l = Math.hypot(dx, dy)
    out.push([x, y, l ? -dy / l : 0, l ? dx / l : 0])
  }
  for (let r = 0; r < g; r++) for (let c = 0; c < g; c++) {
    const i = owner[r][c], x = (c + 0.5) / g, y = (r + 0.5) / g
    if (c + 1 < g && owner[r][c + 1] !== i) cross(x, y, x + 1 / g, y, i, owner[r][c + 1])
    if (r + 1 < g && owner[r + 1][c] !== i) cross(x, y, x, y + 1 / g, i, owner[r + 1][c])
  }
  return out
}

/* 점 N개의 좌표. 기준점이 없으면 테두리만 남는다 */
export function voronoiPoints(N, { owner = [], sites = [], metric = 'euclid' }) {
  const g = owner.length, dist = DIST[metric], border = g ? borderPoints(owner, sites, metric) : [], K = border.length
  const corner = [[0, 0], [1, 0], [1, 1], [0, 1]], side = []
  corner.forEach(([u, v], i) => {
    const [s, t] = corner[(i + 1) % 4]
    side.push({ w: 0.6, f: (j, n) => { const k = (j + 0.5) / n, x = u + (s - u) * k, y = v + (t - v) * k; return [...voronoiAt(x, y), 0.4, -1] } })
  })
  // 경계는 길이에 맞춰 켜고 남는 점은 숨긴다
  const bright = Math.min(1, K * 22 / (N * 0.3))
  return fill(N, [
    ...side,
    { w: 67.6, f: (j, n) => {
      const x = (j + 0.5) / n, y = (0.5 + j * 0.6180339887) % 1
      if (!g) return [...voronoiAt(x, y), -0.06, -1]
      const c = Math.min(g - 1, Math.floor(x * g)), r = Math.min(g - 1, Math.floor(y * g))
      let best = owner[r][c], d = dist(x, y, sites[best])
      for (const k of [owner[r][Math.max(0, c - 1)], owner[r][Math.min(g - 1, c + 1)], owner[Math.max(0, r - 1)][c], owner[Math.min(g - 1, r + 1)][c]]) {
        if (k !== best) { const e = dist(x, y, sites[k]); if (e < d) { d = e; best = k } }
      }
      // 영역마다 밝기를 조금씩 다르게 하고, 기준점에서 같은 거리인 곳을 고리로 밝힌다
      const ring = Math.abs(d / RING % 1 - 0.5) * 2
      return [...voronoiAt(x, y), 0.1 + 0.22 * hash01(best + 3) + 0.42 * Math.exp(-d * 4) * ring ** 5, -1]
    } },
    { w: 30, f: (j, n) => {
      const i = Math.floor(j / n * K), p = border[i]
      if (!p || hash01(j) > bright) return [...voronoiAt(0.5, 0.5), -0.06, -1]
      const t = (hash01(j + 0.3) - 0.5) * 1.2 / g, clip = (v) => Math.max(0, Math.min(1, v))
      return [...voronoiAt(clip(p[0] + p[2] * t), clip(p[1] + p[3] * t)), 0.6, -1]
    } },
  ])
}

/* 무대 위에 겹치는 표시: 들로네 선, 기준점, 고른 기준점과 키보드의 자리 */
export function voronoiInk(c, pr, { sites, edges, held, cursor }) {
  const at = sites.map(([u, v]) => pr(voronoiAt(u, v)))
  if (edges) {
    c.beginPath()
    for (const [i, j] of edges) if (at[i] && at[j]) { c.moveTo(...at[i]); c.lineTo(...at[j]) }
    c.strokeStyle = 'rgba(230,237,234,.7)'
    c.lineWidth = 1.5
    c.stroke()
  }
  at.forEach((p, i) => dot(c, p, i === held ? 8 : 5.5, i === held ? colorsOf('voronoi').hot : colorsOf('voronoi').acc, INK.panel))
  if (cursor) {
    const [x, y] = pr(voronoiAt(...cursor))
    c.beginPath()
    c.moveTo(x - 14, y); c.lineTo(x - 5, y); c.moveTo(x + 5, y); c.lineTo(x + 14, y)
    c.moveTo(x, y - 14); c.lineTo(x, y - 5); c.moveTo(x, y + 5); c.lineTo(x, y + 14)
    c.strokeStyle = INK.fg
    c.lineWidth = 2
    c.stroke()
  }
}
