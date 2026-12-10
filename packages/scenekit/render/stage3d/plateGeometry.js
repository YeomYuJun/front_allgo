// 판 하나의 노드를 3차원 도형 자료로 바꾼다. 장면 노드를 gfx 의 도형 계산(둥근 상자, 선분 목록) 호출로 번역한다.
// 판 좌표: 판의 가운데가 원점, x 는 오른쪽, y 는 위, z 는 보는 쪽이다. 노드 좌표(px)에 unit 을 곱하고 높이에는 depth 를 더 곱한다.
// 텍스처 좌표: 판 그림의 왼쪽 아래가 (0, 0) 이다.

import { zOrder } from '../draw.js'
import { extentOf } from '../model.js'
import { liftOf } from '../../scene/depth.js'
import { fillRgb, strokeRgb } from '../color.js'
import { roundedRect, joinGroups, blockCap, blockWall, ARC_STEPS } from '../../gfx/solids.js'
import { createSegments, headPoints } from '../../gfx/lines.js'

// 떠오른 노드의 그림을 잘라 올 때 범위 밖으로 더 잡는 여백(px). 외곽선과 강조 테두리, 글자 폭 어림의 오차를 덮는다
const PAD_SHAPE = 3
const PAD_TEXT = 6
// 이보다 흐린 도형은 옆면을 세우지 않는다
const WALL_MIN_OPACITY = 0.5
// 둥근 상자: 모서리 반경의 상한(px), 칸 짧은 변에 대한 비율, 높이에 대한 비율. 위 모서리를 깎는 반경은 모서리 반경의 BEVEL 배
const ROUND_PX = 6, ROUND_SIDE = 0.18, ROUND_LIFT = 0.6, BEVEL = 0.7
// 테두리 선을 면에서 띄우는 거리(px)
const RIM_OUT = 0.6

// 재질 칸 번호. look.js 의 재질 배열이 이 순서를 따른다
export const LOOK_KEYS = ['base', 'done', 'active', 'path', 'glass']
// tag 별 테두리 선의 밝기 배수(1 을 넘으면 블룸으로 번진다). active 는 옆면 발광으로 번지게 하고 테두리는 두르지 않는다
const RIM_GLOW = { path: 2.2, glass: 1 }

const isLine = (n) => n.kind === 'line' || n.kind === 'arrow' || n.kind === 'path'

/* 노드의 tag. 없으면 채움 'st:<tag>' 에서 읽는다 */
function tagOf(n) {
  if (n.tag) return n.tag
  return typeof n.fill === 'string' && n.fill.startsWith('st:') ? n.fill.slice(3) : null
}

/* 노드의 재질 칸 이름: base, done, active, path, glass(candidate, compare) */
export function lookKey(n) {
  const t = tagOf(n)
  if (t === 'done' || t === 'active' || t === 'path') return t
  if (t === 'candidate' || t === 'compare') return 'glass'
  return 'base'
}

/*
 * 노드를 그리는 방식별로 나눈다.
 * floor: 판 그림에 그리는 노드, tops: 떠올라 따로 붙이는 rect, circle, text, lines: 떠오른 선(line, arrow, path)
 */
export function partition(nodes) {
  const floor = [], tops = [], lines = []
  for (const n of nodes) {
    if ((n.opacity ?? 1) <= 0) continue
    if (liftOf(n) <= 0) floor.push(n)
    else if (isLine(n)) lines.push(n)
    else {
      tops.push(n)
      // 떠오른 원 아래 판에 옅은 원을 그려 놓인 자리를 보인다
      if (n.kind === 'circle' && n.lift > 2) floor.push({ key: `${n.key}:foot`, kind: 'circle', cx: n.cx, cy: n.cy, r: n.r * 0.8, fill: 'muted', opacity: 0.22 * (n.opacity ?? 1) })
    }
  }
  return { floor, tops, lines }
}

function boundsOf(n) {
  const b = extentOf(n)
  if (!b) return null
  const pad = n.kind === 'text' ? PAD_TEXT : PAD_SHAPE
  return { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }
}

/* 상자를 세우는 rect 인가: 떠올랐고, 채움이 있고, 충분히 진하다 */
function isBlock(n) {
  return n.kind === 'rect' && n.lift > 0 && (n.opacity ?? 1) >= WALL_MIN_OPACITY && !!n.fill
}

// 상자 도형 조각의 캐시 상한(조각 수). 넘으면 비운다
const PIECE_MAX = 20000
const capPieces = new Map(), wallPieces = new Map()

/* 상자 모양의 캐시 키: 가로, 세로, 모서리 반경, 위 모서리 반경(자리와 높이는 조각을 붙일 때 더한다) */
// 같은 크기 칸의 가로·세로가 자리에 따라 부동소수 오차만큼 달라도 같은 조각을 쓰게 1e-7 로 반올림한다
const q = (v) => Math.round(v * 1e7)
const shapeKey = (b) => `${q(b.x1 - b.x0)},${q(b.y1 - b.y0)},${q(b.r)},${q(b.rb)}`

/* 상자 b 를 원점(왼쪽 아래 모서리, 윗면 높이 0)으로 옮긴 치수 */
const atOrigin = (b) => ({ x0: 0, y0: 0, x1: b.x1 - b.x0, y1: b.y1 - b.y0, z: 0, r: b.r, rb: b.rb })

/* 캐시에서 조각을 찾거나 make() 로 만들어 넣는다 */
function piece(cache, key, make) {
  let p = cache.get(key)
  if (!p) {
    if (cache.size >= PIECE_MAX) cache.clear()
    p = make()
    cache.set(key, p)
  }
  return p
}

/* vert 콜백으로 정점을 모으는 조각 하나: { position, normal, index }(index 는 조각 안 번호) */
function collect(fill) {
  const position = [], normal = [], index = []
  fill((x, y, z, nx, ny, nz) => { position.push(x, y, z); normal.push(nx, ny, nz); return position.length / 3 - 1 }, index)
  return { position, normal, index }
}

/* 조각을 목록 끝에 붙인다. 정점 위치에 off([x, y, z])를 더해 복사하고 번호에 앞 정점 수를 더한다. 반환: 붙인 정점 수 */
function appendPiece(d, list, p, off) {
  const base = d.position.length / 3
  for (let i = 0; i < p.position.length; i += 3) {
    d.position.push(p.position[i] + off[0], p.position[i + 1] + off[1], p.position[i + 2] + off[2])
    d.normal.push(p.normal[i], p.normal[i + 1], p.normal[i + 2])
  }
  for (let i = 0; i < p.index.length; i++) list.push(p.index[i] + base)
  return p.position.length / 3
}

/* 캐시 비우기(테스트용) */
export function clearPieceCache() { capPieces.clear(); wallPieces.clear() }

/* rect 하나의 둥근 상자 치수(판 좌표). r: 모서리 반경, rb: 위 모서리를 깎는 반경, z: 윗면 높이 */
function blockOf(n, box, unit, depth) {
  const x0 = (n.x - box.x - box.w / 2) * unit, x1 = (n.x + n.w - box.x - box.w / 2) * unit
  const y1 = (box.y + box.h / 2 - n.y) * unit, y0 = (box.y + box.h / 2 - n.y - n.h) * unit
  const z = (n.lift || 0) * unit * depth
  const r = Math.max(0, Math.min(ROUND_PX * unit, ROUND_SIDE * Math.min(n.w, n.h) * unit, ROUND_LIFT * z))
  return { x0, y0, x1, y1, z, r, rb: r * BEVEL }
}

/*
 * 떠오른 노드의 윗면. 상자를 세우는 rect 는 둥근 윗면과 깎은 위 모서리(caps)를, 그 밖의 노드는 판과 나란한 사각형 하나(labels)를 낸다.
 * 텍스처 좌표는 판 그림에서 그 자리를 가리킨다. 사각형은 낮은 것부터(같으면 그리기 순서대로) 놓는다.
 * 반환: { caps: { position, normal, uv, flash, index, groups }, labels: { position, normal, uv, index }, order }.
 * caps 의 groups 의 materialIndex 는 LOOK_KEYS 번호, order 는 판 그림에 그릴 노드 배열이다.
 */
export function buildTops(tops, box, unit, depth) {
  const order = zOrder(tops).map((n, i) => ({ n, i })).sort((a, b) => (a.n.lift || 0) - (b.n.lift || 0) || a.i - b.i).map((x) => x.n)
  const caps = { position: [], normal: [], uv: [], flash: [] }, labels = { position: [], normal: [], uv: [], index: [] }
  const lists = LOOK_KEYS.map(() => [])
  const kept = []
  const W = box.w * unit, H = box.h * unit
  const vertIn = (d) => (x, y, z, nx, ny, nz) => {
    d.position.push(x, y, z); d.normal.push(nx, ny, nz); d.uv.push(x / W + 0.5, y / H + 0.5)
    return d.position.length / 3 - 1
  }
  const lvert = vertIn(labels)
  for (const n of order) {
    if (isBlock(n)) {
      // 같은 모양의 상자는 원점에서 계산해 둔 윗면 조각을 자리와 높이만큼 옮겨 쓴다
      const b = blockOf(n, box, unit, depth)
      const p = piece(capPieces, shapeKey(b), () => { const o = atOrigin(b); return collect((vert, list) => blockCap(o, roundedRect(o), vert, list)) })
      const from = caps.position.length
      const k = appendPiece(caps, lists[LOOK_KEYS.indexOf(lookKey(n))], p, [b.x0, b.y0, b.z])
      for (let i = from; i < caps.position.length; i += 3) caps.uv.push(caps.position[i] / W + 0.5, caps.position[i + 1] / H + 0.5)
      const glow = n.flash || 0
      for (let i = 0; i < k; i++) caps.flash.push(glow)
      kept.push(n)
      continue
    }
    const bb = boundsOf(n)
    if (!bb) continue
    const x0 = (bb.x - box.x - box.w / 2) * unit, x1 = (bb.x + bb.w - box.x - box.w / 2) * unit
    const y0 = (box.y + box.h / 2 - bb.y - bb.h) * unit, y1 = (box.y + box.h / 2 - bb.y) * unit
    const z = (n.lift || 0) * unit * depth
    const base = lvert(x0, y0, z, 0, 0, 1)
    lvert(x1, y0, z, 0, 0, 1); lvert(x1, y1, z, 0, 0, 1); lvert(x0, y1, z, 0, 0, 1)
    labels.index.push(base, base + 1, base + 2, base, base + 2, base + 3)
    kept.push(n)
  }
  return { caps: { ...caps, ...joinGroups(lists) }, labels, order: kept }
}

/*
 * 상자를 세우는 rect 의 옆면: 판(z = 0)에서 깎은 위 모서리가 시작하는 높이까지 둥근 사각형 기둥. 색은 채움 색(sRGB)이다.
 * uv 는 그 rect 의 가운데로 두어, 옆면을 가리켜도 같은 칸으로 판정되게 한다.
 * 반환: { position, normal, color, uv, flash, index, groups }. groups 의 materialIndex 는 LOOK_KEYS 번호, flash 는 점마다 노드의 flash(값이 바뀐 칸의 발광 세기)
 */
export function buildWalls(tops, box, unit, depth) {
  const position = [], normal = [], color = [], uv = [], flash = []
  const lists = LOOK_KEYS.map(() => [])
  for (const n of tops) {
    if (!isBlock(n)) continue
    const b = blockOf(n, box, unit, depth)
    const rgb = fillRgb(n)
    const cu = (n.x + n.w / 2 - box.x) / box.w, cv = 1 - (n.y + n.h / 2 - box.y) / box.h
    // 같은 모양의 상자는 원점에서 계산해 둔 윤곽과 번호를 쓰고 두 고리의 높이(0, z - rb)만 넣는다
    const p = piece(wallPieces, shapeKey(b), () => { const o = atOrigin(b); return collect((vert, list) => blockWall({ ...o, z: 1, rb: 0 }, roundedRect(o), vert, list)) })
    const m = p.position.length / 6
    const top = b.z - b.rb
    const base = position.length / 3
    for (let i = 0; i < p.position.length; i += 3) {
      position.push(p.position[i] + b.x0, p.position[i + 1] + b.y0, i / 3 < m ? 0 : top)
      normal.push(p.normal[i], p.normal[i + 1], p.normal[i + 2])
    }
    const list = lists[LOOK_KEYS.indexOf(lookKey(n))]
    for (let i = 0; i < p.index.length; i++) list.push(p.index[i] + base)
    const k = 2 * m
    const glow = n.flash || 0
    for (let i = 0; i < k; i++) { color.push(rgb[0], rgb[1], rgb[2]); uv.push(cu, cv); flash.push(glow) }
  }
  return { position, normal, color, uv, flash, ...joinGroups(lists) }
}

/*
 * 떠오른 선의 선분 목록. arrow 는 끝에 화살촉 선분 둘을 더하고, 떠오른 circle 마다 판까지 내린 기둥 선분을 더한다.
 * active, path, candidate, compare 상자는 윗면 테두리를 두르고, candidate, compare 는 세로 모서리 넷을 더한다.
 * 반환: { position: [x1, y1, z1, x2, y2, z2, ...], color: [r, g, b, ...](sRGB), glow: [점마다 밝기 배수] }(선분마다 점 둘)
 */
export function buildLines(lines, tops, box, unit, depth) {
  const segs = createSegments()
  const P = (x, y, lift) => [(x - box.x - box.w / 2) * unit, (box.y + box.h / 2 - y) * unit, lift * unit * depth]
  const seg = segs.add
  for (const n of lines) {
    const rgb = strokeRgb(n, 'muted')
    const fade = Math.max(0.15, n.opacity ?? 1)
    if (n.kind === 'path') {
      const pts = n.points.map(([x, y], i) => P(x, y, (n.lifts && n.lifts[i]) || 0))
      for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], rgb, fade)
      if (n.closed && pts.length > 2) seg(pts[pts.length - 1], pts[0], rgb, fade)
      continue
    }
    const l1 = n.lift1 ?? n.lift ?? 0, l2 = n.lift2 ?? n.lift ?? 0
    seg(P(n.x1, n.y1, l1), P(n.x2, n.y2, l2), rgb, fade)
    if (n.kind === 'arrow') {
      const hl = Math.max(6, (n.size || 2) * 3.5)
      for (const [hx, hy] of headPoints([n.x2, n.y2], [n.x1, n.y1], hl)) seg(P(n.x2, n.y2, l2), P(hx, hy, l2), rgb, fade)
    }
  }
  const out = RIM_OUT * unit
  for (const n of tops) {
    if (n.kind === 'circle' && n.lift > 2 && (n.opacity ?? 1) >= WALL_MIN_OPACITY) {
      seg(P(n.cx, n.cy, 0), P(n.cx, n.cy, n.lift), strokeRgb({ stroke: 'muted' }), 0.7)
      continue
    }
    const key = lookKey(n)
    if (!isBlock(n) || !RIM_GLOW[key]) continue
    const b = blockOf(n, box, unit, depth)
    const ring = roundedRect(b)
    const rgb = strokeRgb({ stroke: `st:${tagOf(n)}` }, 'muted')
    const at = (p, off, h) => [p.x + p.nx * off, p.y + p.ny * off, h]
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length]
      seg(at(p, out - b.rb, b.z + out), at(q, out - b.rb, b.z + out), rgb, 1, RIM_GLOW[key])
    }
    if (key === 'glass') {
      // 모서리 호의 가운데 점에서 세로 모서리
      for (let k = 0; k < 4; k++) {
        const p = ring[k * (ARC_STEPS + 1) + ARC_STEPS / 2]
        seg(at(p, out, 0), at(p, out, b.z - b.rb), rgb, 0.8)
      }
    }
  }
  return segs.data()
}

/* 판 그림이 바뀌었는지 가리는 값. 노드의 자리, 모양, 글자, 색, 강조를 섞은 32비트 수 */
export function signature(nodes) {
  let h = 2166136261
  const mix = (v) => { h ^= v; h = Math.imul(h, 16777619) }
  const str = (s) => { for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i)) }
  const num = (v) => mix(Math.round((v || 0) * 16))
  for (const n of nodes) {
    str(n.key); str(n.kind)
    num(n.x); num(n.y); num(n.w); num(n.h); num(n.cx); num(n.cy); num(n.r); num(n.x1); num(n.y1); num(n.x2); num(n.y2)
    num(n.lift); num(n.lift1); num(n.lift2); num(n.opacity ?? 1); num(n.flash); num(n.size)
    if (n.text) str(n.text)
    if (n.tag) str(n.tag)
    if (typeof n.fill === 'string') str(n.fill)
    else if (n.fill && typeof n.fill === 'object') num(n.fill.ramp ?? n.fill.series)
    if (typeof n.stroke === 'string') str(n.stroke)
    mix(n.recent ? 1 : 0); mix(n.dash ? 2 : 0)
    if (n.points) for (const [x, y] of n.points) { num(x); num(y) }
    if (n.lifts) for (const v of n.lifts) num(v)
  }
  return h >>> 0
}
