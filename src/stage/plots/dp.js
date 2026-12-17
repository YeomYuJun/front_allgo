// DP 의 표를 기둥으로 세운다. 채운 칸은 그 칸까지의 최적값만큼 높아지고, 되짚은 경로의 칸은 밝아진다.
import { INK, tag } from '../points.js'
import { createBlocks } from './blocks.js'

export const DP_VIEW = [0, 0.86, 0.92, 0, 0.04, 1.5]
const SPAN = 2.1, TALL = 0.3, GAP = 0.07

export function createDpPlot(N) {
  let blocks = null, table = null, heights = [], most = 1, lit = new Set() // lit 은 지금까지 밝힌 경로의 칸
  const X = (c) => (c / table.n - 0.5) * SPAN
  const mid = (r, c) => [X(c + 0.5), heights[r * table.n + c], X(r + 0.5)]

  return {
    setTable(t) {
      const { n } = t, same = table?.n === n
      table = t
      most = t.dp ? t.dp[n - 1][n - 1] : 1
      if (same) return
      heights = new Array(n * n).fill(0)
      blocks = createBlocks(N, heights.map((_, i) => { const r = Math.floor(i / n), c = i % n; return [X(c + GAP), X(c + 1 - GAP), X(r + GAP), X(r + 1 - GAP)] }), { tall: TALL, share: 0.78 })
    },
    get data() { return blocks.data },

    /* 칸의 높이를 지금 단계로 옮긴다. 바뀐 칸이 있으면 true. 경로는 오른쪽 아래 칸부터 거꾸로 밝아진다 */
    update(dt, calm, { filled, onPath, phase }) {
      const { n, dp, path } = table, k = calm ? 1 : 1 - Math.exp(-dt * 9)
      lit = new Set((phase === 'path' || phase === 'done' ? path.slice(path.length - onPath) : []).map(([r, c]) => r * n + c))
      let changed = false
      for (let i = 0; i < n * n; i++) {
        const value = dp && i < filled ? dp[Math.floor(i / n)][i % n] : 0, to = value / most * TALL, d = to - heights[i]
        heights[i] = Math.abs(d) < 0.002 ? to : heights[i] + d * k
        const v = lit.has(i) ? 0.95 : value ? 0.44 + 0.12 * value / most : 0.12
        if (blocks.set(i, heights[i], v, v * 0.4)) changed = true
      }
      return changed
    },

    /* 화면의 (x, y)px 에 있는 칸 [줄, 칸]. 없으면 null */
    pick(x, y, pr) {
      const { n } = table
      let best = null, far = 1e9
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const p = pr(mid(r, c)), d = Math.hypot(p[0] - x, p[1] - y)
        if (d < far) { far = d; best = [r, c] }
      }
      const a = pr(mid(0, 0)), b = pr(mid(0, 1))
      return far < (b[0] - a[0]) * 0.8 ? best : null
    },

    outline(c, pr, [r, k], width) {
      const y = heights[r * table.n + k]
      c.beginPath()
      for (const [a, b] of [[GAP, GAP], [1 - GAP, GAP], [1 - GAP, 1 - GAP], [GAP, 1 - GAP]]) c.lineTo(...pr([X(k + a), y, X(r + b)]))
      c.closePath()
      c.strokeStyle = INK.fg
      c.lineWidth = width
      c.stroke()
    },

    ink(c, pr, { filled, phase }) {
      const { n, grid, dp } = table, size = pr(mid(n - 1, 1))[0] - pr(mid(n - 1, 0))[0]
      // 경로의 칸은 밝아서 어두운 글자로, 나머지는 테두리를 두른 밝은 글자로 쓴다
      const write = (text, [x, y], font, bright) => {
        if (!bright) { tag(c, String(text), x, y, 'center', font); return }
        c.font = font
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillStyle = INK.panel
        c.fillText(text, x, y)
      }
      for (let i = 0; i < n * n; i++) {
        const r = Math.floor(i / n), k = i % n, done = dp && i < filled, bright = lit.has(i)
        write(done ? dp[r][k] : grid[r][k], pr(mid(r, k)), `600 ${size > 50 ? 18 : size > 34 ? 14 : 13}px Pretendard, sans-serif`, bright)
        // 왼쪽 위에는 칸 자신의 값을 둔다
        if (done && size >= 72) write(grid[r][k], pr([X(k + 0.17), heights[i], X(r + 0.26)]), '500 13px Pretendard, sans-serif', bright)
      }
      if (phase === 'fill' && filled) this.outline(c, pr, [Math.floor((filled - 1) / n), (filled - 1) % n], 2.5)
    },
  }
}
