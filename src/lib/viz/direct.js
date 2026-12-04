// 연출 계층: 장(구성 notes 마다 그 줄을 처음 지나는 프레임에서 시작)과 초점(프레임이 바꾼 이름을 읽는 구성 줄만 진하게).
// 설정 VITE_AI_DIRECT = off | on(기본 off). 개발 서버와 평가 하네스에서는 주소의 ?direct= 가 우선한다.

import { parseLine, checkFormat } from './compose.js'
import { getComponent } from './registry.js'

export const DIRECT = ['off', 'on']
// 초점 밖 줄의 노드 불투명도 배수
export const DIM = 0.35
const VIEW_REF_RE = /^@[A-Za-z_][A-Za-z0-9_]*$/

/* 연출 설정. env: VITE_AI_DIRECT 값, search: location.search, allowQuery: 주소 값을 받을지 */
export function directSetting(env, search = '', allowQuery = true) {
  const q = allowQuery ? new URLSearchParams(search || '').get('direct') : null
  if (DIRECT.includes(q)) return q
  return DIRECT.includes(env) ? env : 'off'
}

let resolved = null
/* 이 페이지의 연출 설정이 on 인가. 처음 부를 때 한 번 정한다 */
export function directOn() {
  if (resolved === null) {
    const env = import.meta.env || {}
    const search = typeof location !== 'undefined' ? location.search : ''
    resolved = directSetting(env.VITE_AI_DIRECT, search, !!env.DEV) === 'on'
  }
  return resolved
}

/*
 * 장 목록. replay: createReplay 결과({ total, line(k) }), notes: [{ afterLine, text }].
 * note 마다 frame.line 이 afterLine 인 첫 프레임 k 에서 장이 시작한다. 같은 프레임의 note 는 합친다.
 * 반환: [{ k, text, lines: [afterLine] }](k 순). 장이 둘 미만이면 빈 배열
 */
export function chapters(replay, notes) {
  if (!replay || !Array.isArray(notes) || !notes.length) return []
  const first = new Map()
  for (let k = 1; k <= replay.total; k++) {
    const ln = replay.line(k)
    if (Number.isInteger(ln) && !first.has(ln)) first.set(ln, k)
  }
  const byK = new Map()
  for (const n of notes) {
    if (!n || !Number.isInteger(n.afterLine) || typeof n.text !== 'string' || !n.text.trim()) continue
    const k = first.get(n.afterLine)
    if (!k) continue
    const ch = byK.get(k) || { k, texts: [], lines: [] }
    if (!ch.texts.includes(n.text.trim())) ch.texts.push(n.text.trim())
    if (!ch.lines.includes(n.afterLine)) ch.lines.push(n.afterLine)
    byK.set(k, ch)
  }
  const list = [...byK.values()].sort((a, b) => a.k - b.k).map((c) => ({ k: c.k, text: c.texts.join(' / '), lines: c.lines }))
  return list.length >= 2 ? list : []
}

/*
 * 구성 줄마다 참조한 이름과 뷰 id. 키트 렌더러의 줄 목록과 같게 파싱하지 못한 줄과 모르는 구성 요소는 뺀다.
 * 반환: [{ names: Set, views: Set }](렌더러 줄 색인 순)
 */
export function lineRefs(scene) {
  const out = []
  for (const text of Array.isArray(scene) ? scene : []) {
    let p
    try { p = parseLine(text) } catch { continue }
    const comp = getComponent(p.name)
    if (!comp) continue
    const paths = []
    checkFormat(p.arg, comp.arg || 'path', paths)
    const options = comp.options || {}
    for (const [key, val] of Object.entries(p.opts || {})) if (key in options) checkFormat(val, options[key], paths)
    const names = new Set(paths.map((s) => String(s).match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0]).filter(Boolean))
    const views = new Set(typeof p.arg === 'string' && VIEW_REF_RE.test(p.arg) ? [p.arg.slice(1)] : [])
    out.push({ names, views })
  }
  return out
}

const refsCache = new WeakMap()
/* 구성 객체마다 한 번 계산한 lineRefs */
export function refsOf(composition) {
  if (!composition || typeof composition !== 'object') return []
  let r = refsCache.get(composition)
  if (!r) { r = lineRefs(composition.scene); refsCache.set(composition, r) }
  return r
}

/*
 * 초점 줄 색인 집합. touched: replay.at(k).touched({ names, views }).
 * 바뀐 것이 없거나 모든 줄이 해당하거나 해당하는 줄이 없으면 null(초점 없음)
 */
export function focusSet(refs, touched) {
  const names = touched && touched.names, views = touched && touched.views
  if (!refs.length || ((!names || !names.size) && (!views || !views.size))) return null
  const set = new Set()
  refs.forEach((r, i) => {
    if ([...r.names].some((n) => names && names.has(n)) || [...r.views].some((v) => views && views.has(v))) set.add(i)
  })
  return set.size && set.size < refs.length ? set : null
}

/* 노드 key 의 줄 번호 접두(<line>:)가 focus 밖인 노드의 불투명도를 DIM 배로 줄인 새 배열 */
export function applyFocus(nodes, focus, dim = DIM) {
  if (!focus) return nodes
  return nodes.map((n) => {
    const m = typeof n.key === 'string' ? /^(\d+):/.exec(n.key) : null
    if (!m || focus.has(Number(m[1]))) return n
    return { ...n, opacity: (n.opacity ?? 1) * dim }
  })
}
