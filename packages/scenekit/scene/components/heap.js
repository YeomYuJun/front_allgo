// heap: 위에 배열, 아래에 같은 원소의 완전 이진 트리. list 는 힙 순서이고 길이가 크기다. 기존 뷰 heap 에 대응한다.
// props: { title, values, tags, src: { values } }

import { TITLE_H } from '../text.js'
import { asBindResult, cellStyle, titleNodes, voidNodes, sentinelText } from '../common.js'
import { LIST_OPTIONS, listProps } from './stack.js'

export default {
  name: 'heap',
  legacyType: 'heap',
  area: 'main',
  weight: 2.5,
  options: LIST_OPTIONS,

  fromValues(ref, opts, read) {
    return asBindResult(() => listProps(ref, opts, read))
  },

  // recent: { k, ops }. 직전 프레임의 heap.set, heap.swap 이 건드린 칸은 compare
  fromLegacy(decl, state, recent) {
    const n = state.size
    const hot = new Set()
    for (const f of (recent && recent.ops) || []) {
      if (!f || !f.args || f.args.v !== decl.id) continue
      if (f.op === 'heap.set') hot.add(f.args.at)
      else if (f.op === 'heap.swap') { hot.add(f.args.i); hot.add(f.args.j) }
    }
    const values = state.values.slice(0, n)
    return { title: decl.title || decl.id, values, tags: values.map((_, i) => (hot.has(i) ? 'compare' : null)), src: { values: { view: decl.id } } }
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const vals = props.values
    const n = vals.length
    // 기록된 빈 힙: 빈 틀
    if (!n) { out.push(...voidNodes(area, env)); return out }
    const text = sentinelText(vals, env.sentinel)
    const src = props.src.values
    const withSrc = (node, i) => { if (src) node.src = { ...src, at: i }; const t = props.tags[i]; if (t) node.tag = t; return node }

    const cw = Math.min(40, area.w / n)
    const ah = Math.max(4, Math.min(28, cw))
    const x0 = area.x + (area.w - cw * n) / 2
    for (let i = 0; i < n; i++) {
      out.push(withSrc({ key: env.key('cell', i), kind: 'rect', x: x0 + i * cw, y: area.y + 14, w: cw - (cw >= 6 ? 1 : 0), h: ah, ...cellStyle(props.tags[i]), text: text(vals[i]), font: 'mono' }, i))
      if (cw >= 18) out.push({ key: env.key('idx', i), kind: 'text', x: x0 + (i + 0.5) * cw, y: area.y + 6, text: String(i), size: 11, align: 'center', fill: 'muted' })
    }

    const levels = Math.floor(Math.log2(n)) + 1
    const ty = area.y + 14 + ah + 16
    const th = area.h - (ty - area.y)
    if (th < 30) return out
    const r = Math.max(3, Math.min(15, area.w / (2 ** (levels - 1) * 2.4), th / (levels * 3)))
    const at = (i) => {
      const d = Math.floor(Math.log2(i + 1))
      const idx = i + 1 - 2 ** d
      return { x: area.x + ((idx + 0.5) / 2 ** d) * area.w, y: ty + r + (levels === 1 ? 0 : (d / (levels - 1)) * (th - 2 * r - 4)) }
    }
    for (let i = 1; i < n; i++) {
      const a = at((i - 1) >> 1), b = at(i)
      out.push({ key: env.key('edge', i), kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: 'muted', size: 1 })
    }
    for (let i = 0; i < n; i++) {
      const p = at(i)
      out.push(withSrc({ key: env.key('node', i), kind: 'circle', cx: p.x, cy: p.y, r, ...cellStyle(props.tags[i]), text: text(vals[i]), font: 'mono', z: 1 }, i))
    }
    return out
  },
}
