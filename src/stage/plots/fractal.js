// 프랙탈 화면으로 이어 주는 점 그림. 2D 캔버스와 같은 범위를 같은 자리에 찍어, 그 위로 캔버스가 겹쳐 나타난다.
import { escapeIter } from '../../lib/fractalEscape.js'
import { stageAspect } from './plane.js'

const NEAR = 0.25 // 흐려지지 않는 깊이
const NEAR_SCALE = 3.4 / (3.4 - NEAR)
const DEPTH = 200 // 점의 밝기에 쓰는 반복 횟수의 상한

export const FRACTAL_VIEW = [0, 0.001, 1, 0, 0, 3.4]

/* 점 N개를 화면 전체에 고르게 놓고, 빨리 발산하는 곳일수록 어둡게 한다. 집합의 안쪽은 비운다 */
export function fractalPoints(N, { type, jRe, jIm, maxIter }, { cx, cy, span }) {
  const asp = stageAspect(), rows = Math.round(Math.sqrt(N / asp)), cols = Math.floor(N / rows), out = new Float32Array(N * 5), most = Math.min(maxIter, DEPTH)
  for (let i = 0, o = 0; i < N; i++, o += 5) {
    const c = Math.floor(i / rows), u = (c + 0.5) / cols * 2 - 1, v = (i % rows + 0.5) / rows * 2 - 1, seen = c < cols
    const n = seen ? escapeIter(type, cx + u * asp * span / 2, cy + v * span / 2, most, jRe, jIm) : most
    out[o] = u * asp / NEAR_SCALE
    out[o + 1] = -v / NEAR_SCALE
    out[o + 2] = NEAR
    out[o + 3] = n >= most ? -0.06 : Math.min(0.9, Math.sqrt(n / most) * 1.5)
    out[o + 4] = -1
  }
  return out
}
