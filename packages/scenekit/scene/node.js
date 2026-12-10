// 장면 노드 검사. 장면은 키가 있는 노드의 평평한 배열이고 좌표는 캔버스 CSS 픽셀이다.
// 깊이: lift 는 노드가 놓인 판에서 보는 쪽으로 떠오른 거리(픽셀 단위, 0 이상)다. 선은 양 끝을 lift1, lift2 로, path 는 점마다 lifts 로 준다.
// face 가 'up' 인 노드의 판은 바닥에 눕는다(판의 법선이 위를 향한다). 없으면 판은 보는 쪽을 향한다.
// sheet 는 한 구성 줄 안에서 겹쳐 쌓는 판의 번호이고, ghost 인 노드는 깊이를 그리는 렌더러만 그린다(평면 렌더러는 건너뛴다).
// 색은 이름(bg, cell, wall, fg, muted, accent, st:<tag>, { ramp }, { series })만 받는다.
// 입체: box 는 판 위 (x, y, w, h) 칸에서 lift 높이부터 깊이 d 만큼 솟은 상자, ball 은 (cx, cy) 에서 lift 높이에 중심이 있는 반지름 r 의 구다.
// 평면 렌더러는 box 를 rect 로, ball 을 circle 로 그린다.
// billboard 가 true 인 text 는 깊이를 그리는 렌더러가 (x, y, lift) 에서 카메라를 향하는 면으로 그린다. 평면 렌더러에는 보통 글자다.

import { TAGS } from '../trace/schema.js'

export const NODE_KINDS = ['rect', 'circle', 'line', 'arrow', 'path', 'text', 'box', 'ball']

// kind 별로 반드시 수여야 하는 도형 필드
export const SHAPE_FIELDS = {
  rect: ['x', 'y', 'w', 'h'],
  circle: ['cx', 'cy', 'r'],
  line: ['x1', 'y1', 'x2', 'y2'],
  arrow: ['x1', 'y1', 'x2', 'y2'],
  path: [],
  text: ['x', 'y'],
  box: ['x', 'y', 'w', 'h', 'd'],
  ball: ['cx', 'cy', 'r'],
}

// 입체 kind 와 평면 렌더러가 대신 그리는 kind
export const SOLID_KINDS = { box: 'rect', ball: 'circle' }

/* 입체 노드면 평면 kind 로 바꾼 사본, 아니면 그대로 */
export function flatShape(n) {
  const k = n && SOLID_KINDS[n.kind]
  return k ? { ...n, kind: k } : n
}

// 있으면 수여야 하는 필드
const OPTIONAL_NUMBERS = ['radius', 'size', 'opacity', 'z', 'lift', 'lift1', 'lift2', 'sheet']
const LIFTS = ['lift', 'lift1', 'lift2']

export const COLOR_NAMES = ['bg', 'cell', 'wall', 'fg', 'muted', 'accent']
const TAG_SET = new Set(TAGS)
const ALIGNS = new Set(['left', 'center', 'right'])
const FONTS = new Set(['mono', 'sans'])

const num = (v) => typeof v === 'number' && Number.isFinite(v)

/* 색 이름 하나가 받을 수 있는 값인지 */
export function isColorName(c) {
  if (typeof c === 'string') {
    if (COLOR_NAMES.includes(c)) return true
    return c.startsWith('st:') && TAG_SET.has(c.slice(3))
  }
  if (c && typeof c === 'object' && !Array.isArray(c)) {
    const keys = Object.keys(c)
    if (keys.length !== 1) return false
    if (keys[0] === 'ramp') return num(c.ramp) && c.ramp >= 0 && c.ramp <= 1
    if (keys[0] === 'series') return Number.isInteger(c.series)
  }
  return false
}

function isSrc(s) {
  if (!s || typeof s !== 'object') return false
  const has = typeof s.name === 'string' || typeof s.view === 'string'
  return has && 'at' in s
}

/* 노드 하나의 위반 목록. 위반은 { key, code, detail } */
export function checkNode(n) {
  const out = []
  const key = n && typeof n.key === 'string' ? n.key : null
  const bad = (code, detail) => out.push({ key, code, detail })
  if (!n || typeof n !== 'object') { bad('NODE_KIND', 'node must be an object'); return out }
  if (!key) bad('NODE_KEY', 'key must be a non-empty string')
  if (!NODE_KINDS.includes(n.kind)) { bad('NODE_KIND', `unknown kind ${n.kind}`); return out }
  for (const f of SHAPE_FIELDS[n.kind]) if (!num(n[f])) bad('NODE_FIELD', `${f} must be a finite number`)
  if (n.kind === 'path') {
    const ok = Array.isArray(n.points) && n.points.length >= 2
      && n.points.every((p) => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]))
    if (!ok) bad('NODE_FIELD', 'points must be [[x, y], ...] with 2 or more points')
  }
  for (const f of OPTIONAL_NUMBERS) if (n[f] !== undefined && !num(n[f])) bad('NODE_FIELD', `${f} must be a finite number`)
  if (n.opacity !== undefined && num(n.opacity) && (n.opacity < 0 || n.opacity > 1)) bad('NODE_FIELD', 'opacity must be in 0..1')
  for (const f of LIFTS) if (num(n[f]) && n[f] < 0) bad('NODE_FIELD', `${f} must be 0 or more`)
  if (n.kind === 'box' && num(n.d) && n.d < 0) bad('NODE_FIELD', 'd must be 0 or more')
  if ((n.kind === 'box' || n.kind === 'ball') && (num(n.lift1) || num(n.lift2))) bad('NODE_FIELD', 'box and ball take lift, not lift1 or lift2')
  if (n.lifts !== undefined) {
    const ok = n.kind === 'path' && Array.isArray(n.lifts) && Array.isArray(n.points) && n.lifts.length === n.points.length && n.lifts.every((v) => num(v) && v >= 0)
    if (!ok) bad('NODE_FIELD', 'lifts must be one number (0 or more) per point of a path')
  }
  if (n.sheet !== undefined && num(n.sheet) && (!Number.isInteger(n.sheet) || n.sheet < 0)) bad('NODE_FIELD', 'sheet must be an integer, 0 or more')
  if (n.ghost !== undefined && typeof n.ghost !== 'boolean') bad('NODE_FIELD', 'ghost must be a boolean')
  if (n.billboard !== undefined && (typeof n.billboard !== 'boolean' || n.kind !== 'text')) bad('NODE_FIELD', 'billboard must be a boolean on a text node')
  if (n.face !== undefined && n.face !== 'up') bad('NODE_FIELD', "face must be 'up'")
  for (const f of ['fill', 'stroke']) if (n[f] !== undefined && n[f] !== null && !isColorName(n[f])) bad('NODE_COLOR', `${f} is not a color name`)
  if (n.text !== undefined && n.text !== null && typeof n.text !== 'string') bad('NODE_FIELD', 'text must be a string')
  if (n.kind === 'text' && typeof n.text !== 'string') bad('NODE_FIELD', 'text node needs text')
  if (n.font !== undefined && !FONTS.has(n.font)) bad('NODE_FIELD', 'font must be mono or sans')
  if (n.align !== undefined && !ALIGNS.has(n.align)) bad('NODE_FIELD', 'align must be left, center or right')
  if (n.tag !== undefined && n.tag !== null && !TAG_SET.has(n.tag)) bad('NODE_FIELD', `unknown tag ${n.tag}`)
  if (n.dash !== undefined && typeof n.dash !== 'boolean') bad('NODE_FIELD', 'dash must be a boolean')
  if (n.src !== undefined && !isSrc(n.src)) bad('NODE_FIELD', 'src must be { name, at } or { view, at }')
  return out
}

// 노드가 가질 수 있는 필드. 그 밖의 필드는 pickNodeFields 가 버린다
export const NODE_FIELDS = [
  'key', 'kind', 'x', 'y', 'w', 'h', 'radius', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'closed',
  'fill', 'stroke', 'dash', 'opacity', 'text', 'font', 'size', 'align', 'tag', 'z', 'src',
  'lift', 'lift1', 'lift2', 'lifts', 'd', 'billboard',
]

/* 노드 객체에서 NODE_FIELDS 만 남긴 새 객체(값이 undefined 인 필드도 뺀다) */
export function pickNodeFields(raw) {
  const out = {}
  for (const f of NODE_FIELDS) if (raw[f] !== undefined) out[f] = raw[f]
  return out
}

/* 장면 전체의 위반 목록. 노드 위반에 키 중복(NODE_DUP)을 더한다 */
export function checkScene(nodes) {
  if (!Array.isArray(nodes)) return [{ key: null, code: 'NODE_KIND', detail: 'scene must be an array' }]
  const out = []
  const seen = new Set()
  for (const n of nodes) {
    out.push(...checkNode(n))
    if (n && typeof n.key === 'string') {
      if (seen.has(n.key)) out.push({ key: n.key, code: 'NODE_DUP', detail: 'duplicate key' })
      seen.add(n.key)
    }
  }
  return out
}
