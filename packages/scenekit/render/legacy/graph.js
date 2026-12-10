// graph: 노드와 간선. 배치는 기록 전체를 적용한 최종 그래프로 한 번 계산해 프레임 사이에 자리가 움직이지 않는다.
// 노드 12개 이하는 원형, 그보다 많으면 첫 노드에서의 BFS 깊이별 세로 열.

import { drawNode, edgeStroke, fitText, titleBox, mono, fmt, fg, fgMute } from '../style.js'
import { keyOf } from '../../trace/state.js'

function layout(decl, st) {
  const keys = [...st.nodes.keys()]
  const pos = new Map()
  const n = keys.length
  if (n <= 12) {
    keys.forEach((k, i) => {
      const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2
      pos.set(k, { x: n === 1 ? 0.5 : 0.5 + 0.5 * Math.cos(a), y: n === 1 ? 0.5 : 0.5 + 0.5 * Math.sin(a) })
    })
    return { pos }
  }
  const adj = new Map(keys.map((k) => [k, []]))
  for (const e of st.edges.values()) {
    const a = keyOf(e.u), b = keyOf(e.v)
    adj.get(a)?.push(b)
    adj.get(b)?.push(a)
  }
  const depth = new Map()
  const layers = []
  for (const start of keys) {
    if (depth.has(start)) continue
    const base = layers.length
    depth.set(start, base)
    const q = [start]
    while (q.length) {
      const k = q.shift()
      const d = depth.get(k)
      ;(layers[d] ||= []).push(k)
      for (const nb of adj.get(k)) if (!depth.has(nb)) { depth.set(nb, d + 1); q.push(nb) }
    }
  }
  layers.forEach((layer, li) => {
    layer.forEach((k, i) => pos.set(k, {
      x: layers.length === 1 ? 0.5 : li / (layers.length - 1),
      y: layer.length === 1 ? 0.5 : i / (layer.length - 1),
    }))
  })
  return { pos }
}

function nodeTag(st, k, n) {
  if (n.tag) return n.tag
  if (st.current !== null && keyOf(st.current) === k) return 'active'
  return st.visited.has(k) ? 'done' : null
}

export default {
  type: 'graph',
  weight: 3,
  main: true,
  layout,
  draw(ctx, box, decl, st, info) {
    const area = titleBox(ctx, box, decl)
    const pos = info.layout.pos
    const total = Math.max(1, pos.size)
    const r = Math.max(4, Math.min(18, Math.min(area.w, area.h) / (2 * Math.sqrt(total) + 2)))
    const pad = r + 14
    const at = (k) => {
      const p = pos.get(k) || { x: 0.5, y: 0.5 }
      return { x: area.x + pad + p.x * Math.max(0, area.w - 2 * pad), y: area.y + pad + p.y * Math.max(0, area.h - 2 * pad) }
    }
    for (const e of st.edges.values()) {
      const a = at(keyOf(e.u)), b = at(keyOf(e.v))
      edgeStroke(ctx, e.tag)
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
      ctx.setLineDash([])
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1
      if (decl.directed && len > 2 * r) {
        const ux = dx / len, uy = dy / len
        const tx = b.x - ux * r, ty = b.y - uy * r
        ctx.fillStyle = ctx.strokeStyle
        ctx.beginPath()
        ctx.moveTo(tx, ty)
        ctx.lineTo(tx - ux * 8 - uy * 4, ty - uy * 8 + ux * 4)
        ctx.lineTo(tx - ux * 8 + uy * 4, ty - uy * 8 - ux * 4)
        ctx.closePath(); ctx.fill()
      }
      if (e.w !== null && len > 3 * r) fitText(ctx, fmt(e.w), (a.x + b.x) / 2 - (dy / len) * 9, (a.y + b.y) / 2 + (dx / len) * 9, 40, fgMute(), mono, [11])
    }
    for (const [k, n] of st.nodes) {
      const p = at(k)
      drawNode(ctx, p.x, p.y, r, nodeTag(st, k, n), fmt(n.label !== null ? n.label : n.id))
      if (st.dist.has(k)) fitText(ctx, fmt(st.dist.get(k)), p.x, p.y - r - 8, 48, fg(), mono, [11])
    }
  },
}
