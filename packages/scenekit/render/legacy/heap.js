// heap: 위에 배열(0..size-1), 아래에 같은 원소의 완전 이진 트리. 현재 프레임(head-1)이 건드린 칸은 compare

import { drawCell, drawNode, edgeStroke, fitText, titleBox, mono, fmt, fgMute } from '../style.js'

function touched(decl, ops) {
  const set = new Set()
  for (const f of ops) {
    if (f.args.v !== decl.id) continue
    if (f.op === 'heap.set') set.add(f.args.at)
    else if (f.op === 'heap.swap') { set.add(f.args.i); set.add(f.args.j) }
  }
  return set
}

export default {
  type: 'heap',
  weight: 2.5,
  main: true,
  draw(ctx, box, decl, st, info) {
    const area = titleBox(ctx, box, decl)
    const n = st.size
    if (!n) return
    const hot = touched(decl, info.ops)
    const tagOf = (i) => (hot.has(i) ? 'compare' : null)
    const cw = Math.min(40, area.w / n)
    const ah = Math.max(4, Math.min(28, cw))
    const x0 = area.x + (area.w - cw * n) / 2
    for (let i = 0; i < n; i++) {
      drawCell(ctx, x0 + i * cw, area.y + 14, cw - (cw >= 6 ? 1 : 0), ah, tagOf(i), fmt(st.values[i]))
      if (cw >= 18) fitText(ctx, String(i), x0 + (i + 0.5) * cw, area.y + 6, cw, fgMute(), mono, [11])
    }
    const levels = Math.floor(Math.log2(n)) + 1
    const ty = area.y + 14 + ah + 16
    const th = area.h - (ty - area.y)
    if (th < 30) return
    const r = Math.max(3, Math.min(15, area.w / (2 ** (levels - 1) * 2.4), th / (levels * 3)))
    const at = (i) => {
      const d = Math.floor(Math.log2(i + 1))
      const idx = i + 1 - 2 ** d
      return { x: area.x + ((idx + 0.5) / 2 ** d) * area.w, y: ty + r + (levels === 1 ? 0 : (d / (levels - 1)) * (th - 2 * r - 4)) }
    }
    edgeStroke(ctx, null)
    for (let i = 1; i < n; i++) {
      const a = at((i - 1) >> 1), b = at(i)
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
    for (let i = 0; i < n; i++) { const p = at(i); drawNode(ctx, p.x, p.y, r, tagOf(i), fmt(st.values[i])) }
  },
}
