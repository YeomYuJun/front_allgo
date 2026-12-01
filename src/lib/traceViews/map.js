// map: 키-값 표. 집합은 값 칸이 빈 map. 없는 키에 붙은 tag(조회 실패 등)는 값 '-' 인 행으로 보인다

import { drawCell, titleBox, moreText, fmt } from './style.js'

const ROW = 24

export default {
  type: 'map',
  weight: 1.6,
  main: false,
  draw(ctx, box, decl, st) {
    const area = titleBox(ctx, box, decl)
    const rows = []
    for (const [k, e] of st.entries) rows.push({ key: e.key, value: fmt(e.value), tag: st.tags.get(k)?.tag ?? null })
    for (const [k, t] of st.tags) if (!st.entries.has(k)) rows.push({ key: t.key, value: '-', tag: t.tag })
    const fit = Math.max(0, Math.floor((area.h - 16) / ROW))
    const shown = Math.min(rows.length, fit)
    const w = Math.min(area.w, 320)
    const kw = Math.round(w * 0.42)
    for (let i = 0; i < shown; i++) {
      const y = area.y + i * ROW
      drawCell(ctx, area.x, y, kw - 1, ROW - 2, rows[i].tag, fmt(rows[i].key))
      drawCell(ctx, area.x + kw, y, w - kw, ROW - 2, rows[i].tag, rows[i].value)
    }
    moreText(ctx, rows.length - shown, area.x, area.y + shown * ROW + 8)
  },
}
