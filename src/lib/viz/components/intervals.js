// intervals: 수직선 위 구간. 둥근 막대, reject 표시된 구간의 빗금, 이름 붙은 sweep 세로선. 기존 뷰 intervals 에 대응한다.
// 값은 table([s, e, ...] 행) 또는 records(옵션 s, e 의 필드 이름, 기본 's', 'e'). 행 색인이 구간 id 다.
// 범위는 옵션 min/max, 없으면 지금 구간과 sweep 에서 정한다. 구간은 id 순서대로 겹치지 않는 줄에 놓는다.
// props: { title, items: [{ id, s, e, tag }], sweep, sweepLabel, min, max, src: { values, sweep } }

import { fmt, TITLE_H } from '../../traceViews/style.js'
import { BindError, asBindResult, need, resolveCommon, srcOf, cellStyle, titleNodes, emptyNode } from '../common.js'

const BAR = 16, GAP = 6, AXIS = 22, HATCH = 7, PAD = 12

const num = (v) => typeof v === 'number' && Number.isFinite(v)

/* 범위와 줄 배치. 반환 { lo, hi, lane: Map<id, 줄>, lanes } */
export function intervalLayout(items, sweep, min, max) {
  let lo = min, hi = max
  if (!num(lo)) lo = Math.min(...items.map((it) => Math.min(it.s, it.e)), num(sweep) ? sweep : Infinity)
  if (!num(hi)) hi = Math.max(...items.map((it) => Math.max(it.s, it.e)), num(sweep) ? sweep : -Infinity)
  if (!num(lo) || !num(hi)) { lo = 0; hi = 1 }
  if (lo === hi) { lo -= 1; hi += 1 }
  const ends = []
  const lane = new Map()
  for (const it of items) {
    const s = Math.min(it.s, it.e), e = Math.max(it.s, it.e)
    let l = ends.findIndex((end) => end < s)
    if (l < 0) { l = ends.length; ends.push(e) } else ends[l] = e
    lane.set(String(it.id), l)
  }
  return { lo, hi, lane, lanes: Math.max(1, ends.length) }
}

/*
 * build 가 쓸 배치. 고정 배치가 있으면 그 범위와 줄을 쓰고, 고정 배치에 없는 구간은 지금 props 로 정한 줄을 쓴다.
 * 고정 범위 밖의 구간이나 sweep 이 있으면 범위를 넓힌다.
 */
export function layoutFor(props, fixed) {
  const cur = intervalLayout(props.items, props.sweep, props.min, props.max)
  if (!fixed || !num(fixed.lo) || !num(fixed.hi)) return cur
  const lane = new Map(cur.lane)
  let lanes = Math.max(1, fixed.lanes || 1)
  for (const it of props.items) {
    const l = fixed.lane && fixed.lane[String(it.id)]
    if (Number.isInteger(l)) lane.set(String(it.id), l)
    lanes = Math.max(lanes, (lane.get(String(it.id)) ?? 0) + 1)
  }
  const ends = props.items.flatMap((it) => [it.s, it.e]).concat(num(props.sweep) ? [props.sweep] : [])
  return { lo: Math.min(fixed.lo, ...ends), hi: Math.max(fixed.hi, ...ends), lane, lanes }
}

/* 막대 안의 빗금 선분. 기울기 -1 선을 HATCH 간격으로 긋고 막대 좌우 경계에서 자른다 */
export function hatchSegments(x1, x2, y, h) {
  const segs = []
  for (let xx = x1 - h; xx < x2; xx += HATCH) {
    const t0 = Math.max(0, x1 - xx), t1 = Math.min(h, x2 - xx)
    if (t1 - t0 < 1) continue
    segs.push([xx + t0, y + h - t0, xx + t1, y + h - t1])
  }
  return segs
}

export default {
  name: 'intervals',
  legacyType: 'intervals',
  area: 'main',
  weight: 2,
  options: {
    title: 'string', area: { enum: ['main', 'side'] }, marks: 'marks',
    s: 'string', e: 'string', sweep: 'path', sweepLabel: 'string', min: 'number', max: 'number',
  },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      const o = opts || {}
      const raw = need(read, ref, ['table', 'records', 'list'])
      const sf = typeof o.s === 'string' ? o.s : 's', ef = typeof o.e === 'string' ? o.e : 'e'
      const items = []
      raw.forEach((row, i) => {
        const pair = Array.isArray(row) ? [row[0], row[1]] : row && typeof row === 'object' ? [row[sf], row[ef]] : null
        if (!pair) throw new BindError('BIND_KIND', ref, `${ref} must be a table of [s, e] rows or records with ${sf}, ${ef}`)
        if (num(pair[0]) && num(pair[1])) items.push({ id: i, s: pair[0], e: pair[1], tag: null })
      })
      const n = raw.length
      const common = resolveCommon(read, { title: o.title, marks: o.marks }, {
        n,
        idxKinds: ['scalar'],
        listKinds: ['list'],
        toIndex: (v) => (typeof v === 'number' ? v : -1),
        flatten: (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null),
      })
      for (const it of items) it.tag = common.tags[it.id]
      let sweep = null
      if (typeof o.sweep === 'string') {
        const v = need(read, o.sweep, ['scalar'])
        sweep = num(v) ? v : null
      }
      return {
        title: common.title ?? ref,
        items,
        sweep,
        sweepLabel: typeof o.sweepLabel === 'string' ? o.sweepLabel : typeof o.sweep === 'string' ? o.sweep : null,
        min: num(o.min) ? o.min : null,
        max: num(o.max) ? o.max : null,
        src: { values: srcOf(ref), sweep: srcOf(o.sweep) },
      }
    })
  },

  fromLegacy(decl, state) {
    const items = [...state.items.values()].map((it) => ({ id: it.id, s: it.s, e: it.e, tag: it.tag || null }))
    return {
      title: decl.title || decl.id,
      items,
      sweep: num(state.sweep) ? state.sweep : null,
      sweepLabel: null,
      min: num(decl.min) ? decl.min : null,
      max: num(decl.max) ? decl.max : null,
      src: { values: { view: decl.id }, sweep: { view: decl.id } },
    }
  },

  // 고정 배치: 마지막 프레임 props 의 축 범위와 구간 id 별 줄. { lo, hi, lanes, lane: { id: 줄 } }
  layout(props) {
    const l = intervalLayout(props.items, props.sweep, props.min, props.max)
    return { lo: l.lo, hi: l.hi, lanes: l.lanes, lane: Object.fromEntries(l.lane) }
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const items = props.items
    if (!items.length && props.sweep === null) { if (area.h >= 20) out.push(emptyNode(area, env)); return out }
    const { lo, hi, lane, lanes } = layoutFor(props, env.layout)
    const X = (v) => area.x + PAD + ((v - lo) / (hi - lo)) * Math.max(0, area.w - 2 * PAD)
    const top = area.y + (props.sweepLabel && props.sweep !== null ? 14 : 0)
    const bh = Math.max(4, Math.min(BAR, (area.y + area.h - AXIS - top) / lanes - GAP))
    const src = props.src

    for (const it of items) {
      const l = lane.get(String(it.id)) ?? 0
      const x1 = X(Math.min(it.s, it.e)), x2 = X(Math.max(it.s, it.e))
      const y = top + l * (bh + GAP)
      const w = Math.max(2, x2 - x1)
      const id = String(it.id)
      const bar = { key: env.key('bar', id), kind: 'rect', x: x1, y, w, h: bh, radius: Math.min(6, bh / 2), ...cellStyle(it.tag), text: fmt(it.id), font: 'mono' }
      if (it.tag) bar.tag = it.tag
      if (src.values) bar.src = { ...src.values, at: it.id }
      out.push(bar)
      if (it.tag === 'reject') {
        hatchSegments(x1, x1 + w, y, bh).forEach(([a, b, c, d], j) => {
          out.push({ key: env.key(`hatch${id}`, j), kind: 'line', x1: a, y1: b, x2: c, y2: d, stroke: 'st:reject', size: 1, opacity: 0.6, z: 1 })
        })
      }
    }

    const axisY = area.y + area.h - AXIS + 4
    out.push({ key: env.key('axis', 0), kind: 'line', x1: X(lo), y1: axisY, x2: X(hi), y2: axisY, stroke: 'muted', size: 1 })
    for (let t = 0; t <= 4; t++) {
      const v = lo + ((hi - lo) * t) / 4
      out.push({ key: env.key('tick', t), kind: 'line', x1: X(v), y1: axisY, x2: X(v), y2: axisY + 4, stroke: 'muted', size: 1 })
      out.push({ key: env.key('ticklabel', t), kind: 'text', x: X(v), y: axisY + 12, text: fmt(v), size: 11, align: 'center', fill: 'muted' })
    }

    if (props.sweep !== null) {
      const sx = X(props.sweep)
      const line = { key: env.key('sweep', 0), kind: 'line', x1: sx, y1: top, x2: sx, y2: axisY, stroke: 'st:compare', size: 1.5, dash: true, z: 2 }
      if (src.sweep) line.src = { ...src.sweep, at: null }
      out.push(line)
      if (props.sweepLabel) {
        const lab = { key: env.key('sweeplabel', 0), kind: 'text', x: sx, y: area.y + 6, text: props.sweepLabel, size: 10, align: 'center', fill: 'st:compare', z: 2 }
        if (src.sweep) lab.src = { ...src.sweep, at: null }
        out.push(lab)
      }
    }
    return out
  },
}
