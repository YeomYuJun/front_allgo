// 두 진자의 끝점이 지나온 자취. 막대와 추는 겹친 캔버스에 그린다.
import { colorsOf } from '../../lib/palette.js'
import { INK, dot } from '../points.js'
import { linePitch, polyline, smooth } from './polyline.js'

const Z = 0.25 // 초점이 맞는 깊이
const TWIN = '#94a5a2' // --fg-mute
// reach 는 두 팔을 모두 편 길이, mid 는 매단 곳의 높이
const WIDE = { wide: 2.2, reach: 0.82, mid: 0.05 }
const TALL = { wide: 0.92, reach: 0.56, mid: 0.2 }

export function createPendulumPlot(N) {
  const nA = Math.floor(N * 0.4), nB = Math.floor(N * 0.4)
  let L = WIDE, pitch = 350, ratio = 1
  const at = ([x, y]) => { const k = L.reach / (1 + ratio); return [x * k, L.mid + y * k, Z] }

  return {
    get wide() { return L.wide },
    /* 무대 크기(px)에 맞는 배치와 선의 점 간격을 고른다. 바뀌었으면 true */
    fit(w, h, dpr) {
      const next = w / h < 1.3 ? TALL : WIDE, p = linePitch(h, dpr), on = next !== L || Math.abs(p - pitch) > 20
      if (on) { L = next; pitch = p }
      return on
    },
    setRatio(r) { ratio = r },

    /* 자취 a 와 쌍둥이의 자취 b. 자취는 끝점 [x, y] 의 목록이고 오래된 쪽이 어둡다. 자취가 null 이면 숨긴다 */
    build(a, b) {
      const out = new Float32Array(N * 5)
      for (let i = 0; i < N; i++) out.set([0, L.mid, Z, -0.05, -1], i * 5)
      out.set(this.live(a, b))
      return out
    },
    live(a, b) {
      const out = new Float32Array((nA + nB) * 5), k = L.reach / (1 + ratio)
      const lay = (from, count, trail, dense, look) => {
        const { xs, ys, m } = smooth(trail || [])
        for (let i = 0; i <= m; i++) { xs[i] *= k; ys[i] = L.mid + ys[i] * k }
        polyline(out, from, count, xs, ys, m, Z, m ? pitch * dense : 0, look, 0.003)
      }
      lay(0, nB, b, 5, (u) => [0.06 + 0.24 * u, -1])
      lay(nB, nA, a, 3.6, (u) => [0.2 + 0.56 * u, -1])
      return out
    },

    /* 진자 하나는 { x1, y1, x2, y2 }(lib/pendulum.js 의 tip). b 가 null 이면 하나만 그린다 */
    ink(c, pr, a, b) {
      const pin = pr(at([0, 0]))
      for (const [p, color, w, bob] of [[b, TWIN, 2, TWIN], [a, INK.fg, 3, colorsOf('pendulum').acc]]) {
        if (!p) continue
        const j = pr(at([p.x1, p.y1])), e = pr(at([p.x2, p.y2]))
        c.strokeStyle = color
        c.lineWidth = w
        c.lineJoin = 'round'
        c.beginPath(); c.moveTo(...pin); c.lineTo(...j); c.lineTo(...e); c.stroke()
        dot(c, j, 5, color, INK.panel)
        dot(c, e, p === a ? 11 : 9, bob, INK.panel)
      }
      dot(c, pin, 6, INK.fg, INK.panel)
    },
  }
}
