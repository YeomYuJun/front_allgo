// BFS 응답을 정면 격자의 색으로 바꾼다. 확인한 칸은 거리가 멀수록 밝고, 지금 확인하는 거리의 칸은 강조색에 가깝고, 지금 칸은 글자색이다.
import { colorsOf } from '../../lib/palette.js'
import { fg } from '../../lib/theme.js'
import { mix } from './cells.js'
import { paintMaze } from './maze.js'

const SEEN = '#1a575c' // 점 그림의 어두운 쪽 색과 같다
const NEAR = 0.04, FAR = 0.22, FRONT = 0.82 // SEEN 에서 강조색 쪽으로 간 정도. FAR 까지는 흰 숫자가 4.5:1 로 읽힌다

/* seen 은 확인한 칸 수, grown 은 길이 그려진 만큼, phase 는 bfsLab 의 단계 */
export function paintBfs(c, at, maze, { order, dist, path }, { seen, grown, phase, numbers }) {
  const { acc } = colorsOf('bfs'), far = order.reduce((m, u) => Math.max(m, dist[u]), 1)
  const now = phase === 'search' && seen ? order[seen - 1] : -1, layer = now < 0 ? -1 : dist[now]
  const tones = Array.from({ length: far + 1 }, (_, d) => mix(SEEN, acc, d === layer ? FRONT : NEAR + (FAR - NEAR) * d / far))
  const marks = new Map(), hidden = new Set(phase === 'search' ? [] : path)
  for (let i = 0; i < seen; i++) {
    const u = order[i]
    marks.set(u, { color: u === now ? fg() : tones[dist[u]], dark: dist[u] === layer, text: numbers && !hidden.has(u) ? String(dist[u]) : '' })
  }
  paintMaze(c, at, { maze, acc, marks, path, grown, reached: phase === 'done' && path.length > 1 })
}
