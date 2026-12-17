// 작업을 시간 축 위의 막대로 놓는다. 고른 작업은 밝고 높으며, 버린 작업은 빗금이 된다.
import { colorsOf } from '../../lib/palette.js'
import { INK, fill, segment, tag } from '../points.js'
import { HIDDEN, scatter } from './blocks.js'

export const GREEDY_VIEW = [0, 0.84, 0.92, 0, 0.12, 1.7]
const WIDE = 3.1, DEEP = 1.7, END = 100, UP = 0.1
const DENSE = 22000 / 84000 // 무대의 넓이 1 에 놓는 점의 비율

export function createGreedyPlot(N) {
  let tasks = [], lanes = [], step = 0.1, lane = []
  const X = (t) => (t / END - 0.5) * WIDE, Z = (i) => (i - lanes.length / 2) * step
  const high = (d) => (d?.accepted ? UP : 0)

  return {
    setPlan(p) {
      ({ tasks, lanes } = p)
      step = Math.min(0.2, DEEP / lanes.length)
      lanes.forEach((id, i) => { lane[id] = i })
    },

    /* seen 은 지금까지의 판단 [{ idx, accepted }] */
    build(seen) {
      const parts = [], by = new Map(seen.map((d) => [d.idx, d]))
      for (let t = 0; t <= END; t += 10) parts.push({ ...segment(0, [X(t), 0, Z(-0.5)], [X(t), 0, Z(lanes.length + 0.5)], t % 20 ? 0.1 : 0.22), w: 0.004 })
      for (const id of lanes) {
        const { s, e } = tasks[id], d = by.get(id), y = high(d), z = Z(lane[id]), a = X(s), b = X(e), area = (b - a) * step * DENSE
        const v = d?.accepted ? 0.56 : 0.18
        parts.push({ w: area, f: (j) => {
          const [p, q] = scatter(j)
          // 버린 작업은 빗금 사이의 점을 숨긴다
          const bar = d && !d.accepted && ((p * (b - a) + q * step) / 0.05) % 1 > 0.4
          return [a + (b - a) * p, y, z + step * (0.14 + 0.72 * q), bar ? HIDDEN : v, 0]
        } })
        // 고른 작업의 앞면
        parts.push({ w: (b - a) * UP * DENSE, f: (j) => { const [p, q] = scatter(j); return [a + (b - a) * p, y * q, z + step * 0.86, y ? 0.24 : HIDDEN, -1] } })
      }
      // 남는 점은 숨겨서 작업 수가 달라도 막대의 밀도가 같게 한다
      parts.push({ w: Math.max(0, 1 - parts.reduce((sum, p) => sum + p.w, 0)), f: () => [0, 0, 0, HIDDEN, -1] })
      return fill(N, parts)
    },

    ink(c, pr, { seen, phase }) {
      const now = phase === 'scan' ? seen.at(-1) : null, by = new Map(seen.map((d) => [d.idx, d])), n = lanes.length
      c.textBaseline = 'middle'
      if (Math.abs(pr([0, 0, Z(1)])[1] - pr([0, 0, Z(0)])[1]) > 15) for (const id of lanes) {
        const { s, e } = tasks[id], d = by.get(id), z = Z(lane[id] + 0.5), p = pr([X(s), high(d), z]), q = pr([X(e), high(d), z])
        if (q[0] - p[0] < 30) continue
        c.font = '600 13px Pretendard, sans-serif'
        c.textAlign = 'left'
        c.fillStyle = d?.accepted ? INK.panel : INK.fg
        c.fillText(`t${id}`, p[0] + 7, p[1])
      }
      if (now) {
        const { s, e } = tasks[now.idx], y = high(now), z = Z(lane[now.idx])
        c.beginPath()
        for (const p of [[X(s), y, z + step * 0.1], [X(e), y, z + step * 0.1], [X(e), y, z + step * 0.9], [X(s), y, z + step * 0.9]]) c.lineTo(...pr(p))
        c.closePath()
        c.strokeStyle = INK.fg
        c.lineWidth = 2.5
        c.stroke()
      }
      for (let t = 0; t <= END; t += 20) { const p = pr([X(t), 0, Z(n + 0.5)]); tag(c, String(t), p[0], p[1] + 12, 'center', '500 13px Pretendard, sans-serif') }
      // 마지막으로 고른 작업이 끝나는 때
      const last = seen.at(-1)?.lastEnd
      if (last === undefined) return
      const a = pr([X(last), 0, Z(-0.5)]), b = pr([X(last), 0, Z(n + 0.5)])
      c.setLineDash([5, 4])
      c.strokeStyle = colorsOf('greedy').acc
      c.lineWidth = 1.5
      c.beginPath()
      c.moveTo(...a)
      c.lineTo(...b)
      c.stroke()
      c.setLineDash([])
      tag(c, `마지막 끝 ${last}`, Math.min(a[0], c.canvas.clientWidth - 48), a[1] - 12, 'center')
    },
  }
}
