// 정렬하는 값들을 막대로 세운다. 비교하는 둘, 옮긴 값, 자리가 정해진 값을 밝기로 구별한다.
import { INK, tag } from '../points.js'
import { createBlocks } from './blocks.js'

export const SORT_VIEW = [0, 0.1, 0.92, 0, 0.02, 1.7]
const WIDE = 3.1, TALL = 1.4, BASE = -0.7, DEEP = 0.12

export function createSortPlot(N) {
  let blocks = null, n = 0, most = 1, heights = []
  const x = (i) => (i / n - 0.5) * WIDE

  return {
    setValues(values) {
      n = values.length
      most = Math.max(1, ...values.map(Math.abs))
      heights = values.map((v) => Math.abs(v) / most * TALL)
      const gap = 0.1 * WIDE / n
      blocks = createBlocks(N, values.map((_, i) => [x(i) + gap, x(i + 1) - gap, -DEEP / 2, DEEP / 2]), { base: BASE, tall: TALL, share: 0.03 })
    },
    get data() { return blocks.data },

    /* 막대의 높이를 지금 값으로 옮긴다. 바뀐 막대가 있으면 true */
    update(dt, calm, { cur, locked, pivot, hot, kind, phase }) {
      const k = calm ? 1 : 1 - Math.exp(-dt * 24)
      let changed = false
      for (let i = 0; i < n; i++) {
        const to = Math.abs(cur[i]) / most * TALL, d = to - heights[i]
        heights[i] = Math.abs(d) < 0.002 ? to : heights[i] + d * k
        const v = phase === 'done' ? 0.52 : hot.includes(i) ? (kind === 'compare' ? 1.15 : 0.85) : i === pivot ? 0.7 : locked.has(i) ? 0.46 : 0.18
        if (blocks.set(i, heights[i], v, v)) changed = true
      }
      return changed
    },

    ink(c, pr, { pivot, hot, phase }) {
      if (pivot >= 0 && phase === 'run') { const p = pr([x(pivot + 0.5), BASE + heights[pivot], 0]); tag(c, '피벗', p[0], p[1] - 14, 'center') }
      // 비교하거나 옮기는 자리의 아래쪽 표시
      c.fillStyle = INK.fg
      for (const i of hot) {
        const [px, py] = pr([x(i + 0.5), BASE, DEEP / 2])
        c.beginPath()
        c.moveTo(px, py + 5)
        c.lineTo(px - 5, py + 13)
        c.lineTo(px + 5, py + 13)
        c.fill()
      }
    },
  }
}
