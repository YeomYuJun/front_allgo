// 홈의 "단계별로 보기": 작은 미로에 벽이 하나씩 생기고 그때마다 최단 경로가 돌아간다.
import { colorsOf } from '../../lib/palette.js'
import { fg, wall } from '../../lib/theme.js'
import { paintBfs } from './bfs.js'
import { mix } from './cells.js'

// # 은 벽, S 와 G 는 시작과 도착, 숫자는 그 순서로 생기는 벽
const MAZE = [
  '............',
  '####....#...',
  '....3...#...',
  '.S.#..####..',
  '...#..####G.',
  '.........1..',
  '..........2.',
  '.....####..4',
]
export const ADDED = 4

/* 벽이 n 개 생긴 미로 */
export function detourMaze(n) {
  const flat = MAZE.join('')
  return {
    cols: MAZE[0].length, rows: MAZE.length, start: flat.indexOf('S'), goal: flat.indexOf('G'),
    walls: [...flat].map((c) => c === '#' || (c >= '1' && Number(c) <= n)),
  }
}
export const addedWall = (n) => MAZE.join('').indexOf(String(n))

/* 앞 경로 가운데 새 경로와 겹치지 않는 부분을 점선으로 */
function paintBefore(c, at, before, path) {
  const now = new Set(path)
  c.beginPath()
  for (let i = 1; i < before.length; i++) {
    if (now.has(before[i - 1]) && now.has(before[i])) continue
    c.moveTo(...at.mid(before[i - 1]))
    c.lineTo(...at.mid(before[i]))
  }
  c.setLineDash([4, 6])
  c.strokeStyle = fg()
  c.globalAlpha *= 0.55
  c.lineWidth = 2
  c.lineCap = 'butt'
  c.stroke()
  c.setLineDash([])
}

/* s: { maze, trace, seen, grown, phase, before(앞 경로), fresh(새 벽의 칸, 없으면 -1), age(생긴 뒤 초) } */
export function paintDetour(c, at, s) {
  paintBfs(c, at, s.maze, s.trace, { seen: s.seen, grown: s.grown, phase: s.phase, numbers: true, bare: s.before })
  if (s.fresh < 0) return
  const t = Math.min(1, s.age / 0.9)
  at.fill(c, s.fresh, mix(colorsOf('bfs').hot, wall(), t * t))
  at.outline(c, s.fresh, fg(), 2)
  c.save()
  paintBefore(c, at, s.before, s.phase === 'search' ? [] : s.trace.path)
  c.restore()
}
