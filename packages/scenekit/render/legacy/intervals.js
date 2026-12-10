// intervals: 수직선 위 구간. 범위는 shape.min/max, 없으면 최종 상태의 구간과 sweep 위치에서 정한다.
// 구간은 id 순서대로 겹치지 않는 줄에 배치하고, sweep(x) 는 세로선으로 그린다.

import { drawCell, titleBox, fitText, mono, fmt, fgMute, line2, stColor } from '../style.js'
import { keyOf } from '../../trace/state.js'

const BAR = 16, GAP = 6, AXIS = 22

function layout(decl, st) {
  let lo = decl.min, hi = decl.max
  const items = [...st.items.values()]
  if (lo === undefined) lo = Math.min(...items.map((it) => Math.min(it.s, it.e)), st.sweep ?? Infinity)
  if (hi === undefined) hi = Math.max(...items.map((it) => Math.max(it.s, it.e)), st.sweep ?? -Infinity)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1 }
  if (lo === hi) { lo -= 1; hi += 1 }
  const laneEnds = []
  const lane = new Map()
  for (const it of items) {
    const s = Math.min(it.s, it.e), e = Math.max(it.s, it.e)
    let l = laneEnds.findIndex((end) => end < s)
    if (l < 0) { l = laneEnds.length; laneEnds.push(e) } else laneEnds[l] = e
    lane.set(keyOf(it.id), l)
  }
  return { lo, hi, lane, lanes: Math.max(1, laneEnds.length) }
}

export default {
  type: 'intervals',
  weight: 2,
  main: true,
  layout,
  draw(ctx, box, decl, st, info) {
    const area = titleBox(ctx, box, decl)
    const { lo, hi, lane, lanes } = info.layout
    const pad = 12
    const X = (v) => area.x + pad + ((v - lo) / (hi - lo)) * Math.max(0, area.w - 2 * pad)
    const bh = Math.max(4, Math.min(BAR, (area.h - AXIS) / lanes - GAP))
    for (const [k, it] of st.items) {
      const l = lane.get(k) ?? 0
      const x1 = X(Math.min(it.s, it.e)), x2 = X(Math.max(it.s, it.e))
      const y = area.y + l * (bh + GAP)
      drawCell(ctx, x1, y, Math.max(2, x2 - x1), bh, it.tag, fmt(it.id))
    }
    const axisY = area.y + area.h - AXIS + 4
    ctx.strokeStyle = line2(); ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(X(lo), axisY); ctx.lineTo(X(hi), axisY); ctx.stroke()
    for (let t = 0; t <= 4; t++) {
      const v = lo + ((hi - lo) * t) / 4
      ctx.beginPath(); ctx.moveTo(X(v), axisY); ctx.lineTo(X(v), axisY + 4); ctx.stroke()
      fitText(ctx, fmt(v), X(v), axisY + 12, 60, fgMute(), mono, [11])
    }
    if (st.sweep !== null) {
      ctx.strokeStyle = stColor('compare'); ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(X(st.sweep), area.y); ctx.lineTo(X(st.sweep), axisY); ctx.stroke()
    }
  },
}
