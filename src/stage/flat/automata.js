// 정면에서 본 세포 자동자의 격자. 산 칸은 채우고 막 태어난 칸만 더 밝게 칠한다.
import { colorsOf } from '../../lib/palette.js'
import { cell, fg } from '../../lib/theme.js'
import { fitCells, seenTone } from './cells.js'

const ALIVE = 3.4 // 살아남은 칸에 쓰는 seenTone 의 값

/* rows x cols 판 하나. set 은 새 판, next 는 다음 세대 */
export function createAutomataBoard(rows, cols) {
  const state = new Uint8Array(rows * cols) // 0 은 죽음, 1 은 살아남음, 2 는 막 태어남
  let at = null, version = 0
  const each = (grid, f) => { for (let u = 0; u < state.length; u++) state[u] = f(grid[Math.floor(u / cols)][u % cols], state[u]); version++ }

  return {
    get version() { return version },
    get state() { return state },
    set(grid) { each(grid, (on) => (on ? 1 : 0)) },
    next(grid) { each(grid, (on, was) => (on ? (was ? 1 : 2) : 0)) },
    /* 칸 하나를 켜거나 끈다 */
    mark(row, col, on) { state[row * cols + col] = on ? 1 : 0; version++ },

    /* 화면의 (x, y)px 아래에 있는 칸. 판 밖이면 null */
    pick(x, y) {
      const u = at ? at.at(x, y) : -1
      return u < 0 ? null : { row: Math.floor(u / cols), col: u % cols }
    },

    /* cursor 는 테두리를 두를 칸 { row, col } */
    paint(c, w, h, cursor) {
      const { acc } = colorsOf('life'), tones = [cell(), seenTone(acc, ALIVE), acc]
      at = fitCells(cols, rows, w, h, window.devicePixelRatio || 1)
      for (let u = 0; u < state.length; u++) at.fill(c, u, tones[state[u]])
      if (!cursor) return
      const u = cursor.row * cols + cursor.col, side = at.k - at.gap
      c.strokeStyle = fg()
      c.lineWidth = 2
      c.strokeRect(at.left(u) - 1, at.up(u) - 1, side + 2, side + 2)
    },
  }
}
