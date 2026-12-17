// 격자 미로와 BFS 응답(꺼낸 순서, 거리, 최단 경로)을 점 좌표로 바꾼다.
import { colorsOf } from '../../lib/palette.js'
import { INK, fill, tag, tile } from '../points.js'

const SPAN = 2.9 // 무대에서 격자의 가로 길이
const GAP = 0.07 // 칸 사이의 빈틈

export const BFS_VIEW = [0, 0.98, 0.92, 0, 0.1, 1.7]

export function createBfsPlot(N) {
  let cols = 1, rows = 1, walls = [], start = 0, goal = 0, order = [], dist = [], path = []
  const cell = () => SPAN / cols
  const X = (c) => (c - cols / 2) * cell(), Z = (r) => (r - rows / 2) * cell()
  const mid = (u, y = 0) => [X(u % cols + 0.5), y, Z(Math.floor(u / cols) + 0.5)]

  return {
    setMaze(m) { ({ cols, rows, walls, start, goal } = m); order = []; dist = []; path = [] },
    setTrace(r) { order = r.order; dist = r.dist; path = r.path },
    mid,

    build() {
      const parts = [], k = cell(), high = k * 0.55, index = [], far = Math.max(1, ...order.map((u) => dist[u]))
      order.forEach((u, i) => { index[u] = i })
      const face = (u, y, w, v, s) => {
        const c = u % cols, r = Math.floor(u / cols)
        parts.push({ w, f: (j, n) => { const [a, b] = tile(j, n); return [X(c + GAP + a * (1 - 2 * GAP)), y, Z(r + GAP + b * (1 - 2 * GAP)), v, s] } })
      }
      for (let u = 0; u < cols * rows; u++) {
        if (walls[u]) {
          face(u, high, 1.5, 0.38, -1)
          const c = u % cols, r = Math.floor(u / cols)
          // 아래 칸이 벽이 아니면 앞면을 세운다
          if (r === rows - 1 || !walls[u + cols]) parts.push({ w: 0.9, f: (j, n) => { const [a, b] = tile(j, n); return [X(c + GAP + a * (1 - 2 * GAP)), high * b, Z(r + 1 - GAP), 0.16, -1] } })
        } else if (u === start) face(u, 0, 1.4, 0.8, -1)
        else if (u === goal) face(u, 0, 0.9, 0.3, -1)
        else if (index[u] !== undefined) face(u, 0, 1, 0.4 + 0.16 * dist[u] / far, index[u] / order.length)
        else face(u, 0, 0.16, 0, -1)
      }
      for (let i = 1; i < path.length; i++) {
        const a = mid(path[i - 1], k * 0.12), b = mid(path[i], k * 0.12), dx = b[2] - a[2], dz = a[0] - b[0], l = Math.hypot(dx, dz)
        for (const o of [-1, 0, 1]) parts.push({ w: 0.42, f: (j, n) => {
          const t = (j + 0.5) / n, d = o * k * 0.05 / l
          return [a[0] + (b[0] - a[0]) * t + dx * d, a[1], a[2] + (b[2] - a[2]) * t + dz * d, 0.95, 1.02 + 0.2 * (i - 1 + t) / path.length]
        } })
      }
      return fill(N, parts)
    },

    /* head 는 꺼낸 칸 수, tail 은 경로가 그려진 만큼(0~1) */
    progress(head, tail) {
      const n = order.length
      return !n || !head ? -0.02 : head < n ? head / n : 1 + tail * 0.5
    },

    ink(c, pr, { head = 0, done = false, numbers = false } = {}) {
      const k = cell(), col = goal % cols, row = Math.floor(goal / cols)
      c.beginPath()
      for (const [a, b] of [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]]) c.lineTo(...pr([X(col + a), 0, Z(row + b)]))
      c.closePath()
      c.strokeStyle = colorsOf('bfs').acc
      c.lineWidth = 2.5
      c.stroke()
      if (numbers && pr(mid(1))[0] - pr(mid(0))[0] > 22) {
        c.font = '600 13px Pretendard, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillStyle = INK.panel
        const onPath = done ? new Set(path) : null
        for (let i = 1; i < Math.floor(head); i++) {
          const u = order[i]
          if (u !== goal && !onPath?.has(u)) c.fillText(dist[u], ...pr(mid(u)))
        }
      }
      const s = pr(mid(start, k * 0.9)), g = pr(mid(goal, k * 0.9))
      tag(c, '시작', s[0], s[1] - 10, 'center')
      tag(c, '도착', g[0], g[1] - 10, 'center')
    },
  }
}
