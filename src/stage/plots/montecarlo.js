// 표본 범위의 상자와 영역의 경계, 무작위로 찍힌 표본을 점 좌표로 바꾼다.
import { TAU, fill, segment, tile } from '../points.js'
import { fitPlane, hash01, isNarrow, stageAspect } from './plane.js'

const Z = 0.25 // 흐려지지 않는 깊이
const FIRST = 1.02, RUN = 2 // 표본이 나타나는 순서 값의 시작과 길이

const arc = (a, b) => ({ length: TAU * Math.sqrt((a * a + b * b) / 2), at: (t) => [a * Math.cos(t * TAU), b * Math.sin(t * TAU)] })
const line = (x0, y0, x1, y1) => ({ length: Math.hypot(x1 - x0, y1 - y0), at: (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t] })
// 쌍곡선 xy = k 가운데 범위 ±2 안에 드는 조각
const hyperbola = (k, sx) => ({ length: 0.65, at: (t) => { const x = Math.PI / 2 * (4 / Math.PI) ** t; return [sx * x, k / (sx * x)] } })

/* 영역마다 식, 표본을 뽑는 범위, 안쪽인지, 경계선 */
export const REGIONS = {
  square: { label: 'Circle', eq: 'x² + y² ≤ 4', bounds: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, inside: (x, y) => x * x + y * y <= 4, edge: [arc(2, 2)] },
  ellipse: { label: 'Ellipse', eq: 'x²/4 + y² ≤ 1', bounds: { xMin: -2.5, xMax: 2.5, yMin: -1.5, yMax: 1.5 }, inside: (x, y) => x * x / 4 + y * y <= 1, edge: [arc(2, 1)] },
  diamond: {
    label: 'Diamond', eq: '|x| + |y| ≤ 2', bounds: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5 }, inside: (x, y) => Math.abs(x) + Math.abs(y) <= 2,
    edge: [line(2, 0, 0, 2), line(0, 2, -2, 0), line(-2, 0, 0, -2), line(0, -2, 2, 0)],
  },
  sin_product: {
    label: 'sin(xy) ≥ 0', eq: 'sin(xy) ≥ 0', bounds: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, inside: (x, y) => Math.sin(x * y) >= 0,
    edge: [line(-2, 0, 2, 0), line(0, -2, 0, 2), hyperbola(Math.PI, 1), hyperbola(Math.PI, -1), hyperbola(-Math.PI, 1), hyperbola(-Math.PI, -1)],
  },
}

const size = ({ xMin, xMax, yMin, yMax }) => [xMax - xMin, yMax - yMin]

/* 상자가 무대에 들어가는 시점 */
export function monteCarloView(key) {
  // 넓은 무대에서는 아래의 판독값과 닿지 않게 조금 줄여 위로 올린다
  const thin = isNarrow(stageAspect()), [w, h] = size(REGIONS[key].bounds), f = fitPlane(w, h, stageAspect()), k = Math.min(f.scale, 2.3 / w) * (thin ? 1 : 0.88)
  return [0, 0.02, k, thin ? 0 : 0.13, f.up + (thin ? 0 : 0.08), 1.5]
}

/* 점 N개의 좌표. samples 는 응답의 points({ x, y, inside }) */
export function monteCarloPoints(N, key, samples = []) {
  const { bounds, inside, edge } = REGIONS[key], { xMin, xMax, yMin, yMax } = bounds, [w, h] = size(bounds)
  const k = monteCarloView(key)[2], z = Z / k, parts = [], [wide, soft] = samples.length ? [0.14, 0.07] : [0.5, 0.34]
  for (let x = Math.ceil(xMin); x <= xMax; x++) parts.push(segment(N * 0.004, [x, yMin, z], [x, yMax, z], 0.09))
  for (let y = Math.ceil(yMin); y <= yMax; y++) parts.push(segment(N * 0.004, [xMin, y, z], [xMax, y, z], 0.09))
  const corner = [[xMin, yMin, z], [xMax, yMin, z], [xMax, yMax, z], [xMin, yMax, z]]
  corner.forEach((p, i) => parts.push(segment(N * 0.008, p, corner[(i + 1) % 4], 0.42)))
  // 영역의 안쪽을 옅게 칠한다
  parts.push({ w: N * wide, f: (j, n) => { const [a, b] = tile(j, n), x = xMin + a * w, y = yMin + b * h; return [x, y, z, inside(x, y) ? soft : -0.06, -1] } })
  const round = edge.reduce((a, e) => a + e.length, 0)
  for (const e of edge) parts.push({ w: N * 0.07 * e.length / round, f: (j, n) => { const [x, y] = e.at((j + 0.5) / n); return [x, y, z, 0.66, -1] } })

  const used = parts.reduce((a, q) => a + q.w, 0), n = samples.length
  // 표본 하나에 점 여러 개를 모아 작은 원판으로 그린다
  const m = n ? Math.min(n > 600 ? 30 : 64, Math.floor((N - used) / n)) : 0, r = (n > 1500 ? 0.0085 : n > 600 ? 0.0105 : 0.014) / k
  if (n) parts.push({ w: m * n, f: (j) => {
    const i = Math.min(n - 1, Math.floor(j / m)), c = j % m, s = samples[i], a = c * 2.39996, d = r * Math.sqrt((c + 0.5) / m)
    return [s.x + d * Math.cos(a), s.y + d * Math.sin(a), z, s.inside ? 0.52 : 0.3, FIRST + RUN * i / n]
  } })
  // 남는 점은 보이지 않게 상자 안에 둔다
  parts.push({ w: Math.max(1, N - used - m * n), f: (j) => [xMin + hash01(j) * w, yMin + hash01(j + 0.5) * h, z, -0.06, -1] })
  return fill(N, parts)
}

/* 표본 count 개까지 보일 때의 켜짐 값. after 는 다 찍은 뒤 지난 시간(초) */
export const monteCarloProgress = (count, total, after = 9) => (count < total ? FIRST + RUN * count / total - 1e-4 : FIRST + RUN + after * 4)
