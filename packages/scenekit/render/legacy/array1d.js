// array1d: 가로 칸 배열. 위에 인덱스, 아래에 포인터 이름

import { drawCell, fitText, titleBox, mono, fmt, fgMute, stColor } from '../style.js'
import { sortPointerNames } from '../../scene/layoutRules.js'

const PTR_H = 16

export default {
  type: 'array1d',
  weight: 1,
  main: false,
  draw(ctx, box, decl, st) {
    const area = titleBox(ctx, box, decl)
    // 크기를 생략하고 sync 로 정하지 않은 뷰는 칸이 없다
    const n = decl.size || 0
    if (!n) return
    const ptrNames = sortPointerNames(Object.keys(st.pointers))
    const byAt = new Map()
    for (const name of ptrNames) {
      const at = st.pointers[name]
      if (!byAt.has(at)) byAt.set(at, [])
      byAt.get(at).push(name)
    }
    const ptrRows = Math.max(0, ...[...byAt.values()].map((l) => l.length))
    const cw = Math.min(48, area.w / n)
    const idxH = cw >= 18 ? 16 : 0
    const ch = Math.max(4, Math.min(40, Math.max(cw, 12), area.h - idxH - ptrRows * PTR_H))
    const x0 = area.x + (area.w - cw * n) / 2
    const y0 = area.y + idxH
    const gap = cw >= 6 ? 1 : 0
    for (let i = 0; i < n; i++) {
      const x = x0 + i * cw
      drawCell(ctx, x, y0, cw - gap, ch, st.tags[i], fmt(st.values[i]))
      if (idxH && (cw >= 26 || i % Math.ceil(26 / cw) === 0)) fitText(ctx, String(i), x + cw / 2, area.y + 8, cw, fgMute(), mono, [11])
    }
    for (const [at, names] of byAt) {
      const cx = x0 + (at + 0.5) * cw
      const ty = y0 + ch + 2
      ctx.fillStyle = stColor('compare')
      ctx.beginPath()
      ctx.moveTo(cx, ty); ctx.lineTo(cx - 4, ty + 5); ctx.lineTo(cx + 4, ty + 5); ctx.closePath()
      ctx.fill()
      names.forEach((name, r) => fitText(ctx, name, cx, ty + 12 + r * PTR_H, Math.max(cw, 40), stColor('compare'), mono, [11]))
    }
  },
}
