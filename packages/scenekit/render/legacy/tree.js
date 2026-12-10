// tree: 재귀 호출 트리, 세그먼트 트리 등. 배치는 최종 트리로 한 번 계산한다(잎 순서대로 x, 부모는 자식들 가운데).
// tag 가 없는 노드: 호출 스택 맨 위는 active, 스택에 있으면 candidate, exit 했으면 done.

import { drawNode, edgeStroke, fitText, titleBox, mono, fmt, fg } from '../style.js'

function layout(decl, st) {
  const kids = new Map()
  const roots = []
  for (const k of st.order) {
    const n = st.nodes.get(k)
    if (n.parent !== null && st.nodes.has(n.parent)) {
      if (!kids.has(n.parent)) kids.set(n.parent, [])
      kids.get(n.parent).push(k)
    } else roots.push(k)
  }
  const pos = new Map()
  let leaf = 0, maxDepth = 0
  const place = (k, d) => {
    maxDepth = Math.max(maxDepth, d)
    const cs = kids.get(k) || []
    if (!cs.length) { pos.set(k, { x: leaf++, d }); return }
    for (const c of cs) place(c, d + 1)
    pos.set(k, { x: (pos.get(cs[0]).x + pos.get(cs[cs.length - 1]).x) / 2, d })
  }
  for (const r of roots) place(r, 0)
  return { pos, leaves: Math.max(1, leaf), depth: maxDepth }
}

function nodeTag(st, k, n) {
  if (n.tag) return n.tag
  const top = st.callStack.length - 1
  if (top >= 0 && st.callStack[top] === k) return 'active'
  if (st.callStack.includes(k)) return 'candidate'
  return n.exited ? 'done' : null
}

export default {
  type: 'tree',
  weight: 3,
  main: true,
  layout,
  draw(ctx, box, decl, st, info) {
    const area = titleBox(ctx, box, decl)
    const { pos, leaves, depth } = info.layout
    const r = Math.max(3, Math.min(16, area.w / (leaves * 2.4), area.h / ((depth + 1) * 3.2)))
    const padX = r + 4, padY = r + 4
    const at = (k) => {
      const p = pos.get(k) || { x: 0, d: 0 }
      return {
        x: area.x + padX + (leaves === 1 ? 0.5 : p.x / (leaves - 1)) * Math.max(0, area.w - 2 * padX),
        y: area.y + padY + (depth === 0 ? 0 : p.d / depth) * Math.max(0, area.h - 2 * padY - 14),
      }
    }
    edgeStroke(ctx, null)
    for (const [k, n] of st.nodes) {
      if (n.parent === null || !st.nodes.has(n.parent)) continue
      const a = at(n.parent), b = at(k)
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
    for (const [k, n] of st.nodes) {
      const p = at(k)
      drawNode(ctx, p.x, p.y, r, nodeTag(st, k, n), fmt(n.label !== null ? n.label : n.id))
      if (n.value !== null && r >= 6) fitText(ctx, fmt(n.value), p.x, p.y + r + 8, Math.max(2 * r + 8, 32), fg(), mono, [11])
    }
  },
}
