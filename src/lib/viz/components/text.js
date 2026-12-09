// text: 한 줄 글. scalar 값 하나를 제목 아래에 적는다. 기존 뷰 log 에 대응한다.
// props: { title, text, src: { values } }

import { fmt, TITLE_H } from '../../traceViews/style.js'
import { asBindResult, need, srcOf, titleNodes } from '../common.js'

export default {
  name: 'text',
  legacyType: 'log',
  area: 'side',
  weight: 0.5,
  options: { title: 'string', area: { enum: ['main', 'side'] } },

  // 제목과 글 한 줄의 높이
  cap() { return TITLE_H + 26 },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      const v = need(read, ref, ['scalar'])
      return { title: opts && typeof opts.title === 'string' ? opts.title : null, text: v === null ? null : fmt(v), src: { values: srcOf(ref) } }
    })
  },

  fromLegacy(decl, state) {
    return { title: decl.title || null, text: state.text == null ? null : String(state.text), src: { values: { view: decl.id } } }
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    if (!props.text) return out
    const y = props.title ? box.y + TITLE_H + 9 : box.y + Math.min(box.h / 2, 12)
    const node = { key: env.key('text', 0), kind: 'text', x: box.x, y, text: props.text, font: 'sans', size: 13, fill: 'fg' }
    if (props.src.values) node.src = { ...props.src.values, at: null }
    out.push(node)
    return out
  },
}
