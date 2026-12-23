// Bellman-Ford and Floyd-Warshall 의 정면 그림. 왼쪽에 그래프(stage/flat/graph.js), 오른쪽에 거리 표를 그린다.
// 표는 머리글을 포함해 (n + 1) x (n + 1) 칸이다. Bellman-Ford 는 행이 라운드, Floyd-Warshall 은 행이 출발 노드다.
import { colorsOf } from '../../lib/palette.js'
import { nameOf } from '../../lib/graphLab.js'
import { bg, cell, fg, fgMute, stColor } from '../../lib/theme.js'
import { seenTone, textRoom } from './cells.js'
import { paintGraph } from './graph.js'

const FRONT = 4.35 // 방금 고친 칸에 쓰는 seenTone 의 값. 이 칸의 숫자는 어두운 색으로 쓴다
const WIDEST = 56 // 표 한 칸의 가장 큰 변
const NARROW = 800 // 무대가 이보다 좁으면 그래프를 위에, 표를 아래에 놓는다
const CAPTION = 22 // 표 위의 설명 한 줄이 쓰는 높이
const FONT = "Pretendard, 'Archivo', sans-serif"

const show = (v) => (v === null || v === undefined ? '∞' : String(v))

/* 표의 자리. 칸의 변은 화면 화소에 맞춘다 */
function fitTable(n, w, h, dpr) {
  const [top, bottom, side] = textRoom(w), narrow = w < NARROW, wide = w - side * 2, tall = h - top - bottom
  const k = Math.max(1, Math.floor((narrow ? Math.min(WIDEST, wide / (n + 1), (tall * 0.48 - CAPTION) / (n + 1)) : Math.min(WIDEST, (tall - CAPTION) / (n + 1), wide * 0.42 / (n + 1))) * dpr)) / dpr
  const snap = (v) => Math.round(v * dpr) / dpr, gap = Math.max(1, Math.round(k * 0.05 * dpr)) / dpr
  const x0 = snap(narrow ? (w - k * (n + 1)) / 2 : w - side - k * (n + 1)), y0 = snap(narrow ? top + tall - k * (n + 1) : top + CAPTION + (tall - CAPTION - k * (n + 1)) / 2)
  return {
    k, gap, x0, y0, narrow,
    graph: narrow ? { x: side, y: top, w: wide, h: Math.max(40, y0 - CAPTION - top - 8) } : { x: side, y: top, w: Math.max(40, x0 - side - 32), h: tall },
    left: (col) => x0 + col * k,
    up: (row) => y0 + row * k,
  }
}

function fill(c, t, row, col, color) {
  c.fillStyle = color
  c.fillRect(t.left(col), t.up(row), t.k - t.gap, t.k - t.gap)
}
function outline(c, t, row, col, color, width = 2) {
  c.strokeStyle = color
  c.lineWidth = width
  c.strokeRect(t.left(col) + width / 2, t.up(row) + width / 2, t.k - t.gap - width, t.k - t.gap - width)
}
function text(c, t, row, col, value, color, size) {
  c.font = `600 ${size}px ${FONT}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.fillText(value, t.left(col) + (t.k - t.gap) / 2, t.up(row) + (t.k - t.gap) / 2 + size * 0.06)
}
/* 값이 든 칸. tone 이 FRONT 면 방금 고친 칸이다 */
function value(c, t, row, col, v, tone, acc, size) {
  const none = v === null || v === undefined
  fill(c, t, row, col, none ? cell() : seenTone(acc, tone))
  text(c, t, row, col, show(v), none ? fgMute() : tone === FRONT ? bg() : fg(), size)
}
function caption(c, t, words) {
  c.font = `400 13px ${FONT}`
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  c.fillStyle = fgMute()
  c.fillText(words, t.left(0), t.y0 - 8)
}

function bellmanTable(c, t, n, edges, view, phase, acc, size) {
  const { rows, changed, now, still } = view, last = rows.length - 1, live = phase === 'run'
  caption(c, t, '행은 라운드, 열은 노드')
  for (let v = 0; v < n; v++) text(c, t, 0, v + 1, nameOf(v), now && (now.v === v || now.u === v) ? fg() : fgMute(), 13)
  for (let r = 0; r < n; r++) {
    text(c, t, r + 1, 0, String(r), r === last ? fg() : fgMute(), 13)
    for (let v = 0; v < n; v++) {
      if (r > last) { fill(c, t, r + 1, v + 1, cell()); continue }
      const tone = !changed[r].has(v) ? 0 : live && r === last ? FRONT : 1
      value(c, t, r + 1, v + 1, rows[r][v], tone, acc, size)
    }
  }
  // 확인 라운드에서 아직 줄어든 간선이 닿는 노드
  for (const i of still) outline(c, t, last + 1, edges[i].v + 1, stColor('reject'))
  if (!now || !live) return
  outline(c, t, last + 1, now.u + 1, stColor('compare'))
  outline(c, t, last + 1, now.v + 1, now.check && now.updated ? stColor('reject') : fg())
}

function floydTable(c, t, n, view, phase, negative, acc, size) {
  const { m, k, changed, now } = view, live = phase === 'run'
  caption(c, t, '행에서 열로 가는 거리')
  for (let i = 0; i < n; i++) {
    const on = live && i === k
    text(c, t, 0, i + 1, nameOf(i), on ? fg() : fgMute(), 13)
    text(c, t, i + 1, 0, nameOf(i), on ? fg() : fgMute(), 13)
    for (let j = 0; j < n; j++) {
      const tone = live && changed.has(i * n + j) ? FRONT : live && (i === k || j === k) ? 1 : 0
      value(c, t, i + 1, j + 1, m[i][j], tone, acc, size)
    }
  }
  // 자기 자신까지의 거리가 음수면 그 노드를 지나는 음수 사이클이 있다
  if (negative) for (let i = 0; i < n; i++) if (m[i][i] < 0) outline(c, t, i + 1, i + 1, stColor('reject'))
  if (!now || !live) return
  outline(c, t, now.i + 1, k + 1, stColor('compare'))
  outline(c, t, k + 1, now.j + 1, stColor('compare'))
  outline(c, t, now.i + 1, now.j + 1, fg())
}

/* 그래프에 얹는 표시. edges 는 기록을 만든 요청의 간선이다 */
function graphMarks(lab, t) {
  const { graph, algo, phase, view, result } = lab, { edges, source } = lab.asked
  const nodes = new Map(), lines = new Map(), notes = new Map(), live = phase === 'run'
  const keyOf = (i) => graph.key(edges[i].u, edges[i].v)
  if (algo === 'floyd') {
    if (live && view.k >= 0) nodes.set(view.k, 'active')
    if (live && view.now) { nodes.set(view.now.i, 'compare'); nodes.set(view.now.j, 'compare') }
    return { nodes, edges: lines, notes }
  }
  const { parent, now, still, rows } = view
  parent.forEach((u, v) => { if (u >= 0) lines.set(graph.key(u, v), 'path') })
  for (const i of [...still, ...result.cycle]) lines.set(keyOf(i), 'reject')
  nodes.set(source, 'path')
  if (live && now) {
    lines.set(keyOf(now.edge), now.check && now.updated ? 'reject' : now.updated ? 'path' : 'active')
    nodes.set(now.u, 'active')
    nodes.set(now.v, now.updated ? 'candidate' : 'compare')
  }
  // 좁은 무대에서는 거리 값을 표에서만 읽는다
  if (!t.narrow) rows.at(-1).forEach((d, v) => notes.set(v, show(d)))
  return { nodes, edges: lines, notes }
}

/**
 * @param {object} lab  lib/bellmanLab.js 의 createBellmanLab 이 돌려준 것
 * @param {object} edit  createGraphEditor 의 marks()
 * @returns {object} 그래프의 자리(fitGraph). 포인터의 자리를 찾는 데 쓴다
 */
export function paintBellman(c, w, h, dpr, lab, edit = {}) {
  const { acc } = colorsOf('bellman'), n = lab.asked.n, t = fitTable(n, w, h, dpr)
  const size = Math.max(13, Math.min(18, Math.round(t.k * 0.34)))
  if (lab.algo === 'bellman') bellmanTable(c, t, n, lab.asked.edges, lab.view, lab.phase, acc, size)
  else floydTable(c, t, n, lab.view, lab.phase, lab.result.negative, acc, size)
  return paintGraph(c, t.graph, lab.graph, { ...graphMarks(lab, t), acc, ...edit })
}
