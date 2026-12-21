// queue: 가로 큐·덱. list 의 0번이 front. 기존 뷰 queue 에 대응한다.
// 스칼라 행의 table 도 받아 행 하나를 원소 하나로 '(1, 2)' 꼴로 그린다. 칸 폭은 가장 긴 원소 글자에 맞춘다(44~96).
// 넘치면 앞쪽 원소만 그리고 뒤에 +N.
// props: { title, values, tags, src: { values } }

import { TITLE_H } from '../text.js'
import { asBindResult, cellStyle, titleNodes, voidNodes, sentinelText } from '../common.js'
import { LIST_OPTIONS, listProps, itemText } from './stack.js'

const CW_MIN = 44, CW_MAX = 96, CHAR_W = 7.8

export default {
  name: 'queue',
  legacyType: 'queue',
  area: 'side',
  weight: 1,
  options: LIST_OPTIONS,

  // 제목, 칸 한 줄, front/back 글자의 높이
  cap() { return TITLE_H + 32 + 24 },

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
    // 기록된 빈 큐: 빈 틀
    if (!items.length) { out.push(...voidNodes(area, env)); return out }
    const text = sentinelText(items, env.sentinel)
    const texts = items.map((v) => itemText(v, text))
    const CW = Math.round(Math.min(CW_MAX, Math.max(CW_MIN, Math.max(...texts.map((t) => t.length)) * CHAR_W + 10)))
    const h = Math.max(4, Math.min(32, area.h - 16))
    const fit = Math.max(0, Math.floor((area.w - 36) / CW))
    const shown = Math.min(items.length, fit)
    const src = props.src.values
    for (let i = 0; i < shown; i++) {
      const tag = props.tags[i]
      // flow 'shift': 맨 앞이 빠지면 전환이 나머지 칸을 한 칸씩 앞으로 움직여 그린다
      const node = { key: env.key('cell', i), kind: 'rect', x: area.x + i * CW, y: area.y, w: CW - 2, h, ...cellStyle(tag), text: texts[i], font: 'mono', flow: 'shift' }
      if (tag) node.tag = tag
      if (src) node.src = { ...src, at: i }
      out.push(node)
    }
    if (shown) {
      out.push({ key: env.key('end', 'front'), kind: 'text', x: area.x + CW / 2, y: area.y + h + 8, text: 'front', size: 11, align: 'center', fill: 'muted' })
      if (shown === items.length && shown > 1) out.push({ key: env.key('end', 'back'), kind: 'text', x: area.x + (shown - 0.5) * CW, y: area.y + h + 8, text: 'back', size: 11, align: 'center', fill: 'muted' })
    }
    if (items.length > shown) out.push({ key: env.key('more', 0), kind: 'text', x: area.x + shown * CW + 4, y: area.y + h / 2, text: `+${items.length - shown}`, size: 11, fill: 'muted' })
    return out
  },
}
