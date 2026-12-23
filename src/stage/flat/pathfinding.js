// Dijkstra and A* 의 응답을 정면 격자의 색으로 바꾼다. 확인한 칸은 비용이 클수록 밝고, 지금 칸과 f 가 같은 칸은 강조색에 가깝다.
// 지형은 칸의 바탕색을 바꾸지 않고 아랫변의 띠로 표시한다.
import { colorsOf } from '../../lib/palette.js'
import { costsOf, manhattan, minCost, onlyOther } from '../../lib/pathLab.js'
import { bg, fg, fgMute, stColor } from '../../lib/theme.js'
import { seenTone } from './cells.js'
import { paintMaze } from './maze.js'

const FRONT = 4.35 // 지금 확인하는 층의 칸에 쓰는 seenTone 의 값
const NUMBER_MIN = 22 // 칸이 이보다 작으면 숫자를 쓰지 않는다
const FRAME_MIN = 18 // 칸이 이보다 작으면 차이 표시를 테두리 대신 가운데의 작은 정사각형으로 그린다
const LAND = [0, 1, 3, 5]

/**
 * @param {object} terrain  칸마다 0 평지, 1 진흙, 2 물
 * @param {object} trace  고른 알고리즘의 기록 { order, cost, path }
 * @param {object} other  다른 알고리즘의 기록
 * @param {object} marks  seen 확인한 칸 수, grown 길이 그려진 만큼, phase, numbers 비용 숫자, compare 차이 표시, astar
 */
export function paintPathfinding(c, at, maze, terrain, trace, other, { seen, grown, phase, numbers, compare, astar }) {
  const { acc } = colorsOf('pathfinding'), { order, cost, path } = trace, { cols, walls, start, goal } = maze
  const least = astar ? minCost(costsOf(walls, terrain)) : 0
  const f = (u) => cost[u] + (astar ? manhattan(u, goal, cols) * least : 0)
  // 두 기록에 같은 분모를 써야 알고리즘을 바꿔도 같은 비용의 칸이 같은 색이다
  const most = Math.max(1, ...cost, ...other.cost)
  const now = phase === 'search' && seen ? order[seen - 1] : -1, front = now < 0 ? -1 : f(now)
  const hidden = new Set(phase === 'search' ? [] : path)
  const marks = new Map()
  for (let i = 0; i < seen; i++) {
    const u = order[i], lit = now >= 0 && f(u) === front
    marks.set(u, { color: u === now ? fg() : seenTone(acc, lit ? FRONT : cost[u] / most), dark: lit, text: numbers && !hidden.has(u) ? String(cost[u]) : '' })
  }
  paintMaze(c, at, { maze, acc, marks, path, grown, reached: phase === 'done' && path.length > 1 })

  const side = at.k - at.gap
  if (numbers && at.k >= NUMBER_MIN) {
    const size = Math.max(13, Math.min(18, Math.round(at.k * 0.34)))
    for (let u = 0; u < walls.length; u++) {
      if (terrain[u] && !walls[u] && !marks.has(u) && u !== start && u !== goal) at.text(c, u, String(LAND[terrain[u] + 1]), fgMute(), size)
    }
  }
  for (let u = 0; u < walls.length; u++) {
    if (!terrain[u] || walls[u] || u === start || u === goal) continue
    const tall = terrain[u] === 1 ? Math.max(2, Math.round(side * 0.1)) : Math.max(4, Math.round(side * 0.2))
    c.fillStyle = marks.get(u)?.dark || u === now ? bg() : stColor(terrain[u] === 1 ? 'compare' : 'candidate')
    c.fillRect(at.left(u), at.up(u) + side - tall, side, tall)
  }
  if (compare && phase === 'done') {
    const dot = Math.max(2, Math.round(side * 0.22))
    for (const u of onlyOther(trace, other)) {
      if (u === start || u === goal) continue
      if (at.k >= FRAME_MIN) { at.outline(c, u, fgMute(), 1); continue }
      const [x, y] = at.mid(u)
      c.fillStyle = fgMute()
      c.fillRect(Math.round(x - dot / 2), Math.round(y - dot / 2), dot, dot)
    }
  }
}
