// 흐르는 입자와 자취. 받은 걸음을 쌓아 두고 조금 늦게 따라가며 그려, 다음 묶음을 기다리는 동안에도 끊기지 않는다.
import { clamp } from '../points.js'
import { hash01, isNarrow, stageAspect } from './plane.js'

const KEEP = 64 // 입자마다 기억하는 걸음 수
const TAIL = 34 // 자취의 길이(걸음)
const JUMP = 9 // 한 걸음에 이보다 멀리 가면 새로 태어난 것으로 보고 잇지 않는다
const DISC = 14 // 자취를 끄면 입자 하나를 그리는 점의 개수
const NEAR = 0.25 // 흐려지지 않는 깊이
const NEAR_SCALE = 3.4 / (3.4 - NEAR)

// 좁은 화면은 점이 절반이라 그만큼 밝게 한다
export const flowView = () => [0, 0.02, 1, 0, 0, isNarrow(stageAspect()) ? 2.4 : 1.4]

/* 세로를 100 으로 본 들판의 크기. 무대를 가득 채운다 */
export const flowField = () => [100 * stageAspect(), 100]
export const flowAt = (u, v) => [(2 * u - 1) * stageAspect() / NEAR_SCALE, (1 - 2 * v) / NEAR_SCALE, NEAR]

export function createFlowPlot(N) {
  const data = new Float32Array(N * 5)
  let hist = new Float32Array(0), n = 0, last = -1, shown = 0

  return {
    /* 입자 수가 바뀌거나 다시 뿌렸을 때 */
    reset(particles) { n = particles.length; hist = new Float32Array(n * KEEP * 2); last = -1; shown = 0; this.push(particles) },

    push(particles) {
      last++
      const o = last % KEEP * n * 2
      for (let i = 0; i < n; i++) { hist[o + i * 2] = particles[i][0]; hist[o + i * 2 + 1] = particles[i][1] }
    },

    /* 보이는 걸음을 dt 초만큼 앞으로 옮긴다. 받은 걸음보다 0.08초쯤 뒤를 따른다. 움직였으면 true */
    advance(dt, speed) {
      const lag = last - shown, hold = Math.min(6, speed * 0.08)
      if (lag <= 0) return false
      shown = Math.min(last, Math.max(last - KEEP + TAIL + 2, shown + dt * speed * (1 + (lag - hold) * 0.12)))
      return true
    },
    finish() { shown = last },

    paint(trails) {
      const asp = stageAspect(), k = 2 / 100 / NEAR_SCALE, dots = Math.floor(N / n), from = Math.max(0, shown - TAIL), span = shown - from
      const thick = Math.min(1, 90 / dots) // 점이 많이 몰리면 하나하나를 어둡게 한다
      let p = 0
      for (let i = 0; i < n; i++) {
        const tone = 0.75 + 0.25 * hash01(i)
        for (let j = 0; j < dots; j++, p += 5) {
          const f = trails ? (j + 0.5) / dots : 1, t = from + span * f, a = Math.floor(t), g = t - a
          const A = (a % KEEP * n + i) * 2, B = ((a < last ? a + 1 : a) % KEEP * n + i) * 2
          const x0 = hist[A], y0 = hist[A + 1], x1 = hist[B], y1 = hist[B + 1]
          let x = x0 + (x1 - x0) * g, y = y0 + (y1 - y0) * g, v
          if (Math.abs(x1 - x0) + Math.abs(y1 - y0) > JUMP) v = -0.06
          else if (trails) v = (0.16 + 0.58 * f ** 1.7) * tone * thick + (f > 0.95 ? 0.35 : 0)
          else if (j < DISC) { const q = j * 2.39996, r = 0.55 * Math.sqrt((j + 0.5) / DISC); x += r * Math.cos(q); y += r * Math.sin(q); v = 0.62 } else v = -0.06
          // 위와 아래의 글자가 놓이는 곳에서는 어둡게 한다
          const edge = Math.min(y, 100 - y)
          if (v > 0 && edge < 20) v *= clamp((edge - 7) / 13, 0, 1)
          data[p] = x * k - asp / NEAR_SCALE
          data[p + 1] = 1 / NEAR_SCALE - y * k
          data[p + 2] = NEAR
          data[p + 3] = v
          data[p + 4] = -1
        }
      }
      for (; p < N * 5; p += 5) { data[p] = data[p + 1] = 0; data[p + 2] = NEAR; data[p + 3] = -0.06; data[p + 4] = -1 }
      return data
    },
  }
}
