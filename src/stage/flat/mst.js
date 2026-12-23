// Kruskal and Prim 의 정면 그림. 한쪽에 그래프, 다른 쪽에 Union-Find 의 parent 포레스트(Prim 이면 트리에서 나가는 간선의 목록)를 그린다.
// 무대가 넓으면 좌우로, 좁으면 위아래로 나눈다.
import { colorsOf } from '../../lib/palette.js'
import { nameOf } from '../../lib/graphLab.js'
import { layoutForest } from '../../lib/mstLab.js'
import { fg, fgMute, stColor } from '../../lib/theme.js'
import { textRoom } from './cells.js'
import { paintGraph, paintNode } from './graph.js'

const FONT = 'Pretendard, sans-serif'
const HEAD = 28 // 오른쪽 자리의 제목이 쓰는 높이
const LEVEL = 64 // 포레스트의 한 층이 쓰는 가장 큰 높이
const ROW = 26 // 간선 목록의 한 줄

/* 그래프의 자리와 오른쪽(좁으면 아래) 자리 */
export function fitMst(w, h) {
  const [top, bottom, side] = textRoom(w), wide = w - side * 2, tall = h - top - bottom
  if (w < 800) {
    const g = Math.round(tall * 0.56)
    return { graph: { x: side, y: top, w: wide, h: g }, panel: { x: side + 8, y: top + g + 8, w: wide - 16, h: tall - g - 8 } }
  }
  const g = Math.round(wide * 0.58)
  return { graph: { x: side, y: top, w: g, h: tall }, panel: { x: side + g + 24, y: top, w: wide - g - 24, h: tall } }
}

function title(c, rect, text) {
  c.font = `500 13px ${FONT}`
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  c.fillStyle = fgMute()
  c.fillText(text, rect.x, rect.y + 10)
}

/* spots 는 노드마다 지금 놓인 [가로 0~1, 깊이]. 없거나 수가 다르면 parent 로 계산한 자리를 쓴다 */
function paintForest(c, rect, view, spots, acc) {
  const { parent, pathA, pathB, joined, same } = view, layout = layoutForest(parent)
  const pos = spots?.length === parent.length ? spots : layout.at
  const r = rect.w / Math.max(1, layout.wide) >= 36 ? 14 : 11
  const top = rect.y + HEAD + r, room = rect.h - HEAD - r * 2 - 4
  const step = Math.max(r * 2 + 4, Math.min(LEVEL, room / Math.max(1, layout.deep)))
  const xy = (i) => [rect.x + r + pos[i][0] * (rect.w - r * 2), top + pos[i][1] * step]
  // find 가 따라간 링크는 경로에서 대표가 아닌 노드의 것이다
  const walked = new Set([...pathA.slice(0, -1), ...pathB.slice(0, -1)])
  const roots = new Set([pathA.at(-1), pathB.at(-1)].filter((v) => v !== undefined))

  title(c, rect, 'Union-Find parent')
  c.lineCap = 'round'
  parent.forEach((p, i) => {
    if (p === i) return
    const [x0, y0] = xy(i), [x1, y1] = xy(p), fresh = joined?.[0] === i
    c.beginPath()
    c.moveTo(x0, y0)
    c.lineTo(x1, y1)
    c.strokeStyle = fresh ? acc : walked.has(i) ? fg() : fgMute()
    c.lineWidth = fresh || walked.has(i) ? 3 : 1.5
    c.stroke()
  })
  parent.forEach((_, i) => {
    const state = joined?.includes(i) ? 'path' : same === i ? 'reject' : roots.has(i) ? 'compare' : walked.has(i) ? 'active' : 'idle'
    paintNode(c, ...xy(i), r, i, state, acc)
  })
}

/* 고른 간선이 맨 위에 오는 가벼운 순의 목록 */
function paintCandidates(c, rect, list) {
  title(c, rect, '트리에서 나가는 간선')
  const fits = Math.max(1, Math.floor((rect.h - HEAD) / ROW)), rows = list.length > fits ? list.slice(0, fits - 1) : list
  c.textBaseline = 'middle'
  rows.forEach((e, i) => {
    const y = rect.y + HEAD + i * ROW + ROW / 2
    c.font = `${e.chosen ? 600 : 500} 14px ${FONT}`
    c.fillStyle = e.chosen ? fg() : stColor('candidate')
    c.textAlign = 'left'
    c.fillText(`${nameOf(e.u)} - ${nameOf(e.v)}`, rect.x, y)
    c.textAlign = 'right'
    c.fillText(String(e.w), rect.x + Math.min(rect.w, 160), y)
  })
  if (rows.length === list.length) return
  c.font = `500 13px ${FONT}`
  c.textAlign = 'left'
  c.fillStyle = fgMute()
  c.fillText(`외 ${list.length - rows.length}개`, rect.x, rect.y + HEAD + rows.length * ROW + ROW / 2)
}

/**
 * @param {object} lab  createMstLab 이 돌려준 것
 * @param {object} marks  edit 는 편집기의 표시(createGraphEditor 의 marks()), spots 는 포레스트 노드의 지금 자리
 * @returns {object} 그래프의 자리(fitGraph). 포인터가 가리키는 노드와 간선을 찾는 데 쓴다
 */
export function paintMst(c, w, h, lab, { edit, spots } = {}) {
  const { acc } = colorsOf('mst'), rects = fitMst(w, h), view = lab.view()
  const at = paintGraph(c, rects.graph, lab.graph, { nodes: view.nodes, edges: view.edges, acc, ...edit })
  if (view.algo === 'kruskal') paintForest(c, rects.panel, view, spots, acc)
  else paintCandidates(c, rects.panel, view.candidates || [])
  return at
}
