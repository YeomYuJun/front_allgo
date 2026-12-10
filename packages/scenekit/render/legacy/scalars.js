// scalars: 변수 감시 패널. 이름 = 값 행. 현재 프레임(head-1)에서 바뀐 값은 compare 색

import { titleBox, leftText, moreText, mono, fmt, fg, fgDim, stColor } from '../style.js'

const ROW = 22

export default {
  type: 'scalars',
  weight: 1.2,
  main: false,
  draw(ctx, box, decl, st, info) {
    const area = titleBox(ctx, box, decl)
    const vars = [...st.vars.values()]
    const fit = Math.max(0, Math.floor((area.h - 14) / ROW))
    const shown = Math.min(vars.length, fit)
    const nw = Math.min(140, Math.round(area.w * 0.4))
    for (let i = 0; i < shown; i++) {
      const v = vars[i]
      const cy = area.y + i * ROW + ROW / 2
      leftText(ctx, String(v.name), area.x, cy, nw - 8, fgDim(), mono(12))
      leftText(ctx, fmt(v.value), area.x + nw, cy, area.w - nw, v.at === info.k - 1 ? stColor('compare') : fg(), mono(13))
    }
    moreText(ctx, vars.length - shown, area.x, area.y + shown * ROW + 7)
  },
}
