// Plotter 의 응답(곡면 격자와 경사하강 경로)을 점 좌표로 바꾼다.
import { colorsOf } from '../../lib/palette.js'
import { INK, TAU, clamp, dot, fill, segment, tag } from '../points.js'

const HALF = 1.5 // 무대에서 정의역 절반의 길이
const TALL = 1.1 // 무대에서 곡면의 높이

// 좌우 각도, 위아래 각도, 크기, 옮긴 거리 둘, 밝기. Rosenbrock 은 골짜기 안이 보이게 더 위에서 본다
const VIEWS = { base: [0.72, 0.5, 0.64, 0.02, 0.13, 1.1], rosenbrock: [3.6, 0.8, 0.6, 0.02, 0.07, 1.1] }
export const plotterView = (fn) => VIEWS[fn] || VIEWS.base

// 높이 차이가 큰 함수는 낮은 쪽을 늘려 골짜기를 보인다
const GAMMA = { rosenbrock: 0.3 }

// 값 목록의 u 자리(소수)를 이웃한 네 값으로 3차 보간한다. 목록 밖은 바깥쪽으로 이어서 추정한다
function cubic(list, u) {
  const n = list.length - 1, i = Math.max(0, Math.min(n - 1, Math.floor(u))), t = u - i
  const b = list[i], c = list[i + 1]
  const a = i > 0 ? list[i - 1] : n > 1 ? 3 * b - 3 * c + list[i + 2] : 2 * b - c
  const d = i + 2 <= n ? list[i + 2] : n > 1 ? 3 * c - 3 * b + a : 2 * c - b
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

/*
 * 응답 하나의 곡면. z[i][j] 는 x 가 i 번째, y 가 j 번째 격자점의 함숫값이다.
 * at(x, y, up) 은 곡면 위의 점, level(z) 는 함숫값의 무대 높이를 돌려준다.
 */
export function createSurface({ z, zMin, zMax }, fn, range) {
  const n = z.length - 1, gamma = GAMMA[fn] || 1
  const level = (v) => { const t = clamp((v - zMin) / (zMax - zMin || 1)); return ((gamma === 1 ? t : t ** gamma) - 0.5) * TALL }
  const grid = (v) => clamp((v / range + 1) / 2) * n
  const turned = z[0].map((_, j) => z.map((row) => row[j])) // y 를 고정하고 x 를 따라가는 목록
  const value = (x, y) => { const w = grid(y); return cubic(z.map((row) => cubic(row, w)), grid(x)) }
  return {
    n, range, level,
    at: (x, y, up = 0) => [x / range * HALF, level(value(x, y)) + up, y / range * HALF],
    /* 격자선 하나 위의 점. axis 0 은 x 가 고정, 1 은 y 가 고정. t 는 -1~1 */
    along: (axis, k, t) => {
      const u = (t + 1) / 2 * n, c = (k / n * 2 - 1) * HALF
      return axis ? [t * HALF, level(cubic(turned[k], u)), c] : [c, level(cubic(z[k], u)), t * HALF]
    },
    /* 응답에 들어 있는 점. 높이를 보간하지 않는다 */
    exact: (p, up = 0) => [p.x / range * HALF, level(p.z) + up, p.y / range * HALF],
  }
}

/* 경로를 길이로 나눈 자리. 큰 걸음도 끊기지 않은 선으로 보인다. f(0~1) -> 걸음 번호(소수) */
export function pathIndex(path) {
  const m = path.length - 1, cum = [0]
  for (let i = 1; i <= m; i++) cum[i] = cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) + 1e-6
  return (f) => {
    if (m < 1) return 0
    const d = f * cum[m]
    let a = 0, b = m
    while (b - a > 1) { const c = (a + b) >> 1; if (cum[c] <= d) a = c; else b = c }
    return Math.min(m - 1e-6, a + (d - cum[a]) / (cum[a + 1] - cum[a]))
  }
}

/* 걸음 번호(소수) 자리의 경로 위 점. 걸음 사이는 곡면을 따라가고 걸음의 끝에서는 응답의 높이와 맞는다 */
export function pathPoint(surface, path, u, up = 0) {
  const i = Math.max(0, Math.min(path.length - 1, Math.floor(u))), t = u - i, a = path[i], b = path[i + 1]
  if (!b || !t) return surface.exact(a, up)
  const p = surface.at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
  const ea = surface.exact(a)[1] - surface.at(a.x, a.y)[1], eb = surface.exact(b)[1] - surface.at(b.x, b.y)[1]
  return [p[0], p[1] + ea + (eb - ea) * t + up, p[2]]
}

/* 점 N개의 좌표. 경로가 없을 때도 점의 배분은 같아서 경로만 바뀔 때 곡면의 점이 움직이지 않는다 */
export function plotterPoints(N, surface, path, { wire = true, axes = true, heat = true } = {}) {
  const { n } = surface, parts = []
  const shade = (y) => (heat ? 0.2 + 0.5 * (y / TALL + 0.5) : 0.36)
  if (wire) {
    for (let k = 0; k <= n; k++) for (const axis of [0, 1]) {
      parts.push({ w: 60 / n, f: (j, m) => { const q = surface.along(axis, k, m > 1 ? j / (m - 1) * 2 - 1 : 0); q.push(shade(q[1]), -1); return q } })
    }
  } else {
    parts.push({ w: 120, f: (j, m) => {
      const q = surface.at(((j + 0.5) / m * 2 - 1) * surface.range, ((j * 0.61803398875) % 1 * 2 - 1) * surface.range)
      return [...q, shade(q[1]), -1]
    } })
  }
  const axis = axes ? 0.16 : -0.05
  parts.push(segment(1.5, [-1.7, 0, 0], [1.7, 0, 0], axis), segment(1.5, [0, 0, -1.7], [0, 0, 1.7], axis), segment(1, [0, -0.75, 0], [0, 0.75, 0], axis))

  const steps = path ? path.length - 1 : 0, index = path ? pathIndex(path) : null
  // 경로는 네 줄을 가는 원통으로 감아 굵게 보인다. 순서 값 1.02~1.22 가 실행의 진행이다
  parts.push({ w: 7, f: (j, c) => {
    if (!path) return [0, 0, 0, -0.05, -1]
    if (steps < 1) return [...surface.exact(path[0]), 0.8, 1.02]
    const u = index(Math.floor(j / 4) / Math.floor(c / 4)), a = j % 4 / 4 * TAU, p = pathPoint(surface, path, u, 0.014)
    return [p[0] + Math.cos(a) * 0.006, p[1] + Math.sin(a) * 0.006, p[2], 0.86, 1.02 + 0.2 * u / steps]
  } })
  return fill(N, parts)
}

/* 실행이 step 번째까지 갔을 때의 켜짐 값. 다 갔으면 전부 켠다 */
export const plotterProgress = (step, steps, going) => (step >= steps && !going ? 1.7 : 1.02 + 0.2 * step / Math.max(1, steps))

/* 화면의 (x, y)px 에서 가장 가까운 곡면 위의 자리. 26px 안에 없으면 null. pr 은 무대 좌표를 화면 px 로 바꾸는 함수 */
export function pickOnSurface(surface, x, y, pr) {
  let best = null, dist = 26
  for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60; j++) {
    const X = (i / 30 - 1) * surface.range, Y = (j / 30 - 1) * surface.range, q = pr(surface.at(X, Y)), d = Math.hypot(q[0] - x, q[1] - y)
    if (d < dist) { dist = d; best = { x: X, y: Y } }
  }
  return best
}

/* 경로의 끝이 어떤 상태인가: converged, diverging, edge(정의역 경계에 닿음), maxiter */
export function describeDescent({ path, converged }, range) {
  const n = path.length - 1, first = path[0], last = path[n]
  if (converged) return { kind: 'converged', steps: n }
  if (last.z > first.z + 1e-9) return { kind: 'diverging', steps: n }
  const onEdge = (p) => Math.abs(p.x) >= range || Math.abs(p.y) >= range
  const k = path.findIndex((p, i) => i > 0 && onEdge(p))
  if (k < 0) return { kind: 'maxiter', steps: n }
  const p = path[k], axis = Math.abs(p.y) >= range ? 'y' : 'x'
  return { kind: 'edge', steps: n, at: k, axis, value: p[axis], stays: path.slice(k).every(onEdge) }
}

/* 무대 위에 겹치는 표시: 축 이름, 임계점, 시작점, 지금 자리 */
export function plotterInk(c, pr, { surface, critical, path }, { step, axes, critical: showCritical }) {
  const start = pr(surface.exact(path[0], 0.014)), head = pr(pathPoint(surface, path, step, 0.014))
  if (axes) for (const [p, t] of [[[1.8, 0, 0], 'x'], [[0, 0, 1.8], 'y'], [[0, 0.84, 0], 'z']]) tag(c, t, ...pr(p), 'center', 'italic 18px Newsreader, serif')
  if (showCritical && Math.abs(critical.x) <= surface.range && Math.abs(critical.y) <= surface.range) {
    const [x, y] = pr(surface.exact(critical))
    c.strokeStyle = INK.fg
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(x - 6, y); c.lineTo(x + 6, y)
    c.moveTo(x, y - 6); c.lineTo(x, y + 6)
    c.stroke()
    tag(c, '임계점', x - 14, y + 14, 'right')
  }
  dot(c, start, 6, INK.panel, INK.fg)
  // 축 이름과 겹치면 왼쪽에 쓴다
  const y = pr([0, 0, 1.8]), left = axes && Math.hypot(y[0] - start[0] - 24, y[1] - start[1] + 12) < 40
  tag(c, '시작', start[0] + (left ? -14 : 14), start[1] - 12, left ? 'right' : 'left')
  dot(c, head, 6, colorsOf('plotter').acc, INK.panel)
}
