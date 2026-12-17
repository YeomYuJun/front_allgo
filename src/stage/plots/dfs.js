// 미로와 DFS 응답(들어가고 되돌아 나온 순서, 찾은 길)을 점 좌표로 바꾼다.
import { colorsOf } from '../../lib/palette.js'
import { INK, fill, tag } from '../points.js'
import { mazeGrid } from './maze.js'

export const DFS_VIEW = [0, 0.98, 0.92, 0, 0.1, 1.7]
const STAY = 1.9 // 되돌아 나오지 않은 칸. 켜짐 값이 여기까지 가지 않는다

// MODE.backtrack 의 밝기 값. 정수부는 되돌아 나온 때 x 200, 소수부는 켜졌을 때의 밝기
const shade = (off, v) => Math.floor(off * 200) + v

export function createDfsPlot(N) {
  let grid = null, maze = null, events = [], path = []

  return {
    setMaze(m) { maze = m; grid = mazeGrid(m.cols, m.rows) },
    setTrace(t) { events = t.events; path = t.path },

    build() {
      const { cols, rows, walls, start, goal } = maze, { k, high, face, front, mid } = grid
      const parts = [], total = Math.max(1, events.length), on = [], off = [], from = [], stack = []
      events.forEach((e, i) => {
        if (e.type === 'push') { on[e.cell] = i / total; from[e.cell] = stack.at(-1); stack.push(e.cell) } else off[stack.pop()] = i / total
      })
      for (let u = 0; u < cols * rows; u++) {
        if (walls[u]) {
          parts.push(face(u, high, 1.5, 0.38, -1))
          if (u + cols >= cols * rows || !walls[u + cols]) parts.push(front(u, 0.9, 0.16))
        } else if (u === start) parts.push(face(u, 0, 1.4, 0.8, -1))
        else if (u === goal) parts.push(face(u, 0, 0.9, 0.3, -1))
        else if (on[u] === undefined) parts.push(face(u, 0, 0.4, 0.1, -1))
        else parts.push(face(u, 0, 0.8, shade(off[u] ?? STAY, 0.36), on[u]))
      }
      // 들어온 칸에서 잇는 줄. 되돌아 나오면 칸과 함께 어두워진다
      const line = (a, b, v, s, w, wide) => {
        const p = mid(a, k * 0.12), q = mid(b, k * 0.12), dx = (q[0] - p[0]) / k, dz = (q[2] - p[2]) / k
        for (const o of [-1, 0, 1]) parts.push({ w, f: (j, n) => {
          const t = (j + 0.5) / n, d = o * k * wide
          return [p[0] + (q[0] - p[0]) * t + dz * d, p[1], p[2] + (q[2] - p[2]) * t - dx * d, v, s(t)]
        } })
      }
      from.forEach((a, u) => { if (a !== undefined) line(a, u, shade(off[u] ?? STAY, 0.8), () => on[u], 0.2, 0.05) })
      for (let i = 1; i < path.length; i++) line(path[i - 1], path[i], shade(STAY, 0.95), (t) => 1.02 + 0.2 * (i - 1 + t) / path.length, 0.42, 0.05)
      return fill(N, parts)
    },

    /* head 는 지나간 단계 수, tail 은 찾은 길이 그려진 만큼(0~1) */
    progress(head, tail) {
      const n = events.length
      return !n || !head ? -0.02 : head < n ? Math.max(0.001, head - 0.999) / n : 1 + tail * 0.5
    },

    ink(c, pr, { cell = -1 } = {}) {
      const { k, mid, outline } = grid, { start, goal } = maze
      outline(c, pr, goal, 0, colorsOf('dfs').acc, 2.5)
      if (cell >= 0 && cell !== goal) outline(c, pr, cell, 0, INK.fg, 2.5)
      for (const [u, name] of [[start, '시작'], [goal, '도착']]) { const p = pr(mid(u, k * 0.9)); tag(c, name, p[0], p[1] - 10, 'center') }
    },
  }
}
