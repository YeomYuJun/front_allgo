// 움직이는 점이 지나온 곡선과 두 진동의 범위를 나타내는 테두리
import { colorsOf } from '../../lib/palette.js'
import { INK, dot, fill, segment } from '../points.js'
import { linePitch, polyline, smooth } from './polyline.js'

const Z = 0.25 // 초점이 맞는 깊이
const OUT = 0.07 // 투영한 자리가 테두리에서 떨어진 거리
// size 는 진폭 1 의 길이, mid 는 가운데의 높이
const WIDE = { wide: 2.2, size: 0.74, mid: 0.07 }
const TALL = { wide: 0.92, size: 0.5, mid: 0.2 }

export function createLissajousPlot(N) {
  const nTrail = Math.floor(N * 0.5)
  let L = WIDE, pitch = 350
  const at = ([x, y]) => [x * L.size, L.mid + y * L.size, Z]

  return {
    get wide() { return L.wide },
    /* 무대 크기(px)에 맞는 배치와 선의 점 간격을 고른다. 바뀌었으면 true */
    fit(w, h, dpr) {
      const next = w / h < 1.3 ? TALL : WIDE, p = linePitch(h, dpr), on = next !== L || Math.abs(p - pitch) > 20
      if (on) { L = next; pitch = p }
      return on
    },

    /* 지나온 점들 [x, y] 을 잇는 곡선. 배열의 앞부분이다. 오래된 쪽이 조금 어둡다 */
    live(trail) {
      const out = new Float32Array(nTrail * 5), { xs, ys, m } = smooth(trail)
      for (let i = 0; i <= m; i++) { xs[i] *= L.size; ys[i] = L.mid + ys[i] * L.size }
      polyline(out, 0, nTrail, xs, ys, m, Z, trail.length > 1 ? pitch * 3.6 : 0, (u) => [0.44 + 0.3 * u, -1], 0.003)
      return out
    },

    build(trail) {
      const out = new Float32Array(N * 5), edge = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(at)
      const parts = [1, 2, 3, 4].map((i) => segment(1.2, edge[i - 1], edge[i], 0.26))
      parts.push(segment(1, at([-1, 0]), at([1, 0]), 0.12), segment(1, at([0, -1]), at([0, 1]), 0.12))
      parts.push({ w: 24, f: () => [0, L.mid, Z, -0.05, -1] })
      out.set(this.live(trail))
      out.set(fill(N - nTrail, parts), nTrail * 5)
      return out
    },

    /* 움직이는 점과, 그 점의 가로와 세로 위치를 테두리에 옮긴 선 */
    ink(c, pr, head, { tracer, projections }) {
      const p = pr(at(head)), gap = 1 + OUT / L.size
      if (projections) {
        const x = pr(at([head[0], -gap])), y = pr(at([-gap, head[1]]))
        c.strokeStyle = INK.fg
        c.lineWidth = 1
        c.setLineDash([4, 4])
        c.beginPath(); c.moveTo(...p); c.lineTo(...x); c.moveTo(...p); c.lineTo(...y); c.stroke()
        c.setLineDash([])
        dot(c, x, 5, INK.fg, INK.panel)
        dot(c, y, 5, INK.fg, INK.panel)
      }
      if (tracer) dot(c, p, 8, colorsOf('lissajous').acc, INK.panel)
    },
  }
}
