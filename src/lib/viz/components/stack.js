// stack: 세로 스택. list 의 0번이 바닥, 마지막이 top. 기존 뷰 stack 에 대응한다.
// 스칼라 행의 table 도 받아 행 하나를 원소 하나로 '(1, 2)' 꼴로 그린다. 넘치면 위쪽 원소만 그리고 아래에 +N.
// props: { title, values, tags, src: { values } }

import { fmt, TITLE_H } from '../../traceViews/style.js'
import { BindError, asBindResult, need, resolveCommon, srcOf, cellStyle, titleNodes, emptyNode } from '../common.js'

const ROW = 26
export const LIST_OPTIONS = { title: 'string', area: { enum: ['main', 'side'] }, marks: 'marks' }

/* 원소 글자. 행(배열)은 '(1, 2)' 꼴 */
export function itemText(v) {
  return Array.isArray(v) ? `(${v.map(fmt).join(', ')})` : fmt(v)
}

/*
 * list 값과 marks 옵션을 { title, values, tags, src } 로. stack, queue, heap 이 같이 쓴다.
 * rows 가 true 면 스칼라 행의 table 도 받는다(행 하나가 원소 하나). 행 안에 배열이 있으면 BIND_KIND
 */
export function listProps(ref, opts, read, { rows = false } = {}) {
  const values = need(read, ref, rows ? ['list', 'table'] : ['list'])
  if (rows && values.some((r) => Array.isArray(r) && r.some(Array.isArray))) throw new BindError('BIND_KIND', ref, `${ref} rows must hold scalars`)
  const n = values.length
  const common = resolveCommon(read, { title: opts && opts.title, marks: opts && opts.marks }, {
    n,
    idxKinds: ['scalar'],
    listKinds: ['list'],
    toIndex: (v) => (typeof v === 'number' ? v : -1),
    flatten: (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null),
  })
  return { title: common.title ?? ref, values: values.slice(), tags: common.tags, src: { values: srcOf(ref) } }
}

export default {
  name: 'stack',
  legacyType: 'stack',
  area: 'side',
  weight: 1.6,
  options: LIST_OPTIONS,

  fromValues(ref, opts, read) {
    return asBindResult(() => listProps(ref, opts, read, { rows: true }))
  },

  fromLegacy(decl, state) {
    return { title: decl.title || decl.id, values: state.items.slice(), tags: state.items.map(() => null), src: { values: { view: decl.id } } }
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const items = props.values
    if (!items.length) { if (area.h >= 20) out.push(emptyNode(area, env)); return out }
    const w = Math.max(8, Math.min(area.w - 40, 180))
    const fit = Math.max(0, Math.floor((area.h - 18) / ROW))
    const shown = Math.min(items.length, fit)
    const hidden = items.length - shown
    const bottom = area.y + area.h - (hidden ? 18 : 0)
    const src = props.src.values
    for (let s = 0; s < shown; s++) {
      const i = items.length - shown + s
      const y = bottom - (s + 1) * ROW
      const tag = props.tags[i]
      const node = { key: env.key('cell', i), kind: 'rect', x: area.x, y: y + 1, w, h: ROW - 2, ...cellStyle(tag), text: itemText(items[i]), font: 'mono' }
      if (tag) node.tag = tag
      if (src) node.src = { ...src, at: i }
      out.push(node)
      if (i === items.length - 1) out.push({ key: env.key('top', 0), kind: 'text', x: area.x + w + 6, y: y + ROW / 2, text: 'top', size: 11, fill: 'muted' })
    }
    if (hidden) out.push({ key: env.key('more', 0), kind: 'text', x: area.x, y: bottom + 9, text: `+${hidden}`, size: 11, fill: 'muted' })
    return out
  },
}
