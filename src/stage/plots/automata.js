// 세포 자동자의 격자판. 칸마다 점을 같은 수로 두고 밝기와 높이만 바꾼다.
import { colorsOf } from '../../lib/palette.js'
import { hash01, isNarrow, stageAspect } from './plane.js'

const SIZE = 2 // 무대에서 판의 한 변
const GAP = 0.08 // 칸 사이의 빈틈
const TILT = 1.08
const TRAIL = 9 // 죽은 칸의 흔적이 남는 세대 수
const NONE = 255

/* 판이 무대에 들어가는 시점. 좁은 화면에서는 손가락으로 칸을 누르기 쉽게 더 위에서 본다 */
export function automataView() {
  const asp = stageAspect()
  return isNarrow(asp) ? [0, 1.2, 0.68 * Math.min(1, asp / 0.85), 0, 0.13, 2.8] : [0, TILT, 0.97, 0.04, 0.03, 2.4]
}

/* rows x cols 판 하나. set 은 새 판, next 는 다음 세대 */
export function createAutomataPlot(N, rows, cols) {
  const cell = SIZE / cols, cells = rows * cols, lines = rows + cols + 2
  const lineDots = Math.floor(N * 0.1 / lines), dots = Math.floor((N - lineDots * lines) / cells)
  const X = (c) => (c - cols / 2) * cell, Z = (r) => (r - rows / 2) * cell
  const state = new Uint8Array(cells) // 0 은 죽음, 1 은 살아남음, 2 는 막 태어남
  const gone = new Uint8Array(cells).fill(NONE) // 죽은 뒤 지난 세대 수
  const data = new Float32Array(N * 5)

  // 자리는 한 번만 정한다. 칸 안의 점은 줄이 서지 않게 고르게 흩는다
  let o = 0
  const put = (x, z, v) => { data[o] = x; data[o + 1] = 0; data[o + 2] = z; data[o + 3] = v; data[o + 4] = -1; o += 5 }
  const inner = 1 - 2 * GAP, spread = (j, g) => GAP + (0.5 + j * g) % 1 * inner
  for (let i = 0; i < cells; i++) for (let j = 0; j < dots; j++) {
    put(X(i % cols + spread(j, 0.7548776662)), Z(Math.floor(i / cols) + spread(j, 0.569840291)), 0)
  }
  for (let k = 0; k < lines; k++) for (let j = 0; j < lineDots; j++) {
    const t = (j + 0.5) / lineDots
    if (k <= cols) put(X(k), Z(t * rows), k % cols ? 0.2 : 0.5)
    else put(X(t * cols), Z(k - cols - 1), (k - cols - 1) % rows ? 0.2 : 0.5)
  }
  while (o < N * 5) put(X(hash01(o) * cols), Z(0), -0.06)

  function paint() {
    for (let i = 0, p = 0; i < cells; i++) {
      const s = state[i], g = gone[i]
      const v = s === 2 ? 0.8 : s ? 0.5 : g < TRAIL ? 0.24 * 0.78 ** g : -0.06, y = !s && g < TRAIL ? -0.03 * (g + 1) : 0
      for (let j = 0; j < dots; j++, p += 5) { data[p + 1] = y; data[p + 3] = v }
    }
    return data
  }

  return {
    paint,
    set(grid) {
      for (let i = 0; i < cells; i++) { state[i] = grid[Math.floor(i / cols)][i % cols] ? 1 : 0; gone[i] = NONE }
    },
    next(grid) {
      for (let i = 0; i < cells; i++) {
        const on = grid[Math.floor(i / cols)][i % cols]
        if (on) state[i] = state[i] ? 1 : 2
        else if (state[i]) { state[i] = 0; gone[i] = 0 } else if (gone[i] < NONE) gone[i]++
      }
    },
    /* 칸 하나를 켜거나 끈다 */
    mark(row, col, on) { const i = row * cols + col; state[i] = on ? 1 : 0; gone[i] = NONE },

    at: (u, v) => [X(u * cols), 0, Z(v * rows)],

    /* 고른 칸의 테두리 */
    ink(c, pr, cursor) {
      if (!cursor) return
      const { row, col } = cursor
      c.beginPath()
      for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) c.lineTo(...pr([X(col + x), 0, Z(row + y)]))
      c.closePath()
      c.strokeStyle = colorsOf('life').hot
      c.lineWidth = 2
      c.stroke()
    },
  }
}
