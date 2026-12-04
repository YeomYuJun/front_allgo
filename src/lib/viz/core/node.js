// 장면 노드 검사. 장면은 키가 있는 노드의 평평한 배열이고 좌표는 캔버스 CSS 픽셀이다.
// 색은 이름(bg, cell, wall, fg, muted, accent, st:<tag>, { ramp }, { series })만 받는다.

import { TAGS } from '../../tracer/schema.js'

export const NODE_KINDS = ['rect', 'circle', 'line', 'arrow', 'path', 'text']

// kind 별로 반드시 수여야 하는 도형 필드
export const SHAPE_FIELDS = {
  rect: ['x', 'y', 'w', 'h'],
  circle: ['cx', 'cy', 'r'],
  line: ['x1', 'y1', 'x2', 'y2'],
  arrow: ['x1', 'y1', 'x2', 'y2'],
  path: [],
  text: ['x', 'y'],
}

// 있으면 수여야 하는 필드
const OPTIONAL_NUMBERS = ['radius', 'size', 'opacity', 'z']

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
