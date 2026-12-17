// DP 의 표를 정면 격자로 그린다. 채운 칸은 값이 클수록 밝고, 되짚은 경로의 칸은 강조색, 지금 칸은 글자색이다.
import { colorsOf } from '../../lib/palette.js'
import { bg, cell, fg, fgMute } from '../../lib/theme.js'
import { seenTone } from './cells.js'

const MOST = 104 // 칸의 크기는 이보다 커지지 않는다
const OWN_MIN = 48, FROM_MIN = 34 // 칸이 이보다 작으면 칸 자신의 값, 값을 가져온 쪽의 표시를 그리지 않는다

export const DP_CELL = MOST

/* 값을 가져온 이웃 쪽 변에 붙인 세모 */
function paintFrom(c, at, u, side, color) {
  const [x, y] = at.mid(u), half = (at.k - at.gap) / 2, s = Math.max(5, Math.min(8, at.k * 0.09))
  const [tx, ty, dx, dy] = side === 'up' ? [x, y - half + 3, 0, 1] : [x - half + 3, y, 1, 0]
  c.fillStyle = color
  c.beginPath()
  c.moveTo(tx, ty)
  c.lineTo(tx + s * (dx + dy), ty + s * (dy + dx))
  c.lineTo(tx + s * (dx - dy), ty + s * (dy - dx))
  c.fill()
}

/* filled 는 채운 칸 수, onPath 는 끝 칸부터 되짚은 칸 수 */
export function paintDp(c, at, { n, grid, dp, from, path }, { filled, onPath, phase }) {
  const { acc } = colorsOf('dp'), big = Math.max(13, Math.min(32, Math.round(at.k * 0.34)))
  const back = phase === 'path' || phase === 'done' ? path.slice(path.length - onPath) : [], lit = new Set(back.map(([r, k]) => r * n + k))
  const values = dp ? dp.flat() : [], most = Math.max(1, ...values), now = phase === 'fill' ? filled - 1 : -1

  for (let u = 0; u < n * n; u++) {
    const r = Math.floor(u / n), k = u % n, own = String(grid[r][k])
    if (!dp || u >= filled) {
      at.fill(c, u, cell())
      at.text(c, u, own, fgMute(), big)
      continue
    }
    const bright = u === now || lit.has(u), ink = bright ? bg() : fg()
    at.fill(c, u, u === now ? fg() : lit.has(u) ? acc : seenTone(acc, values[u] / most))
    at.text(c, u, String(values[u]), ink, big)
    if (at.k >= OWN_MIN) {
      c.font = '500 13px Pretendard, sans-serif'
      c.textAlign = 'left'
      c.fillText(own, at.left(u) + 6, at.up(u) + 13)
    }
    if (from[r][k] && at.k >= FROM_MIN) paintFrom(c, at, u, from[r][k], bright ? bg() : acc)
  }
}
