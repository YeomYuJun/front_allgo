// stack: 세로 스택. 바닥이 아래, 맨 위 칸에 top 표시. 넘치면 위쪽 원소만 그리고 +N

import { drawCell, titleBox, leftText, moreText, mono, fmt, fgMute } from '../style.js'

const ROW = 26

export default {
  type: 'stack',
  weight: 1.6,
  main: false,
  draw(ctx, box, decl, st) {
    const area = titleBox(ctx, box, decl)
    const w = Math.min(area.w - 40, 180)
    const fit = Math.max(0, Math.floor((area.h - 18) / ROW))
    const items = st.items
    const shown = Math.min(items.length, fit)
    const hidden = items.length - shown
    const x = area.x
    const bottom = area.y + area.h - (hidden ? 18 : 0)
    for (let s = 0; s < shown; s++) {
      const i = items.length - shown + s
      const y = bottom - (s + 1) * ROW
      drawCell(ctx, x, y + 1, w, ROW - 2, null, fmt(items[i]))
      if (i === items.length - 1) leftText(ctx, 'top', x + w + 6, y + ROW / 2, 40, fgMute(), mono(11))
    }
    if (hidden) moreText(ctx, hidden, x, bottom + 9)
  },
}
