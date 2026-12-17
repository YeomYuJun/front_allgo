// 곡선, t 마다 남긴 작도선, 지금 t 의 작도선과 제어 다각형을 한 평면에 놓는다. 제어점은 겹친 캔버스에 그린다.
// 켜지는 순서(0~1)는 매개변수 t 다. 곡선과 작도선은 지금 t 까지 밝게 켜진다.
import { deCasteljau } from '../../lib/bezier.js'
import { colorsOf } from '../../lib/palette.js'
import { INK, clamp, dot, tag } from '../points.js'
import { linePitch, polyline } from './polyline.js'

const Z = 0.25 // 초점이 맞는 깊이
const LINES = 48 // 남겨 두는 작도선의 t 개수
const WIDE = { wide: 2.2, box: [1.72, 0.74], mid: 0.06 }
const TALL = { wide: 0.92, box: [0.8, 0.58], mid: 0.16 }

export function createBezierPlot(N) {
  const nPoly = Math.floor(N * 0.08), nCast = Math.floor(N * 0.12), nCurve = Math.floor(N * 0.1)
  let L = WIDE, pitch = 350
  const at = ([x, y]) => [(x * 2 - 1) * L.box[0], L.mid - (y * 2 - 1) * L.box[1], Z]
  const lay = (out, from, count, list, p, look) => {
    const q = list.map(at)
    return polyline(out, from, count, q.map((a) => a[0]), q.map((a) => a[1]), q.length - 1, Z, p, look)
  }

  return {
    get wide() { return L.wide },
    /* 무대 크기(px)에 맞는 배치와 선의 점 간격을 고른다. 바뀌었으면 true */
    fit(w, h, dpr) {
      const next = w / h < 1.3 ? TALL : WIDE, p = linePitch(h, dpr), on = next !== L || Math.abs(p - pitch) > 20
      if (on) { L = next; pitch = p }
      return on
    },

    /* 제어 다각형과 지금 t 의 작도선. 배열의 앞부분이다 */
    live(points, t, { poly = true, cast = true } = {}) {
      const out = new Float32Array((nPoly + nCast) * 5), layers = deCasteljau(points, t)
      lay(out, 0, nPoly, points, pitch * 2, () => [poly ? 0.5 : -0.05, -1])
      const steps = layers.slice(1, -1), each = Math.floor(nCast / Math.max(1, steps.length))
      for (let i = 0; i < Math.max(1, steps.length); i++) {
        const count = i >= steps.length - 1 ? nCast - i * each : each
        lay(out, nPoly + i * each, count, steps[i] || [points[0]], pitch * 2, () => [cast ? 0.62 + 0.1 * i : -0.05, -1])
      }
      return out
    },

    /* curve 는 응답의 곡선. points 는 그 곡선을 요청할 때의 제어점이다 */
    build(curve, points, now, t, show) {
      const out = new Float32Array(N * 5)
      for (let i = 3; i < out.length; i += 5) { out[i] = -0.05; out[i + 1] = -1 } // 쓰지 않는 점은 끈다
      out.set(this.live(now, t, show))
      let from = nPoly + nCast
      lay(out, from, nCurve, curve, pitch * 1.8, () => [0.56, -1])
      from += nCurve
      lay(out, from, nCurve, curve, pitch * 0.7, (u) => [0.86, u])
      from += nCurve
      // t 를 48개로 나눠 작도선을 모두 남긴다
      const each = Math.floor((N - from) / LINES), depth = points.length - 2
      for (let k = 0; k < LINES; k++) {
        const u = (k + 0.5) / LINES, layers = deCasteljau(points, u), part = Math.floor(each / Math.max(1, depth))
        for (let i = 0; i < Math.max(1, depth); i++) {
          const end = k === LINES - 1 && i >= depth - 1 ? N - from : part
          lay(out, from, end, layers[i + 1], pitch * 0.45, () => (show.cast ? [0.2 + 0.16 * (i + 1) / depth, u] : [-0.05, -1]))
          from += end
        }
        from += k < LINES - 1 ? each - part * Math.max(1, depth) : 0
      }
      return out
    },

    /* 화면의 (x, y)px 를 제어점 좌표(0~1)로 */
    toPoint(x, y, pr) {
      const [x0, y0] = pr(at([0, 0])), [x1, y1] = pr(at([1, 1]))
      return [clamp((x - x0) / (x1 - x0)), clamp((y - y0) / (y1 - y0))]
    },
    /* 화면의 (x, y)px 에서 24px 안에 있는 가장 가까운 제어점의 번호. 없으면 -1 */
    pick(points, x, y, pr) {
      let best = -1, far = 24
      points.forEach((p, i) => { const q = pr(at(p)), d = Math.hypot(q[0] - x, q[1] - y); if (d < far) { far = d; best = i } })
      return best
    },

    ink(c, pr, points, t, { cast, picked }) {
      const layers = deCasteljau(points, t), acc = colorsOf('bezier').acc
      if (cast) for (const list of layers.slice(1, -1)) for (const p of list) dot(c, pr(at(p)), 4, INK.fg, INK.panel)
      dot(c, pr(at(layers.at(-1)[0])), 7, acc, INK.panel)
      points.forEach((p, i) => {
        const q = pr(at(p)), up = p[1] < 0.5
        dot(c, q, i === picked ? 10 : 8, i === picked ? INK.fg : INK.panel, INK.fg)
        tag(c, `P${'₀₁₂₃₄'[i]}`, q[0], q[1] + (up ? -22 : 22), 'center')
      })
    },
  }
}
