// 미로 격자의 자리. 크기와 빈틈은 bfs.js 와 같다.
import { tag, tile } from '../points.js'

const SPAN = 2.9 // 무대에서 격자의 가로 길이
const GAP = 0.07 // 칸 사이의 빈틈

export function mazeGrid(cols, rows) {
  const k = SPAN / cols, high = k * 0.55 // 칸의 크기, 벽의 높이
  const X = (c) => (c - cols / 2) * k, Z = (r) => (r - rows / 2) * k
  const col = (u) => u % cols, row = (u) => Math.floor(u / cols)

  // 높이 y 의 면에서 (x, y)px 아래에 있는 칸. 정면에서 보는 그림이라 줄을 먼저 찾고 그 줄에서 칸을 찾는다
  function cellOn(y, px, py, pr) {
    for (let r = 0; r < rows; r++) {
      if (py < pr([0, y, Z(r)])[1] || py >= pr([0, y, Z(r + 1)])[1]) continue
      const z = Z(r + 0.5), a = pr([X(0), y, z])[0], b = pr([X(cols), y, z])[0], c = Math.floor((px - a) / (b - a) * cols)
      return c >= 0 && c < cols ? r * cols + c : -1
    }
    return -1
  }

  return {
    k, high,
    mid: (u, y = 0) => [X(col(u) + 0.5), y, Z(row(u) + 0.5)],
    /* 칸 하나의 윗면 */
    face: (u, y, w, v, s) => ({ w, f: (j, n) => { const [a, b] = tile(j, n); return [X(col(u) + GAP + a * (1 - 2 * GAP)), y, Z(row(u) + GAP + b * (1 - 2 * GAP)), v, s] } }),
    /* 벽의 앞면 */
    front: (u, w, v) => ({ w, f: (j, n) => { const [a, b] = tile(j, n); return [X(col(u) + GAP + a * (1 - 2 * GAP)), high * b, Z(row(u) + 1 - GAP), v, -1] } }),
    pick(px, py, pr, walls) {
      const top = cellOn(high, px, py, pr)
      return top >= 0 && walls[top] ? top : cellOn(0, px, py, pr)
    },
    /* 칸 안의 숫자. 어두운 칸과 밝은 칸 모두에서 읽히도록 테두리를 두른다. 칸이 좁으면 쓰지 않는다 */
    numbers(c, pr, cells, text) {
      if (pr([X(1), 0, 0])[0] - pr([X(0), 0, 0])[0] < 22) return
      for (const u of cells) tag(c, String(text(u)), ...pr([X(col(u) + 0.5), 0, Z(row(u) + 0.5)]), 'center', '600 13px Pretendard, sans-serif')
    },
    /* 칸의 테두리 */
    outline(c, pr, u, y, color, width) {
      c.beginPath()
      for (const [a, b] of [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]]) c.lineTo(...pr([X(col(u) + a), y, Z(row(u) + b)]))
      c.closePath()
      c.strokeStyle = color
      c.lineWidth = width
      c.stroke()
    },
  }
}
