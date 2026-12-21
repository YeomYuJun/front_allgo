// map: 키-값 표. 기존 뷰 map 에 대응한다. 값은 dict 또는 list(색인이 키, 빈 칸은 행에서 뺀다).
// list 의 빈 칸: null, undefined, false, '', 0 과 옵션 empty 에 준 값. marks 의 at/each 는 키(들)다.
// 없는 키에 붙은 mark 는 값 '-' 인 행으로 보인다. 한 열에 다 들어가지 않으면 열을 늘리고, 그래도 넘치면 +N.
// props: { title, rows: [{ key, value, tag, has }], src: { values } }

import { fmt, TITLE_H } from '../text.js'
import { asBindResult, need, srcOf, cellStyle, titleNodes, voidNodes, sentinelText, peakOf } from '../common.js'

const ROW = 24
const COL_MIN = 140, COL_GAP = 12

const keyStr = (k) => String(k)

function isEmptyCell(v, empty) {
  if (v === undefined || v === null || v === false || v === '' || v === 0) return true
  return empty !== undefined && v === empty
}

export default {
  name: 'map',
  legacyType: 'map',
  area: 'side',
  weight: 1.6,
  options: { title: 'string', area: { enum: ['main', 'side'] }, marks: 'marks', empty: 'number' },

  // 제목과 가장 많았던 행 수만큼의 높이
  cap({ props, samples } = {}) {
    return TITLE_H + Math.max(1, peakOf(samples, props, (p) => p.rows.length)) * ROW + 18
  },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      const o = opts || {}
      const got = need(read, ref, ['dict', 'list'])
      const kind = read(ref).kind
      const rows = []
      if (kind === 'dict') {
        for (const pair of got) if (Array.isArray(pair)) rows.push({ key: pair[0], value: pair.length > 1 ? pair[1] : null, tag: null, has: true })
      } else {
        got.forEach((v, i) => { if (!isEmptyCell(v, o.empty)) rows.push({ key: i, value: v, tag: null, has: true }) })
      }
      const byKey = new Map(rows.map((r) => [keyStr(r.key), r]))
      const mark = (k, tag) => {
        if (k === null || k === undefined || Array.isArray(k)) return
        const row = byKey.get(keyStr(k))
        if (row) row.tag = tag
        else { const r = { key: k, value: null, tag, has: false }; rows.push(r); byKey.set(keyStr(k), r) }
      }
      for (const m of Array.isArray(o.marks) ? o.marks : []) {
        if (!m || typeof m.tag !== 'string') continue
        if ('at' in m) mark(need(read, m.at, ['scalar']), m.tag)
        else if ('each' in m) for (const k of need(read, m.each, ['list'])) mark(k, m.tag)
      }
      return { title: typeof o.title === 'string' ? o.title : ref, rows, src: { values: srcOf(ref) } }
    })
  },

  fromLegacy(decl, state) {
    const rows = []
    for (const [k, e] of state.entries) rows.push({ key: e.key, value: e.value, tag: state.tags.get(k)?.tag ?? null, has: true })
    for (const [k, t] of state.tags) if (!state.entries.has(k)) rows.push({ key: t.key, value: null, tag: t.tag, has: false })
    return { title: decl.title || decl.id, rows, src: { values: { view: decl.id } } }
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const rows = props.rows
    // 기록된 빈 표: 빈 틀
    if (!rows.length) { out.push(...voidNodes(area, env)); return out }
    const text = sentinelText(rows.map((r) => r.value), env.sentinel)
    const fit = Math.max(1, Math.floor((area.h - 16) / ROW))
    const cols = rows.length > fit ? Math.max(1, Math.min(Math.ceil(rows.length / fit), Math.floor((area.w + COL_GAP) / (COL_MIN + COL_GAP)))) : 1
    const shown = Math.min(rows.length, fit * cols)
    const w = Math.min((area.w - COL_GAP * (cols - 1)) / cols, 320)
    const kw = Math.round(w * 0.42)
    const src = props.src.values
    for (let i = 0; i < shown; i++) {
      const r = rows[i]
      const x = area.x + Math.floor(i / fit) * (w + COL_GAP)
      const y = area.y + (i % fit) * ROW
      const k = keyStr(r.key)
      const style = cellStyle(r.tag)
      const kn = { key: env.key('key', k), kind: 'rect', x, y, w: kw - 1, h: ROW - 2, ...style, text: fmt(r.key), font: 'mono' }
      const vn = { key: env.key('value', k), kind: 'rect', x: x + kw, y, w: w - kw, h: ROW - 2, ...style, text: r.has ? text(r.value) : '-', font: 'mono' }
      for (const n of [kn, vn]) {
        if (r.tag) n.tag = r.tag
        if (src) n.src = { ...src, at: r.key }
        out.push(n)
      }
    }
    if (rows.length > shown) out.push({ key: env.key('more', 0), kind: 'text', x: area.x, y: area.y + Math.min(shown, fit) * ROW + 8, text: `+${rows.length - shown}`, size: 11, fill: 'muted' })
    return out
  },
}
