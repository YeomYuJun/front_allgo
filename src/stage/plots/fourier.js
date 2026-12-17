// 푸리에 급수의 부분합을 뒤에서 앞으로 늘어놓고, 앞에 회전 원과 파형을 잇는 선을 둔다.
// 계수는 백엔드 응답 [{ n, a }] 를 그대로 쓴다. f(t) = Σ a sin(nt)
import { idealWave } from '../../lib/fourier.js'
import { INK, TAU, dot, fill } from '../points.js'

const X0 = -0.95, W = 3, A = 0.5, ZF = 0.55, CX = -1.75
const Q = 2048 // 한 주기를 나눈 표의 크기

export const FOURIER_VIEW = [0.2, 0.3, 0.78, -0.02, 0.1, 1.0]
export const FOURIER_WIDE = 2.15

export function createFourierPlot(N) {
  const D = Math.floor(N * 0.07) // 매 프레임 다시 계산하는 앞부분의 점 개수
  let harmonics = [], wave = 'square', table = []

  // 항을 하나씩 더한 값을 표로 둔다. 선마다 사인을 다시 계산하지 않는다
  function tabulate() {
    table = [new Float32Array(Q + 1)]
    harmonics.forEach(({ n, a }, i) => {
      const p = table[i], q = new Float32Array(Q + 1)
      for (let j = 0; j <= Q; j++) q[j] = p[j] + a * Math.sin(n * j / Q * TAU)
      table.push(q)
    })
  }
  function look(u, count = harmonics.length) {
    const x = ((u / TAU) % 1 + 1) % 1 * Q, i = Math.floor(x), row = table[count]
    return row[i] + (row[Math.min(Q, i + 1)] - row[i]) * (x - i)
  }
  // 앞쪽 파형에서 길이의 비율(0~1)을 가로 자리로 바꾸는 함수. 가파른 곳에도 점이 같은 간격으로 놓인다
  function byLength() {
    const cum = new Float32Array(Q + 1)
    for (let i = 1; i <= Q; i++) cum[i] = cum[i - 1] + Math.hypot(W / Q, (look(i / Q * 2 * TAU) - look((i - 1) / Q * 2 * TAU)) * A)
    return (v) => {
      const d = v * cum[Q]
      let a = 0, b = Q
      while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= d) a = m; else b = m }
      return (a + (d - cum[a]) / (cum[b] - cum[a])) / Q
    }
  }
  const sum = (u) =>harmonics.reduce((s, { n, a }) => s + a * Math.sin(n * u), 0)

  return {
    sum,
    set(list, type) { harmonics = list; wave = type; tabulate() },
    get harmonics() { return harmonics },

    /* 회전 원, 원의 중심을 잇는 선, 파형까지의 선. t 는 파형의 시각, clock 은 빛이 흐르는 데 쓴다 */
    live(t, clock, circles = true) {
      const out = new Float32Array(D * 5), s = clock * 0.055 + 0.3, C = []
      let x = CX, y = 0
      for (const { n, a } of harmonics) { C.push([x, y, Math.abs(a) * A]); x += a * A * Math.cos(n * t); y += a * A * Math.sin(n * t) }
      C.push([x, y, 0])
      const m = Math.min(harmonics.length, 16), wx = X0 + t / (2 * TAU) * W, nC = Math.floor(D * 0.62), nA = Math.floor(D * 0.2)
      // 원의 둘레만큼 점을 나눠 큰 원도 끊기지 않게 한다
      const ends = []
      for (let i = 0, sum = 0; i < m; i++) ends.push(sum += C[i][2] + 0.01)
      let on = 0
      for (let i = 0; i < D; i++) {
        let p
        if (!circles) p = [wx, y, ZF, 0]
        else if (i < nC) {
          const u = (i + 0.5) / nC * ends[m - 1]
          while (on < m - 1 && u > ends[on]) on++
          const c = C[on], a = (u - ends[on]) / (c[2] + 0.01) * TAU
          p = [c[0] + c[2] * Math.cos(a), c[1] + c[2] * Math.sin(a), ZF, 0.5]
        } else if (i < nC + nA) {
          const u = (i - nC) / nA * harmonics.length, k = Math.min(harmonics.length - 1, Math.floor(u)), f = u - k
          p = [C[k][0] + (C[k + 1][0] - C[k][0]) * f, C[k][1] + (C[k + 1][1] - C[k][1]) * f, ZF, 0.62]
        } else { const f = (i - nC - nA) / (D - nC - nA); p = [x + (wx - x) * f, y, ZF, 0.5] }
        out.set([...p, s], i * 5)
      }
      return out
    },

    /* even 이면 앞쪽 파형의 점을 길이로 고르게 나눈다 */
    build({ target = true, circles = true, t = 0, even = false } = {}) {
      const n = harmonics.length, at = (u, y, z) => [X0 + u * W, y * A, z], L = Math.max(1, n - 1)
      const parts = [{ w: 7, f: () => [CX, 0, ZF, 0, 0] }]
      for (let k = 1; k < n; k++) parts.push({ w: 75 / L, f: (j, m) => {
        const u = (j + 0.5) / m, y = look(u * 2 * TAU, k)
        return [...at(u, y, ZF - (n - k) * Math.min(0.16, 2.2 / n)), 0.17 + 0.34 * (k / n) + 0.16 * Math.abs(y), u * 0.6 + k * 0.012]
      } })
      const place = even ? byLength() : (u) => u
      parts.push({ w: n > 1 ? 11 : 80, f: (j, m) => {
        const u = place(Math.floor(j / 4) / (m / 4)), a = j % 4 / 4 * TAU, q = at(u, look(u * 2 * TAU), ZF)
        return [q[0] + Math.cos(a) * 0.004, q[1] + Math.sin(a) * 0.006, q[2], 0.78, u * 0.6]
      } })
      if (target) parts.push({ w: 7, f: (j, m) => {
        const u = (j + 0.5) / m
        return [...at(u, idealWave(wave, u * 2 * TAU), ZF + 0.12), Math.floor(u * 90) % 2 ? 0 : 0.12, u * 0.6]
      } })
      const out = fill(N, parts)
      out.set(this.live(t, 0, circles))
      return out
    },

    /* 한 주기에서 가장 큰 값 */
    peak() { let top = -Infinity; for (let i = 0; i < 512; i++) top = Math.max(top, look(TAU * (i + 0.5) / 512)); return top },

    ink(c, pr, t) { dot(c, pr([X0 + t / (2 * TAU) * W, sum(t) * A, ZF]), 6, INK.fg, INK.panel) },
  }
}
