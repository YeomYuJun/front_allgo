// array: 가로 칸 배열. 위에 색인, 아래에 포인터. 기존 뷰 array1d 에 대응한다.
// props: { title, values, tags, pointers, labels, ramp, links, markers, chars, src }

import { fmt, TITLE_H } from '../../traceViews/style.js'
import { sortPointerNames } from '../../traceViews/layoutRules.js'
import { COMMON_OPTIONS, asBindResult, need, resolveCommon, srcOf, cellText, cellStyle, titleNodes, emptyNode } from '../common.js'

const PTR_H = 16

export default {
  name: 'array',
  legacyType: 'array1d',
  area: 'main',
  weight: 1,
  options: { ...COMMON_OPTIONS, chars: 'boolean' },

  // 제목, 색인 줄, 칸(최대 52), 포인터 두 줄까지의 높이
  cap() { return TITLE_H + 16 + 52 + 2 * PTR_H + 8 },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      const values = need(read, ref, ['list'])
      const n = values.length
      const common = resolveCommon(read, opts, {
        n,
        idxKinds: ['scalar'],
        listKinds: ['list'],
        toIndex: (v) => (typeof v === 'number' ? v : -1),
        flatten: (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null),
      })
      return {
        ...common,
        title: common.title ?? ref,
        values: values.slice(),
        chars: !!(opts && opts.chars),
        src: { ...common.src, values: srcOf(ref) },
      }
    })
  },

  fromLegacy(decl, state) {
    const n = decl.size || 0
    const names = sortPointerNames(Object.keys(state.pointers || {}))
    return {
      title: decl.title || decl.id,
      values: state.values.slice(0, n),
      tags: state.tags.slice(0, n),
      pointers: names.map((name) => ({ name, at: state.pointers[name], src: { view: decl.id } })),
      labels: null, ramp: null, links: [], markers: [], chars: false,
      src: { values: { view: decl.id }, labels: null, ramp: null },
    }
  },

  build(props, box, env) {
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const n = props.values.length
    if (!n) { const none = titleNodes(props, box, env); if (area.h >= 20) none.push(emptyNode(area, env)); return none }
    // 제목은 칸 줄의 왼쪽 끝에서 시작한다
    const out = titleNodes(props, box, env, undefined, area.x + (area.w - Math.min(60, area.w / n) * n) / 2)

    const byAt = new Map()
    for (const p of props.pointers) {
      if (!byAt.has(p.at)) byAt.set(p.at, [])
      byAt.get(p.at).push(p)
    }
    const ptrRows = Math.max(0, ...[...byAt.values()].map((l) => l.length))
    const cw = Math.min(60, area.w / n)
    const idxH = cw >= 18 ? 16 : 0
    const ch = Math.max(4, Math.min(52, Math.max(cw, 12), area.h - idxH - ptrRows * PTR_H))
    const x0 = area.x + (area.w - cw * n) / 2
    const y0 = area.y + idxH
    const gap = cw >= 6 ? 1 : 0
    const src = props.src || {}
    const at = (i) => (src.values ? { ...src.values, at: i } : undefined)
    const center = (i) => [x0 + (i + 0.5) * cw, y0 + ch / 2]

    for (let i = 0; i < n; i++) {
      const x = x0 + i * cw
      const tag = props.tags ? props.tags[i] : null
      const node = {
        key: env.key('cell', i), kind: 'rect', x, y: y0, w: cw - gap, h: ch,
        ...cellStyle(tag, props.ramp ? props.ramp[i] : null),
        text: cellText(props.values[i], props.chars), font: 'mono',
      }
      if (tag) node.tag = tag
      if (at(i)) node.src = at(i)
      out.push(node)
      if (idxH && (cw >= 26 || i % Math.ceil(26 / cw) === 0)) {
        out.push({ key: env.key('idx', i), kind: 'text', x: x + cw / 2, y: area.y + 8, text: String(i), size: 11, align: 'center', fill: 'muted' })
      }
      if (props.labels && cw >= 22 && ch >= 22) {
        const t = fmt(props.labels[i])
        if (t) {
          const lab = { key: env.key('label', i), kind: 'text', x: x + 3, y: y0 + 7, text: t, size: 9, fill: 'muted', z: 1 }
          if (src.labels) lab.src = { ...src.labels, at: i }
          out.push(lab)
        }
      }
    }

    for (const [i, list] of byAt) {
      const cx = x0 + (i + 0.5) * cw
      const ty = y0 + ch + 2
      list.forEach((p, r) => {
        const s = p.src ? { ...p.src, at: i } : undefined
        if (r === 0) {
          const tri = { key: env.key('ptr', p.name), kind: 'path', points: [[cx, ty], [cx - 4, ty + 5], [cx + 4, ty + 5]], closed: true, fill: 'st:compare', z: 1 }
          if (s) tri.src = s
          out.push(tri)
        }
        const label = { key: env.key('ptrname', p.name), kind: 'text', x: cx, y: ty + 12 + r * PTR_H, text: p.name, size: 11, align: 'center', fill: 'st:compare', z: 1 }
        if (s) label.src = s
        out.push(label)
      })
    }

    props.links.forEach((l, j) => {
      const [ax, ay] = center(l.from), [bx, by] = center(l.to)
      const d = Math.hypot(bx - ax, by - ay) || 1
      const cut = Math.min(cw * 0.3, d / 3)
      const ux = (bx - ax) / d, uy = (by - ay) / d
      out.push({ key: env.key('link', j), kind: 'arrow', x1: ax + ux * cut, y1: ay + uy * cut, x2: bx - ux * cut, y2: by - uy * cut, stroke: 'accent', size: 1.5, z: 2 })
    })

    props.markers.forEach((m, j) => {
      const x = x0 + m.at * cw
      out.push({ key: env.key('marker', j), kind: 'text', x: x + cw - gap - 3, y: y0 + 7, text: m.text, font: 'sans', size: 10, align: 'right', fill: 'accent', z: 3 })
    })
    return out
  },
}
