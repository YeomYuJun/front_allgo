// 정면에서 본 미로. 칸의 색과 숫자, 길, 강조색을 받아 그린다.
import { bg, cell, fg, wall } from '../../lib/theme.js'
import { tag } from '../points.js'

const NUMBER_MIN = 22 // 칸이 이보다 작으면 숫자를 쓰지 않는다
const NAME_MIN = 25// 칸이 이보다 작으면 시작과 도착의 이름을 칸 위에 쓴다

/* 이어진 벽은 틈 없이 한 덩어리로 칠한다 */
function paintWalls(c, at, { cols, walls }) {
  const { k, gap, left, up } = at, side = k - gap
  c.fillStyle = wall()
  walls.forEach((on, u) => {
    if (!on) return
    const right = (u + 1) % cols !== 0 && walls[u + 1], down = walls[u + cols], x = left(u), y = up(u)
    c.fillRect(x, y, right ? k : side, side)
    if (down) c.fillRect(x, y, side, k)
    if (right && down && walls[u + cols + 1]) c.fillRect(x, y, k, k)
  })
}

/* 칸의 가운데를 잇는 선. upto 는 칸 단위의 길이(소수 가능) */
function paintLine(c, at, cells, upto, color, width) {
  if (upto <= 0 || cells.length < 2) return
  c.beginPath()
  c.moveTo(...at.mid(cells[0]))
  for (let i = 1; i < cells.length && i - 1 < upto; i++) {
    const a = at.mid(cells[i - 1]), b = at.mid(cells[i]), t = Math.min(1, upto - i + 1)
    c.lineTo(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
  }
  c.strokeStyle = color
  c.lineWidth = width
  c.lineCap = c.lineJoin = 'round'
  c.stroke()
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {object} at  fitCells 의 결과
 * @param {object} p
 * @param {object} p.maze  { cols, rows, walls, start, goal }
 * @param {string} p.acc  강조색
 * @param {Map<number, { color:string, text?:string, dark?:boolean }>} p.marks  칸의 색과 숫자. dark 면 어두운 글자
 * @param {number[]} p.path  찾은 길
 * @param {number} p.grown  길이 그려진 만큼(칸 단위)
 * @param {boolean} p.reached  도착점까지 이어졌는가
 * @param {number} [p.now]  길 위에 덮어 칠할 지금 칸
 */
export function paintMaze(c, at, { maze, acc, marks, path, grown, reached, now = -1 }) {
  const { walls, start, goal } = maze, empty = cell(), size = Math.max(13, Math.min(18, Math.round(at.k * 0.34)))
  for (let u = 0; u < walls.length; u++) if (!walls[u]) at.fill(c, u, marks.get(u)?.color || empty)
  paintWalls(c, at, maze)
  if (at.k >= NUMBER_MIN) for (const [u, m] of marks) if (m.text && !walls[u]) at.text(c, u, m.text, m.dark ? bg() : fg(), size)
  paintLine(c, at, path, grown, acc, Math.max(3, Math.min(14, at.k * 0.26)))
  if (now >= 0) at.fill(c, now, fg())

  at.fill(c, start, acc)
  if (reached) at.fill(c, goal, acc)
  else { at.fill(c, goal, bg()); at.outline(c, goal, acc, at.k < NAME_MIN ? 2 : 3) }
  for (const [u, name, dark] of [[start, '시작', true], [goal, '도착', reached]]) {
    if (at.k >= NAME_MIN) at.text(c, u, name, dark ? bg() : fg(), Math.max(13, Math.min(18, Math.round(at.k * 0.34))))
    else { const [x] = at.mid(u); tag(c, name, x, at.up(u) - 10, 'center') }
  }
}
