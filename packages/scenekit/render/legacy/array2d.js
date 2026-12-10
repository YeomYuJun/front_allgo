// array2d: 격자. DP 표와 지도. 행·열 머리는 칸이 충분히 클 때만. 벽은 shape.wall 과 같은 값의 칸

import { drawCell, drawWall, fitText, titleBox, mono, fmt, fgMute } from '../style.js'

export default {
  type: 'array2d',
  weight: 3,
  main: true,
  draw(ctx, box, decl, st) {
    const area = titleBox(ctx, box, decl)
    const { rows, cols } = decl
    if (!rows || !cols) return
    let cell = Math.min(40, area.w / cols, area.h / rows)
    const hdr = cell >= 16 ? 18 : 0
    if (hdr) cell = Math.min(40, (area.w - hdr) / cols, (area.h - hdr) / rows)
    const gw = cell * cols
    const x0 = area.x + hdr + Math.max(0, (area.w - hdr - gw) / 2)
    const y0 = area.y + hdr
    const gap = cell >= 6 ? 1 : 0
    const hasWall = decl.wall !== undefined
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c
        const x = x0 + c * cell, y = y0 + r * cell
        const v = st.values[i]
        if (hasWall && v === decl.wall && !st.tags[i]) drawWall(ctx, x, y, cell - gap, cell - gap)
        else drawCell(ctx, x, y, cell - gap, cell - gap, st.tags[i], hasWall && v === decl.wall ? '' : fmt(v))
      }
    }
    if (hdr) {
      const step = Math.ceil(22 / cell)
      for (let c = 0; c < cols; c += step) fitText(ctx, String(c), x0 + (c + 0.5) * cell, area.y + hdr / 2, cell * step, fgMute(), mono, [11])
      for (let r = 0; r < rows; r += step) fitText(ctx, String(r), x0 - hdr / 2, y0 + (r + 0.5) * cell, hdr, fgMute(), mono, [11])
    }
  },
}
