// 세그먼트 트리를 정면에서 그린다. 노드는 자기가 맡은 구간의 폭만큼 가로로 놓이고, 맨 아랫줄이 배열이다.
// 질의에서 구간에 완전히 포함된 노드는 강조색 면, 일부만 겹친 노드는 청록 면, 겹치지 않는 노드는 빨간 테두리다.
import { colorsOf } from '../../lib/palette.js'
import { bg, cell, fg, fgMute, stColor, wall } from '../../lib/theme.js'
import { mix, seenTone, textRoom } from './cells.js'

const WIDEST = 72 // 배열 한 칸의 가장 큰 폭
const TALLEST = 44 // 노드와 배열 칸의 가장 큰 높이
const BOX = 0.78 // 한 층의 높이에서 노드가 차지하는 몫. 나머지는 층 사이의 틈이다
const APART = 0.35 // 트리와 배열 사이에 더 두는 틈(층 높이의 배수)
const LABEL = 20 // 배열 아래 칸 번호의 높이
const NUMBER_MIN = 22 // 칸이 이보다 좁으면 번호를 쓰지 않는다

export const depthOf = (id) => Math.floor(Math.log2(id))

/* 무대 w x h 에 원소 n 개의 배열과 nodes 의 트리를 놓는다. 좌표는 CSS px */
export function fitSegTree(w, h, dpr, n, nodes) {
  // 좁은 무대에서는 판독값 네 개와 두 줄짜리 상태 글이 아래 여백을 더 쓴다
  const [top, low, side] = textRoom(w), bottom = low + (w < 800 ? 28 : 0), snap = (v) => Math.round(v * dpr) / dpr
  const rows = nodes.length ? Math.max(...nodes.map((x) => depthOf(x.id))) + 1 : 0
  const labels = w >= 800
  const room = h - top - bottom - (labels ? LABEL : 0)
  const k = Math.max(1, Math.floor(Math.min(WIDEST, (w - side * 2) / n) * dpr)) / dpr
  const pitch = Math.min(TALLEST / BOX, room / (rows + (rows ? APART : 0) + BOX))
  const high = snap(Math.min(TALLEST, pitch * BOX)), gap = Math.max(1, Math.round(k * 0.05 * dpr)) / dpr
  const x0 = snap((w - k * n) / 2), y0 = snap(top + (room - (rows + (rows ? APART : 0)) * pitch - high) / 2)
  const arrayY = snap(y0 + (rows + (rows ? APART : 0)) * pitch)
  const col = (x) => Math.max(0, Math.min(n - 1, Math.floor((x - x0) / k)))

  return {
    k, high, gap, labels: labels && k >= NUMBER_MIN, size: Math.max(13, Math.min(18, Math.round(Math.min(k, high) * 0.42))),
    /* 노드의 자리 [x, y, 폭] */
    node: ({ id, lo, hi }) => [x0 + lo * k, snap(y0 + depthOf(id) * pitch), (hi - lo + 1) * k - gap],
    /* 배열 칸 i 의 자리 [x, y, 폭] */
    slot: (i) => [x0 + i * k, arrayY, k - gap],
    col,
    /* (x, y) 아래의 배열 칸. 배열 줄 밖이면 -1 */
    at: (x, y) => (x >= x0 && x < x0 + k * n && y >= arrayY - pitch * APART / 2 && y <= arrayY + high + LABEL ? col(x) : -1),
  }
}

/**
 * @param {object} at  fitSegTree 가 준 자리
 * @param {object} view  segTreeLab 의 view
 * @param {{hover:number, cursor:number}} point  가리킨 칸과 키보드로 고른 칸(없으면 -1)
 */
export function paintSegTree(c, at, { values, nodes, cur, mark, now, range, action, phase }, { hover, cursor }) {
  const { acc } = colorsOf('segtree'), { high, size } = at
  const partial = seenTone(acc, 1), reject = stColor('reject'), picked = mix(wall(), fg(), 0.22)
  const ids = new Set(nodes.map((n) => n.id))

  function box(x, y, wide, face) { c.fillStyle = face; c.fillRect(x, y, wide, high) }
  function outline(x, y, wide, color, width) {
    c.strokeStyle = color
    c.lineWidth = width
    c.strokeRect(x + width / 2, y + width / 2, wide - width, high - width)
  }
  function number(x, y, wide, value, color) {
    c.font = `600 ${size}px Pretendard, sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = color
    c.fillText(String(value), x + wide / 2, y + high / 2 + size * 0.06)
  }
  function tick(x, from, to) { c.fillStyle = wall(); c.fillRect(Math.round(x) - 0.5, from, 1, to - from) }

  // 부모와 자식, 잎과 배열 칸을 잇는 세로선
  for (const n of nodes) {
    const [x, y, wide] = at.node(n)
    if (n.id > 1) { const [, py] = at.node({ id: n.id >> 1, lo: 0, hi: 0 }); tick(x + wide / 2, py + high, y) }
    if (!ids.has(n.id * 2)) tick(x + wide / 2, y + high, at.slot(n.lo)[1])
  }

  for (const n of nodes) {
    const [x, y, wide] = at.node(n), type = mark.get(n.id), here = now?.node === n.id
    const lit = type === 'inside' || type === 'set' || type === 'pull' || (type === 'build' && here)
    const out = type === 'outside'
    box(x, y, wide, lit ? acc : out ? bg() : type === 'partial' || type === 'descend' ? partial : cell())
    if (out) outline(x, y, wide, reject, 2)
    if (here && phase === 'run') outline(x, y, wide, fg(), 3)
    if (cur.has(n.id)) number(x, y, wide, cur.get(n.id), lit ? bg() : out ? fgMute() : fg())
  }

  const asks = action.kind === 'query'
  for (let i = 0; i < values.length; i++) {
    const [x, y, wide] = at.slot(i), inside = asks && i >= range[0] && i <= range[1], changed = action.kind === 'update' && action.index === i
    box(x, y, wide, inside ? picked : cell())
    number(x, y, wide, values[i], fg())
    if (changed) outline(x, y, wide, acc, 2)
    if (i === hover) outline(x, y, wide, fg(), 2)
    if (i === cursor) outline(x, y, wide, fg(), 3)
    if (!at.labels) continue
    c.font = '400 13px Pretendard, sans-serif'
    c.textBaseline = 'alphabetic'
    c.fillStyle = fgMute()
    c.fillText(String(i + 1), x + wide / 2, y + high + 17)
  }
  // 묻는 구간 아래의 강조색 선
  if (asks && values.length) {
    const [x] = at.slot(range[0]), [x1, y, wide] = at.slot(range[1])
    c.fillStyle = acc
    c.fillRect(x, y + high + 2, x1 + wide - x, 3)
  }
}
