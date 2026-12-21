// 구성 요소 공통 도구: 공통 옵션의 형식 선언, fromValues 용 해석, build 용 노드 도우미.
// 옵션 값 중 경로인 것(marks 의 at/each/mask, pointers/markers 의 at, links 의 from/to, labels, ramp)은
// read 로 값을 읽어 칸 색인으로 바꾼다. 범위 밖이거나 null 인 색인은 오류 없이 건너뛴다.

import { fmt, TITLE_H, EMPTY_TEXT, VOID_TEXT, INF } from './text.js'

export const COMMON_OPTIONS = {
  title: 'string',
  area: { enum: ['main', 'side'] },
  marks: 'marks',
  pointers: 'pointers',
  labels: 'path',
  ramp: 'path',
  links: 'links',
  markers: 'markers',
}

// 깊이 옵션. height: 주 값과 같은 모양의 수(칸마다 떠오르는 높이, 가장 작은 값이 바닥). flat: true 면 깊이를 쓰지 않는다
export const DEPTH_OPTIONS = { height: 'path', flat: 'boolean' }

// 칸에 외곽선을 긋는 tag(style.js tagStyle 에서 stroke 가 있는 것)
export const STROKE_TAGS = new Set(['candidate', 'compare', 'path', 'reject'])

export class BindError extends Error {
  constructor(code, path, detail) { super(detail); this.code = code; this.path = path; this.detail = detail }
}

/* 오류를 fromValues 반환 형식 { error: { code, path, detail } } 로 */
export function asBindResult(fn) {
  try { return fn() } catch (e) {
    if (e instanceof BindError) return { error: { code: e.code, path: e.path, detail: e.detail } }
    throw e
  }
}

/* 경로 값을 읽는다. 없으면 BIND_MISSING, kind 가 kinds 에 없으면 BIND_KIND */
export function need(read, path, kinds) {
  const got = typeof path === 'string' ? read(path) : undefined
  if (!got) throw new BindError('BIND_MISSING', path, `no recorded value at ${path}`)
  if (!kinds.includes(got.kind)) throw new BindError('BIND_KIND', path, `${path} is ${got.kind}, expected ${kinds.join(' or ')}`)
  return got.value
}

const NO_REFS = { ids: [], nodes: [], parent: [], edges: [] }

/* 경로의 값이 참조 구조(kind refs)면 { ids, nodes, parent, edges }, 아니면 null. 값이 아직 null 이면 빈 구조 */
export function refsAt(read, path) {
  const got = typeof path === 'string' ? read(path) : undefined
  return got && got.kind === 'refs' ? got.value || NO_REFS : null
}

/*
 * 참조 구조를 그리는 줄의 옵션용 read. 옵션 경로의 값이 참조 구조(노드 객체를 기록한 것)면
 * 그 첫 노드가 main 에서 몇 번째인지로 바꿔 준다(main 에 없으면 null). 그 밖의 경로는 그대로 읽는다.
 */
export function refsReader(read, main) {
  return (path) => {
    const got = read(path)
    if (!got || got.kind !== 'refs') return got
    const first = got.value && got.value.ids.length ? main.ids.indexOf(got.value.ids[0]) : -1
    return { kind: 'scalar', value: first >= 0 ? first : null }
  }
}

/* 경로의 출처 표시. 노드 src 의 name 으로 쓴다 */
export function srcOf(path) { return typeof path === 'string' ? { name: path } : null }

/*
 * 공통 옵션을 props 로 해석한다.
 * shape: { n, toIndex(v) -> 칸 색인 또는 -1, flatten(value) -> 칸 순서 배열(모양이 다르면 null), listKinds, idxKinds }
 * idxKinds 는 at 값이 될 수 있는 kind, listKinds 는 each/labels/ramp/mask 값의 kind.
 */
export function resolveCommon(read, opts, shape) {
  const o = opts || {}
  const { n, toIndex, flatten, idxKinds, listKinds } = shape
  const idx = (path) => {
    // 경로 두 개의 배열(['r', 'c'])은 scalar 두 값을 [행, 열] 로 읽는다
    const v = Array.isArray(path) ? path.map((p) => need(read, p, ['scalar'])) : need(read, path, idxKinds)
    const i = v === null || (Array.isArray(path) && v.some((x) => x === null)) ? -1 : toIndex(v)
    return Number.isInteger(i) && i >= 0 && i < n ? i : -1
  }
  const layer = (path, what) => {
    const flat = flatten(need(read, path, listKinds))
    if (!flat) throw new BindError('BIND_KIND', path, `${what} must have the same shape as the main value`)
    return flat
  }

  const tags = new Array(n).fill(null)
  for (const m of Array.isArray(o.marks) ? o.marks : []) {
    if (!m || typeof m.tag !== 'string') continue
    if ('at' in m) { const i = idx(m.at); if (i >= 0) tags[i] = m.tag }
    else if ('each' in m) {
      const v = need(read, m.each, listKinds)
      const items = Array.isArray(v) ? v : []
      for (const it of items) { const i = it === null ? -1 : toIndex(it); if (Number.isInteger(i) && i >= 0 && i < n) tags[i] = m.tag }
    } else if ('mask' in m) {
      layer(m.mask, 'mask').forEach((b, i) => { if (b) tags[i] = m.tag })
    }
  }

  const pointers = []
  for (const p of Array.isArray(o.pointers) ? o.pointers : []) {
    if (!p || typeof p.name !== 'string') continue
    const i = idx(p.at)
    if (i >= 0) pointers.push({ name: p.name, at: i, src: srcOf(Array.isArray(p.at) ? p.at[0] : p.at) })
  }

  const links = []
  for (const l of Array.isArray(o.links) ? o.links : []) {
    if (!l) continue
    const a = idx(l.from), b = idx(l.to)
    if (a >= 0 && b >= 0 && a !== b) links.push({ from: a, to: b })
  }

  const markers = []
  for (const m of Array.isArray(o.markers) ? o.markers : []) {
    if (!m || typeof m.text !== 'string') continue
    const i = idx(m.at)
    if (i >= 0) markers.push({ at: i, text: m.text.slice(0, 3) })
  }

  const labels = typeof o.labels === 'string' ? layer(o.labels, 'labels') : null
  const ramp = typeof o.ramp === 'string' ? rampOf(layer(o.ramp, 'ramp')) : null

  return {
    title: typeof o.title === 'string' ? o.title : null,
    tags, pointers, links, markers, labels, ramp,
    src: { labels: srcOf(o.labels), ramp: srcOf(o.ramp) },
  }
}

// 보초 값 판정: 절댓값이 SENTINEL_MIN 이상이고 바로 아래 절댓값(1 미만이면 1)의 SENTINEL_RATIO 배 이상인 값과 그보다 큰 값
export const SENTINEL_MIN = 1e5
export const SENTINEL_RATIO = 100

/* 보초 값으로 볼 절댓값의 하한. 없으면 null. 예: [1e9, 0, 3, 1e9] 는 1e9 */
export function sentinelFloor(values) {
  const mags = [...new Set(values.filter((v) => typeof v === 'number' && Number.isFinite(v)).map((v) => Math.abs(v)))].sort((a, b) => a - b)
  for (let k = 1; k < mags.length; k++) if (mags[k] >= SENTINEL_MIN && mags[k] >= SENTINEL_RATIO * Math.max(1, mags[k - 1])) return mags[k]
  return null
}

/* 값 묶음(중첩 배열 포함)에서 수만 한 줄로 모은다 */
export function numbersIn(values, out = []) {
  if (typeof values === 'number') out.push(values)
  else if (Array.isArray(values)) for (const v of values) numbersIn(v, out)
  return out
}

/* 두 하한 중 작은 것. null 은 없는 것으로 본다 */
export function lowerFloor(a, b) {
  if (a === null || a === undefined) return b ?? null
  if (b === null || b === undefined) return a
  return Math.min(a, b)
}

// 무한대 기호로 바꿔 쓰는 보초 값의 조건: 하한이 SHOW_MIN 이상이고, 하한 이상인 서로 다른 절댓값이 SHOW_KINDS 개 이하다.
// sentinelFloor 만으로는 [3, 500000] 같은 실제 값도 걸리므로 화면에 쓰는 글자는 더 좁게 잡는다(INF, INF + w 정도만)
export const SHOW_MIN = 9e8, SHOW_KINDS = 2

/* 수 목록에서 무한대 기호로 쓸 값의 절댓값 하한. 없으면 null */
export function shownFloor(numbers) {
  const floor = sentinelFloor(numbers)
  if (floor === null || floor < SHOW_MIN) return null
  const kinds = new Set(numbers.filter((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) >= floor).map((v) => Math.abs(v)))
  return kinds.size <= SHOW_KINDS ? floor : null
}

/* 고른 프레임들의 props 에서 values, labels 의 shownFloor 중 가장 작은 것. 값이 모두 보초 값인 프레임도 같은 하한으로 쓰게 한다 */
export function sentinelOver(samples) {
  let floor = null
  for (const p of Array.isArray(samples) ? samples : []) {
    if (!p) continue
    floor = lowerFloor(floor, shownFloor(numbersIn(p.values)))
    if (p.labels) floor = lowerFloor(floor, shownFloor(numbersIn(p.labels)))
  }
  return floor
}

/*
 * 보초 값을 무한대 기호로 쓰는 값 표기 함수. values 는 지금 그리는 값 묶음, known 은 다른 프레임에서 이미 찾은 하한(env.sentinel)이다.
 * 절댓값이 하한 이상인 수는 무한대 기호(음수면 앞에 -)로, 그 밖의 값은 fmt 로 쓴다. 하한이 없으면 fmt 그대로다
 */
export function sentinelText(values, known = null) {
  const floor = lowerFloor(shownFloor(numbersIn(values)), typeof known === 'number' ? known : null)
  if (floor === null) return fmt
  return (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) >= floor ? (v < 0 ? `-${INF}` : INF) : fmt(v))
}

/* 축척에 쓰는 값인지: 유한한 수이고 보초 값이 아니다 */
function scaled(v, floor) {
  return typeof v === 'number' && Number.isFinite(v) && (floor === null || Math.abs(v) < floor)
}

/* 수 배열을 0..1 로. 유한한 수가 아니거나 보초 값인 칸은 null. 최솟값과 최댓값이 같으면 1 */
export function rampOf(values) {
  const floor = sentinelFloor(values)
  const fin = values.filter((v) => scaled(v, floor))
  if (!fin.length) return values.map(() => null)
  const lo = Math.min(...fin), hi = Math.max(...fin)
  return values.map((v) => (scaled(v, floor) ? (hi > lo ? (v - lo) / (hi - lo) : 1) : null))
}

/*
 * 수 배열을 높이 0..1 로. 보초 값을 뺀 유한한 수가 둘 이상의 서로 다른 값이 아니면 null(높이 없음).
 * 수가 아닌 칸과 보초 값인 칸은 0
 */
export function heightsOf(values) {
  const floor = sentinelFloor(values)
  const fin = values.filter((v) => scaled(v, floor))
  if (fin.length < 2) return null
  const lo = Math.min(...fin), hi = Math.max(...fin)
  if (!(hi > lo)) return null
  return values.map((v) => (scaled(v, floor) ? (v - lo) / (hi - lo) : 0))
}

/*
 * 깊이 옵션 해석. 반환은 칸 순서의 높이 0..1 배열 또는 null(평면).
 * flat 이 true 면 null. height 경로가 있으면 그 값(flatten 으로 칸 순서로 편다), 없으면 fallback() 의 결과.
 */
export function resolveHeight(read, opts, flatten, fallback = null) {
  const o = opts || {}
  if (o.flat === true) return null
  if (typeof o.height === 'string') {
    const flat = flatten(need(read, o.height, ['list', 'table']))
    if (!flat) throw new BindError('BIND_KIND', o.height, 'height must have the same shape as the main value')
    return heightsOf(flat)
  }
  return fallback ? fallback() : null
}

/* 값이 모두 수(또는 null)이고 수가 있으면 true. 글자가 섞인 값은 높이로 쓰지 않는다 */
export function allNumeric(values) {
  let seen = false
  for (const v of values) {
    if (v === null || v === undefined) continue
    if (typeof v !== 'number') return false
    seen = true
  }
  return seen
}

/* 칸 글자. chars 이면 정수 값을 그 코드 포인트의 글자로. text 는 값 표기 함수(기본 fmt, 보초 값을 바꿔 쓰려면 sentinelText 의 결과) */
export function cellText(v, chars, text = fmt) {
  if (chars && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 0x110000) return String.fromCodePoint(v)
  return text(v)
}

/* 칸 하나의 채움, 외곽선, 점선 */
export function cellStyle(tag, rampT) {
  if (tag) return { fill: `st:${tag}`, stroke: STROKE_TAGS.has(tag) ? `st:${tag}` : undefined, dash: tag === 'reject' }
  if (typeof rampT === 'number') return { fill: { ramp: rampT } }
  return { fill: 'cell' }
}

/* 제목 줄 노드. 상자 맨 위 TITLE_H 높이에 놓는다. x 를 주면 그 자리(내용의 왼쪽 끝)에서 시작한다 */
export function titleNodes(props, box, env, fallback, x = box.x) {
  const title = props.title || fallback
  if (!title) return []
  return [{ key: env.key('title', 0), kind: 'text', x: Math.max(box.x, x), y: box.y + TITLE_H / 2, text: title, font: 'sans', size: 12, fill: 'muted' }]
}

/* 고른 프레임들의 props 에서 count(props) 의 최댓값. 표본이 없으면 fallback props 로 센다 */
export function peakOf(samples, fallback, count) {
  const list = Array.isArray(samples) && samples.length ? samples : fallback ? [fallback] : []
  return list.reduce((m, p) => Math.max(m, count(p) || 0), 0)
}

/* 값이 아직 기록되지 않았을 때의 안내 글 노드. flow 'hint': 값이 들어오면 전환 없이 바로 사라진다(들어오는 내용과 겹쳐 보이지 않게) */
export function emptyNode(area, env) {
  return { key: env.key('empty', 0), kind: 'text', x: area.x, y: area.y + 10, text: EMPTY_TEXT, font: 'sans', size: 12, fill: 'muted', flow: 'hint' }
}

// 빈 틀의 크기(px)
export const VOID_W = 84, VOID_H = 28

/*
 * 기록된 값이 빈 구조일 때의 빈 틀: 점선 테두리 칸 하나와 그 안의 VOID_TEXT. 아직 기록되지 않은 값(emptyNode)과 구분된다.
 * (x, y) 는 틀의 왼쪽 위다. 높이가 모자라면 그리지 않는다
 */
export function voidNodes(area, env, x = area.x, y = area.y) {
  if (area.h < 12) return []
  const h = Math.min(VOID_H, area.h), w = Math.min(VOID_W, Math.max(8, area.w))
  return [{ key: env.key('void', 0), kind: 'rect', x, y, w, h, fill: 'bg', stroke: 'muted', dash: true, text: VOID_TEXT, font: 'sans', size: 11, flow: 'hint' }]
}
