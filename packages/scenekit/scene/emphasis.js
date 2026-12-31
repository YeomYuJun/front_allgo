// 프레임 강조. 직전 프레임의 장면과 지금 장면을 key 로 비교해 값이 바뀐 노드에 recent 를 붙인다.
// 격자와 배열은 바뀐 칸의 행·열 머리(색인 글자)도 recent 로 하고, 격자는 그 행과 열에 옅은 띠를 깐다.
// 그래프는 값이 바뀐 노드와 현재 노드를 잇는 간선을 accent 색 굵은 선으로 바꾼다.
// 구성 요소와 기록 방식에 상관없이 장면 노드만 보고 정한다.

// 한 프레임에서 이보다 많은 값이 바뀌면 초기화 같은 일괄 변경으로 보고 강조하지 않는다
export const MAX_RECENT = 6
export const MAX_RECENT_RATIO = 0.35
// 격자 하나에서 띠를 까는 바뀐 칸 수의 상한
const MAX_BANDS = 2

const isValueNode = (n) => !!n.src && (n.kind === 'rect' || n.kind === 'circle' || n.kind === 'text')

/* 직전 장면에 없었거나 글자가 달라졌거나 새 표시(tag)가 붙은 값 노드의 key 집합. 일괄 변경이면 빈 집합.
   같은 값을 다시 쓴 칸(0 위에 0)도 그 단계에 표시를 받으면 바뀐 칸으로 본다 */
export function changedKeys(prev, cur) {
  const before = new Map(prev.map((n) => [n.key, n]))
  const values = cur.filter(isValueNode)
  const out = new Set()
  for (const n of values) {
    const a = before.get(n.key)
    const text = n.text ?? ''
    if (!a ? text !== '' : (a.text ?? '') !== text || (!!n.tag && a.tag !== n.tag)) out.add(n.key)
  }
  if (out.size > Math.max(MAX_RECENT, values.length * MAX_RECENT_RATIO)) return new Set()
  return out
}

// 근거 칸마다 화살표를 긋는 칸 수의 상한. 이보다 많으면 칸들을 한 테두리로 묶고 화살표 하나만 긋는다
const WHY_ARROWS = 3
// 근거 화살표를 받는 바뀐 칸 수의 상한
const WHY_TARGETS = 2

// 노드의 가운데 [x, y], 가운데에서 가장자리까지의 길이, 떠오른 높이
const centerOf = (n) => (n.kind === 'rect' ? [n.x + n.w / 2, n.y + n.h / 2, Math.min(n.w, n.h) / 2, n.lift || 0] : [n.cx ?? n.x, n.cy ?? n.y, n.r ?? 8, n.lift || 0])
const lineNo = (key) => key.slice(0, key.indexOf(':'))

/*
 * 프레임의 근거 칸(from: { 기록 이름: [색인 경로, ...] })을 장면에 입힌다. decorate 를 거친 장면(바뀐 칸에 recent)을 받는다.
 * 근거 칸에는 강조 색 점선 테두리와 옅은 채움을 얹고(표시 tag 의 색과 겹치지 않게 점선으로 그린다), 바뀐 칸(2개까지)으로 화살표를 긋는다. 근거 칸이 한 줄에 3개를 넘으면 한 테두리로 묶어 화살표 하나만 긋는다.
 * 다른 구성 줄로 가는 화살표에는 span: true 를 붙인다(줄마다 판이 따로인 3차원 무대는 그 화살표를 그리지 않는다).
 */
export function applyWhy(scene, from) {
  if (!from || typeof from !== 'object') return scene
  const want = new Map(Object.entries(from).map(([name, list]) => [name, new Set((Array.isArray(list) ? list : []).map((p) => (Array.isArray(p) ? p : [p]).join(',')))]))
  const isCell = (n) => !!n.src && (n.kind === 'rect' || n.kind === 'circle') && typeof n.src.name === 'string' && n.src.at !== undefined && n.src.at !== null
  const atKey = (n) => (Array.isArray(n.src.at) ? n.src.at.join(',') : String(n.src.at))
  const sources = scene.filter((n) => isCell(n) && want.has(n.src.name) && want.get(n.src.name).has(atKey(n)) && !n.sheet)
  if (!sources.length) return scene
  const targets = scene.filter((n) => isCell(n) && n.recent).slice(0, WHY_TARGETS)
  const out = scene.slice()
  const byLine = new Map()
  for (const s of sources) {
    const line = lineNo(s.key)
    if (!byLine.has(line)) byLine.set(line, [])
    byLine.get(line).push(s)
    if (s.kind === 'rect') {
      const mark = { key: `${line}:whycell:${atKey(s)}`, kind: 'rect', x: s.x, y: s.y, w: s.w, h: s.h, fill: 'accent', opacity: 0.12, z: 0.7 }
      const ring = { key: `${line}:whyring:${atKey(s)}`, kind: 'rect', x: s.x - 1, y: s.y - 1, w: s.w + 2, h: s.h + 2, stroke: 'accent', size: 2, dash: true, z: 1.2 }
      if (s.lift) { mark.lift = s.lift + 0.25; ring.lift = s.lift + 0.5 }
      out.push(mark, ring)
    }
  }
  const arrow = (key, a, b, cross) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (d < 1) return
    const ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d
    const ca = Math.min(a[2] * 0.6, d / 3), cb = Math.min(b[2] * 0.9, d / 3)
    const node = { key, kind: 'arrow', x1: a[0] + ux * ca, y1: a[1] + uy * ca, x2: b[0] - ux * cb, y2: b[1] - uy * cb, stroke: 'accent', size: 1.75, z: 3.5 }
    if (cross) node.span = true
    // 떠오른 칸 사이의 화살표는 두 끝의 높이 위에 둔다(3차원 무대에서 칸에 가리지 않게)
    if (a[3] > 0 || b[3] > 0) { node.lift1 = a[3] + 1; node.lift2 = b[3] + 1 }
    out.push(node)
  }
  for (const [line, list] of byLine) {
    let starts = list.map((s) => ({ id: atKey(s), key: s.key, c: centerOf(s) }))
    if (list.length > WHY_ARROWS) {
      const rects = list.filter((s) => s.kind === 'rect')
      if (!rects.length) continue
      const x0 = Math.min(...rects.map((n) => n.x)), x1 = Math.max(...rects.map((n) => n.x + n.w))
      const y0 = Math.min(...rects.map((n) => n.y)), y1 = Math.max(...rects.map((n) => n.y + n.h))
      out.push({ key: `${line}:whybox:0`, kind: 'path', points: [[x0 - 2, y0 - 2], [x1 + 2, y0 - 2], [x1 + 2, y1 + 2], [x0 - 2, y1 + 2]], closed: true, stroke: 'accent', size: 2, dash: true, z: 2.5 })
      starts = [{ id: 'box', c: [(x0 + x1) / 2, (y0 + y1) / 2, Math.min(x1 - x0, y1 - y0) / 2, Math.max(...rects.map((n) => n.lift || 0))] }]
    }
    targets.forEach((t, j) => {
      const tl = lineNo(t.key)
      for (const s of starts) if (s.key !== t.key) arrow(`${tl}:whyarrow:${line}.${s.id}>${j}`, s.c, centerOf(t), tl !== line)
    })
  }
  return out
}

/* key '<줄>:<역할>:<색인>' 을 나눈다 */
function splitKey(key) {
  const a = key.indexOf(':'), b = key.indexOf(':', a + 1)
  return a < 0 || b < 0 ? null : { line: key.slice(0, a), role: key.slice(a + 1, b), idx: key.slice(b + 1) }
}

/*
 * 장면에 강조를 입힌 새 노드 배열. changed 는 changedKeys 의 결과.
 * 바뀐 노드는 recent: true. 격자 칸 'r,c' 는 머리 글자 row:r, col:c 를, 배열 칸 i 는 idx:i 를 recent 로 한다.
 */
export function decorate(scene, changed) {
  if (!changed.size) return scene
  const heads = new Set()
  const cellsByLine = new Map()
  for (const key of changed) {
    const k = splitKey(key)
    if (!k || k.role !== 'cell') continue
    const rc = k.idx.split(',')
    if (rc.length === 2) {
      heads.add(`${k.line}:row:${rc[0]}`)
      heads.add(`${k.line}:col:${rc[1]}`)
      if (!cellsByLine.has(k.line)) cellsByLine.set(k.line, [])
      cellsByLine.get(k.line).push({ r: rc[0], c: rc[1] })
    } else heads.add(`${k.line}:idx:${k.idx}`)
  }
  // 그래프: 값이나 옆 글자가 바뀐 노드와 현재(active) 노드를 잇는 간선을 강조한다(거리 갱신에 쓴 간선)
  const edges = new Set()
  for (const key of changed) {
    const k = splitKey(key)
    if (!k || (k.role !== 'node' && k.role !== 'label')) continue
    for (const a of scene) {
      if (a.tag !== 'active' || (a.kind !== 'circle' && a.kind !== 'ball')) continue
      const ak = splitKey(a.key)
      if (!ak || ak.line !== k.line || ak.role !== 'node' || ak.idx === k.idx) continue
      edges.add(`${k.line}:edge:${ak.idx}-${k.idx}`)
      edges.add(`${k.line}:edge:${k.idx}-${ak.idx}`)
    }
  }
  const out = scene.map((n) => {
    if (edges.has(n.key) && (n.kind === 'line' || n.kind === 'arrow')) return { ...n, recent: true, stroke: 'accent', size: (n.size || 1.5) + 1.5, dash: false }
    return changed.has(n.key) || heads.has(n.key) ? { ...n, recent: true } : n
  })

  // 격자의 행·열 띠. 같은 줄의 칸 노드에서 격자 범위를 읽는다
  for (const [line, cells] of cellsByLine) {
    if (cells.length > MAX_BANDS) continue
    const all = scene.filter((n) => n.kind === 'rect' && n.key.startsWith(`${line}:cell:`))
    if (!all.length) continue
    const x0 = Math.min(...all.map((n) => n.x)), x1 = Math.max(...all.map((n) => n.x + n.w))
    const y0 = Math.min(...all.map((n) => n.y)), y1 = Math.max(...all.map((n) => n.y + n.h))
    // 같은 행이나 열에서 두 칸이 바뀌면 띠는 한 번만 깐다(같은 key 의 노드가 둘 생기지 않게)
    const laid = new Set()
    for (const { r, c } of cells) {
      const at = all.find((n) => n.key === `${line}:cell:${r},${c}`)
      if (!at) continue
      if (!laid.has(`r${r}`)) out.push({ key: `${line}:band:r${r}`, kind: 'rect', x: x0, y: at.y, w: x1 - x0, h: at.h, fill: 'accent', opacity: 0.14, z: 0.5 })
      if (!laid.has(`c${c}`)) out.push({ key: `${line}:band:c${c}`, kind: 'rect', x: at.x, y: y0, w: at.w, h: y1 - y0, fill: 'accent', opacity: 0.14, z: 0.5 })
      laid.add(`r${r}`); laid.add(`c${c}`)
    }
  }
  return out
}
