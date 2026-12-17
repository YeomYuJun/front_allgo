// 보로노이 응답(격자 칸마다 가장 가까운 기준점의 번호)에서 영역의 경계를 선으로 잇는다. 좌표는 0~1 이다.
import { colorsOf } from '../../lib/palette.js'
import { bg, cell, fg, line2 } from '../../lib/theme.js'
import { TAU, dot } from '../points.js'
import { hash01 } from '../plots/plane.js'
import { mix, seenTone, textRoom } from './cells.js'

const RING = 0.05 // 기준점에서 같은 거리에 있는 곳을 잇는 선의 간격
const TINT = '#1a575c' // 영역의 색. 빈 칸의 색에서 이 색 쪽으로 영역마다 다르게 간다

export const DIST = {
  euclid: (x, y, s) => Math.hypot(x - s[0], y - s[1]),
  manhattan: (x, y, s) => Math.abs(x - s[0]) + Math.abs(y - s[1]),
}

/* 상자 안에서 여러 기준점까지의 거리가 가장 비슷한 자리. 격자를 좁혀 가며 찾는다 */
function meeting(ids, sites, dist, x, y, size) {
  const gap = (u, v) => { const d = ids.map((i) => dist(u, v, sites[i])); return Math.max(...d) - Math.min(...d) }
  for (let step = size / 4, k = 0; k < 5; k++, step /= 3) {
    const [cx, cy] = [x, y]
    let least = gap(x, y)
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const u = Math.max(0, Math.min(1, cx + i * step)), v = Math.max(0, Math.min(1, cy + j * step)), e = gap(u, v)
      if (e < least) { least = e; x = u; y = v }
    }
  }
  return [x, y]
}

/* 선분들을 끝점이 같은 것끼리 이어 닫힌 테두리의 목록으로 만든다 */
function loops(segments) {
  const name = ([x, y]) => `${x.toFixed(7)} ${y.toFixed(7)}`, next = new Map(), out = []
  for (const [p, q] of segments) {
    const a = name(p), b = name(q)
    if (a === b) continue
    for (const [from, to, at] of [[a, b, q], [b, a, p]]) { if (!next.has(from)) next.set(from, new Map()); next.get(from).set(to, at) }
  }
  for (const start of next.keys()) {
    const loop = []
    for (let at = start; next.get(at)?.size;) {
      const [to, p] = next.get(at).entries().next().value
      next.get(at).delete(to)
      next.get(to).delete(at)
      loop.push(p)
      at = to
    }
    if (loop.length > 2) out.push(loop)
  }
  return out
}

/*
 * 이웃한 네 칸마다 주인이 바뀌는 변에서 두 거리가 같아지는 점을 구해 잇는다.
 * lines 는 경계의 선분 [[x, y], [x, y]], areas 는 기준점마다 영역을 두르는 닫힌 테두리의 목록이다
 */
export function regionsOf(owner, sites, metric) {
  const g = owner.length, dist = DIST[metric], lines = [], sides = sites.map(() => [])
  const P = (i) => (i === 0 ? 0 : i === g - 1 ? 1 : (i + 0.5) / g) // 바깥쪽 칸은 상자의 변까지 늘린다
  // 상자의 변에서는 이웃한 칸의 주인까지 견주어 다시 고른다
  const own = (r, c) => {
    let best = owner[r][c]
    if (r % (g - 1) && c % (g - 1)) return best
    const x = P(c), y = P(r)
    for (const k of [owner[r][c - 1], owner[r][c + 1], owner[r - 1]?.[c], owner[r + 1]?.[c]]) if (k !== undefined && dist(x, y, sites[k]) < dist(x, y, sites[best])) best = k
    return best
  }
  const cross = (p, i, q, j) => {
    const a = sites[i], b = sites[j], f0 = dist(...p, a) - dist(...p, b), f1 = dist(...q, a) - dist(...q, b), t = f0 === f1 ? 0.5 : Math.max(0, Math.min(1, f0 / (f0 - f1)))
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
  }
  const border = (p, q, i, j) => { lines.push([p, q]); sides[i].push([p, q]); sides[j].push([p, q]) }

  for (let r = 0; r < g - 1; r++) for (let c = 0; c < g - 1; c++) {
    const at = [[P(c), P(r)], [P(c + 1), P(r)], [P(c + 1), P(r + 1)], [P(c), P(r + 1)]], who = [own(r, c), own(r, c + 1), own(r + 1, c + 1), own(r + 1, c)]
    const cut = []
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4, p = at[k], q = at[n], i = who[k], j = who[n], m = i === j ? null : cross(p, i, q, j)
      if (m) cut.push([m, i, j])
      // 상자의 변에 놓인 쪽은 영역의 테두리에 넣는다
      if ([r === 0, c === g - 2, r === g - 2, c === 0][k]) { if (m) { sides[i].push([p, m]); sides[j].push([m, q]) } else sides[i].push([p, q]) }
    }
    if (cut.length === 2) border(cut[0][0], cut[1][0], cut[0][1], cut[0][2])
    else if (cut.length) {
      const m = meeting([...new Set(who)], sites, dist, (at[0][0] + at[1][0]) / 2, (at[0][1] + at[3][1]) / 2, 1 / g)
      for (const [p, i, j] of cut) border(p, m, i, j)
    }
  }
  return { lines, areas: sides.map(loops) }
}

/* 단위 정사각형이 무대에 놓이는 자리 */
export function unitBox(w, h) {
  const [top, bottom, side] = textRoom(w), k = Math.min(w - side * 2, h - top - bottom)
  return { k, x: (w - k) / 2, y: top + (h - top - bottom - k) / 2 }
}

/*
 * result 는 { sites, metric, lines, areas } 이고 없으면 상자만 그린다.
 * sites 는 지금의 기준점, edges 는 들로네 선, held 는 잡은 점, cursor 는 키보드의 자리다
 */
export function paintVoronoi(c, w, h, { result, sites, edges, held, cursor }) {
  const { acc, hot } = colorsOf('voronoi'), { k, x: bx, y: by } = unitBox(w, h), at = ([u, v]) => [bx + u * k, by + v * k]
  c.lineJoin = c.lineCap = 'round'
  result?.areas.forEach((area, i) => {
    const s = result.sites[i], [x, y] = at(s), far = area.flat().reduce((m, p) => Math.max(m, DIST[result.metric](p[0], p[1], s)), 0)
    c.save()
    c.beginPath()
    for (const loop of area) { loop.forEach((p, j) => c[j ? 'lineTo' : 'moveTo'](...at(p))); c.closePath() }
    c.fillStyle = mix(cell(), TINT,0.08 + 0.72 * hash01(i + 3))
    c.fill()
    c.clip()
    // 같은 거리를 잇는 선은 유클리드 거리에서 원, 맨해튼 거리에서 마름모다
    for (let d = RING; d < far; d += RING) {
      const r = d * k
      c.beginPath()
      if (result.metric === 'euclid') c.arc(x, y, r, 0, TAU)
      else { c.moveTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.lineTo(x, y - r); c.closePath() }
      c.globalAlpha = 0.1 + 0.5 * Math.exp(-d * 5)
      c.strokeStyle = seenTone(acc, 4)
      c.lineWidth = 1.25
      c.stroke()
    }
    c.restore()
  })
  c.strokeStyle = line2()
  c.lineWidth = 1
  c.strokeRect(bx, by, k, k)
  if (result) {
    c.beginPath()
    for (const [p, q] of result.lines) { c.moveTo(...at(p)); c.lineTo(...at(q)) }
    c.strokeStyle = fg()
    c.lineWidth = 2
    c.stroke()
  }
  if (edges) {
    c.beginPath()
    for (const [i, j] of edges) if (sites[i] && sites[j]) { c.moveTo(...at(sites[i])); c.lineTo(...at(sites[j])) }
    c.strokeStyle = acc
    c.lineWidth = 1.5
    c.setLineDash([6, 5])
    c.stroke()
    c.setLineDash([])
  }
  sites.forEach((s, i) => dot(c, at(s), i === held ? 8 : 6, i === held ? hot : acc, bg()))
  if (cursor) {
    const [x, y] = at(cursor)
    c.beginPath()
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(x + a * 5, y + b * 5); c.lineTo(x + a * 14, y + b * 14) }
    c.strokeStyle = fg()
    c.lineWidth = 2
    c.stroke()
  }
}
