// 홈의 그림 24개가 화면 어디에 어떤 각도로 놓이는가
import { MODE } from './shaders.js'

// 좌우 각도, 위아래 각도, 크기, 화면 중심에서 옮긴 거리(화면 폭과 높이의 절반 기준), 밝기
const VIEWS = {
  hero: [0.62, 0.5, 1.02, 0.30, 0.04, 1.5],
  plotter: [0.95, 0.58, 0.8, 0.26, 0.06, 1.15],
  fourier: [0.42, 0.36, 0.78, 0.2, 0.08, 1.15],
  fouriertransform: [0.5, 0.16, 0.86, 0.16, 0.1, 1.9],
  fractal: [0.2, -0.5, 0.8, 0.16, 0.08, 1.25],
  montecarlo: [0.32, 0.1, 0.8, 0.22, 0.08, 1.7],
  bezier: [0.3, 0.16, 0.84, 0.18, 0.1, 1.5],
  flowfield: [0.1, -0.16, 0.98, 0.1, 0, 2.6],
  life: [0.14, 0.86, 0.9, 0.14, 0.2, 2.2],
  lissajous: [0.36, 0.2, 0.62, 0.22, 0.12, 1.7],
  pendulum: [0.72, 0.14, 0.78, 0.22, 0.06, 1.15],
  voronoi: [0.2, -0.55, 0.86, 0.14, 0.04, 1.3],
  octree: [0.62, 0.36, 0.6, 0.22, 0.08, 1.3],
  crypto: [0.24, 0.12, 0.8, 0.18, 0.08, 1.5],
  sorting: [0.22, 0.1, 0.78, 0.14, 0.1, 1.7],
  bfs: [0.16, 0.92, 0.84, 0.14, 0.2, 1.5],
  pathfinding: [-0.08, 0.92, 0.84, 0.14, 0.2, 1.5],
  bellman: [0.2, 0.14, 0.62, 0.18, 0.08, 1.5],
  dp: [-0.42, 0.52, 0.8, 0.14, -0.06, 1.5],
  segtree: [0.18, 0.1, 0.5, 0.18, 0.08, 1.5],
  dfs: [-0.16, 0.92, 0.84, 0.14, 0.2, 1.5],
  backtracking: [0.12, 0.92, 0.66, 0.14, 0.2, 1.5],
  greedy: [-0.2, 0.84, 0.74, 0.14, 0.18, 1.35],
  mst: [-0.2, 0.14, 0.66, 0.18, 0.08, 1.5],
}

export const HOME_KEYS = Object.keys(VIEWS)
export const HOME_MODES = { life: MODE.generation, bfs: MODE.order, pathfinding: MODE.order, greedy: MODE.order, dfs: MODE.backtrack, backtracking: MODE.backtrack, dp: MODE.rise }

// 칸을 채운 그림은 작아질수록 점이 겹쳐 밝아지므로 어둡게 한다
const CELLS = new Set(['life', 'bfs', 'pathfinding', 'dp', 'dfs', 'backtracking', 'greedy'])
const mix = (a, b, t) => a + (b - a) * t

/* side 는 0 이면 화면 전체를 쓰는 배치, 1 이면 목록 옆의 배치. asp 는 무대의 가로세로 비 */
export function homeView(key, asp, side) {
  const v = VIEWS[key]
  const gain = v[5] * (CELLS.has(key) ? (asp < 1 ? mix(0.62, 0.5, side) : mix(1, 0.6, side)) : 1)
  if (asp < 1) return [v[0], v[1], v[2] * mix(0.5, 0.4, side), 0, mix(0.36, 0.54, side), gain * 0.9]
  return [v[0], v[1], v[2] * Math.min(1.15, asp / 1.6) * mix(1, 0.74, side), mix(v[3], 0.42, side), mix(v[4], v[4] + 0.16, side), gain]
}
