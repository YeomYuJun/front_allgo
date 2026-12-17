// BFS 응답을 정면 격자의 색으로 바꾼다. 확인한 칸은 거리가 멀수록 밝고, 지금 확인하는 거리의 칸은 강조색에 가깝고, 지금 칸은 글자색이다.
import { colorsOf } from '../../lib/palette.js'
import { fg } from '../../lib/theme.js'
import { seenTone } from './cells.js'
import { paintMaze } from './maze.js'

const FRONT = 4.35 // 지금 확인하는 거리의 칸에 쓰는 seenTone 의 값

/* seen 은 확인한 칸 수, grown 은 길이 그려진 만큼, phase 는 bfsLab 의 단계, bare 는 숫자를 쓰지 않을 칸 */
export function paintBfs(c, at, maze, { order, dist, path }, { seen, grown, phase, numbers, bare = [] }) {
  const { acc } = colorsOf('bfs'), far = order.reduce((m, u) => Math.max(m, dist[u]), 1)
  const now = phase === 'search' && seen ? order[seen - 1] : -1, layer = now < 0 ? -1 : dist[now]
  const tones = Array.from({ length: far + 1 }, (_, d) => seenTone(acc, d === layer ? FRONT : d / far))
  const marks = new Map(), hidden = new Set(phase === 'search' ? bare : [...path, ...bare])
  for (let i = 0; i < seen; i++) {
    const u = order[i]
    marks.set(u, { color: u === now ? fg() : tones[dist[u]], dark: dist[u] === layer, text: numbers && !hidden.has(u) ? String(dist[u]) : '' })
  }
  paintMaze(c, at, { maze, acc, marks, path, grown, reached: phase === 'done' && path.length > 1 })
}
