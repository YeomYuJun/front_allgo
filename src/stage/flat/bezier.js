// 곡선, 제어 다각형, 지금 t 의 작도선을 선으로 그린다. 제어점의 좌표는 0~1 이고 아래쪽이 + 다.
import { deCasteljau } from '../../lib/bezier.js'
import { colorsOf } from '../../lib/palette.js'
import { bg, fg, fgMute } from '../../lib/theme.js'
import { clamp, dot, tag } from '../points.js'
import { seenTone } from './cells.js'

const GRAB = 24 // 제어점을 잡을 수 있는 거리(px)

/* 좌표 0~1 이 놓이는 자리. 좁은 무대에서는 아래에 글이 두 줄 들어갈 자리를 남긴다 */
function frame(w, h) {
  const thin = w / h < 1.3, half = h / 2
  const rx = thin ? w / 2 - 40 : Math.min(w / 2 - 80, half * 1.72), ry = half * (thin ? 0.56 : 0.72), cy = half * (thin ? 0.86 : 0.97)
  return { x: w / 2 - rx, y: cy - ry, w: rx * 2, h: ry * 2 }
}

export function createBezierPicture() {
  let box = null
  const at = ([x, y]) => [box.x + x * box.w, box.y + y * box.h]
  const distance = (p, x, y) => { const q = at(p); return Math.hypot(q[0] - x, q[1] - y) }

  function line(c, list, color, width) {
    c.beginPath()
    list.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...at(p)))
    c.strokeStyle = color
    c.lineWidth = width
    c.lineCap = c.lineJoin = 'round'
    c.stroke()
  }
  /* 이어진 점들의 앞에서부터 t 만큼 */
  function head(list, t) {
    const u = t * (list.length - 1), i = Math.floor(u), a = list[i], b = list[i + 1]
    return b ? [...list.slice(0, i + 1), [a[0] + (b[0] - a[0]) * (u - i), a[1] + (b[1] - a[1]) * (u - i)]] : list
  }

  return {
    /* 화면의 (x, y)px 를 제어점 좌표로 */
    toPoint: (x, y) => [clamp((x - box.x) / box.w), clamp((y - box.y) / box.h)],
    /* (x, y)px 가까이에 있는 제어점의 번호. 없으면 -1 */
    pick(points, x, y) {
      if (!box) return -1
      let best = -1, far = GRAB
      points.forEach((p, i) => { const d = distance(p, x, y); if (d < far) { far = d; best = i } })
      return best
    },

    /* curve 는 응답의 곡선. 없으면 제어점과 작도선만 그린다 */
    paint(c, w, h, { curve, points, t, poly, cast, picked }) {
      const { acc } = colorsOf('bezier'), layers = deCasteljau(points, t)
      box = frame(w, h)
      if (poly) line(c, points, fgMute(), 1.5)
      if (curve) { line(c, curve, seenTone(acc, 1.6), 3); line(c, head(curve, t), acc, 4.5) }
      if (cast) for (const list of layers.slice(1, -1)) {
        line(c, list, fg(), 2)
        for (const p of list) dot(c, at(p), 4.5, fg(), bg())
      }
      dot(c, at(layers.at(-1)[0]), 8, acc, bg())
      points.forEach((p, i) => {
        const q = at(p), up = p[1] < 0.5
        dot(c, q, i === picked ? 10 : 8, i === picked ? fg() : bg(), fg())
        tag(c, `P${'₀₁₂₃₄'[i]}`, q[0], q[1] + (up ? -22 : 22), 'center')
      })
    },
  }
}
