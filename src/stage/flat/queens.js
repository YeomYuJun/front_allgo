// N-Queens 의 판을 정면 격자로 그린다. 공격받는 칸은 붉은 쪽으로 어둡고, 사용자가 놓은 퀸은 글자색, 탐색이 놓은 퀸은 강조색이다.
import { colorsOf } from '../../lib/palette.js'
import { STEP } from '../../lib/queensLab.js'
import { bg, cell, fg, stColor } from '../../lib/theme.js'
import { mix } from './cells.js'

export const QUEENS_CELL = 96 // 칸의 크기는 이보다 커지지 않는다

/* 칸 가운데 (x, y) 에 그리는 왕관. s 는 칸의 변 */
function paintQueen(c, x, y, s, color) {
  const w = s * 0.56, h = s * 0.44, l = x - w / 2, t = y - h / 2, b = y + h / 2
  const tips = [[0, 0.24], [0.25, 0.06], [0.5, 0], [0.75, 0.06], [1, 0.24]]
  c.fillStyle = color
  c.beginPath()
  c.moveTo(l + w * 0.14, b)
  tips.forEach(([u, v], i) => {
    if (i) c.lineTo(l + w * (u - 0.125), t + h * 0.58)
    c.lineTo(l + w * u, t + h * v)
  })
  c.lineTo(l + w * 0.86, b)
  c.closePath()
  c.fill()
  for (const [u, v] of tips) {
    c.beginPath()
    c.arc(l + w * u, t + h * v, Math.max(1.5, s * 0.045), 0, Math.PI * 2)
    c.fill()
  }
}

/* 두 칸의 가운데를 잇는 선 */
function paintLink(c, at, a, b, color) {
  c.beginPath()
  c.moveTo(...at.mid(a))
  c.lineTo(...at.mid(b))
  c.strokeStyle = color
  c.lineWidth = 2
  c.stroke()
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {object} at  fitCells 의 결과
 * @param {object} board  queensLab 의 board
 * @param {{ attack:boolean }} show  attack 이면 공격받는 칸을 칠한다
 */
export function paintQueens(c, at, { n, fixed, placed, last, solved, clashes, attacked }, { attack }) {
  const { acc } = colorsOf('backtracking'), reject = stColor('reject'), hit = mix(cell(), reject, 0.26), side = at.k - at.gap
  const [type, tried, by] = last || [-1, -1, -1], bad = new Set(clashes.flat())
  if (type === STEP.conflict) bad.add(by)

  for (let u = 0; u < n * n; u++) at.fill(c, u, attack && attacked[u] ? hit : cell())
  if (solved) for (const q of [...fixed, ...placed]) at.fill(c, q, acc)

  for (const [a, b] of clashes) paintLink(c, at, a, b, reject)
  if (type === STEP.conflict) {
    // 놓지 못한 칸과 그 칸을 공격하는 퀸
    const [x, y] = at.mid(tried), r = side * 0.16
    paintLink(c, at, by, tried, reject)
    at.fill(c, tried, cell())
    at.outline(c, tried, reject, 2)
    c.beginPath()
    c.moveTo(x - r, y - r); c.lineTo(x + r, y + r)
    c.moveTo(x + r, y - r); c.lineTo(x - r, y + r)
    c.stroke()
  }
  if (type === STEP.remove) at.outline(c, tried, reject, 2)

  for (const q of fixed) paintQueen(c, ...at.mid(q), side, bad.has(q) ? reject : solved ? bg() : fg())
  for (const q of placed) paintQueen(c, ...at.mid(q), side, bad.has(q) ? reject : solved ? bg() : acc)
  if (type === STEP.place) at.outline(c, tried, fg(), 2)
}
