// queue: 가로 큐·덱. 왼쪽이 front. 넘치면 앞쪽 원소만 그리고 +N

import { drawCell, titleBox, fitText, moreText, mono, fmt, fgMute } from '../style.js'

const CW = 44

export default {
  type: 'queue',
  weight: 1,
  main: false,
  draw(ctx, box, decl, st) {
    const area = titleBox(ctx, box, decl)
    const h = Math.max(4, Math.min(32, area.h - 16))
    const fit = Math.max(0, Math.floor((area.w - 36) / CW))
    const items = st.items
    const shown = Math.min(items.length, fit)
    const y = area.y
    for (let i = 0; i < shown; i++) drawCell(ctx, area.x + i * CW, y, CW - 2, h, null, fmt(items[i]))
    if (shown) {
      fitText(ctx, 'front', area.x + CW / 2, y + h + 8, CW, fgMute(), mono, [11])
      if (shown === items.length && shown > 1) fitText(ctx, 'back', area.x + (shown - 0.5) * CW, y + h + 8, CW, fgMute(), mono, [11])
    }
    moreText(ctx, items.length - shown, area.x + shown * CW + 4, y + h / 2)
  },
}
