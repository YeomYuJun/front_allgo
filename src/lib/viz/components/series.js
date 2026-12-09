// series: 기록한 수 값이 프레임에 따라 변한 이력을 계단 꼴 선으로 그린다. 가로축은 프레임 번호, 세로축은 값. 대응하는 기존 뷰는 없다.
// 첫 인자는 scalar 경로 목록(경로 하나도 받는다). 이력은 fromValues 의 네 번째 인자 { k, history(path) } 가 준다(없으면 지금 값만).
// props: { title, k, lines: [{ name, points: [[k, v]...], now }], src: { values: [{ name }] } }

import { fmt, TITLE_H } from '../../traceViews/style.js'
import { BindError, asBindResult, need, srcOf, titleNodes, emptyNode } from '../common.js'
import { niceStep } from './plane.js'

export const MAX_LINES = 6

/* 그릴 수 있는 수. 유한한 수, 정수 표기 문자열(BigInt 기록값), 참·거짓(1, 0)만 받고 나머지는 null */
export function numOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'boolean') return v ? 1 : 0
  if (typeof v === 'string' && /^-?\d{1,300}$/.test(v)) return Number(v)
  return null
}

/* [[k, 값]...] 이력에서 수가 아닌 값과 직전과 같은 값을 뺀다 */
export function numericPoints(points) {
  const out = []
  for (const p of Array.isArray(points) ? points : []) {
    const v = numOf(p[1])
    if (v !== null && (!out.length || out[out.length - 1][1] !== v)) out.push([p[0], v])
  }
  return out
}

function rangeOf(lines) {
  const ys = lines.flatMap((l) => l.points.map((p) => p[1]))
  if (!ys.length) return { ymin: 0, ymax: 1 }
  const lo = Math.min(...ys), hi = Math.max(...ys)
  return lo === hi ? { ymin: lo - 1, ymax: hi + 1 } : { ymin: lo, ymax: hi }
}

export default {
  name: 'series',
  legacyType: null,
  area: 'main',
  weight: 2,
  arg: { oneOf: ['path', { list: 'path' }] },
  options: { title: 'string', area: { enum: ['main', 'side'] } },

  fromValues(ref, opts, read, ctx) {
    return asBindResult(() => {
      const paths = typeof ref === 'string' ? [ref] : ref
      if (!Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string')) {
        throw new BindError('BIND_KIND', null, 'series needs a list of paths')
      }
      const k = ctx && Number.isInteger(ctx.k) ? ctx.k : 0
      const lines = paths.slice(0, MAX_LINES).map((p) => {
        const now = need(read, p, ['scalar'])
        const hist = ctx && typeof ctx.history === 'function' ? ctx.history(p) : null
        return { name: p, now, points: numericPoints(hist || [[k, now]]) }
      })
      return { title: opts && typeof opts.title === 'string' ? opts.title : null, k, lines, src: { values: paths.map(srcOf) } }
    })
  },

  fromLegacy() { return null },

  // 마지막 프레임의 props 는 실행 전체의 이력을 갖는다. 그 범위로 두 축을 고정한다
  layout(props) { return { kmax: Math.max(1, props.k), ...rangeOf(props.lines) } },

  build(props, box, env) {
    const out = titleNodes(props, box, env, 'series')
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    if (!props.lines.some((l) => l.points.length)) { if (area.h >= 20) out.push(emptyNode(area, env)); return out }
    const L = env.layout && Number.isFinite(env.layout.ymin) ? env.layout : { kmax: Math.max(1, props.k), ...rangeOf(props.lines) }
    // 여백: 왼쪽은 값 눈금 글자, 위는 이름과 지금 값, 아래는 프레임 번호
    const padL = 44, padT = 18, padB = 16, padR = 8
    const iw = Math.max(1, area.w - padL - padR), ih = Math.max(1, area.h - padT - padB)
    const x0 = area.x + padL, y0 = area.y + padT
    const X = (k) => x0 + (Math.min(k, L.kmax) / L.kmax) * iw
    const Y = (v) => y0 + ih - ((v - L.ymin) / (L.ymax - L.ymin)) * ih

    out.push({ key: env.key('axis', 'x'), kind: 'line', x1: x0, y1: y0 + ih, x2: x0 + iw, y2: y0 + ih, stroke: 'muted', size: 1 })
    out.push({ key: env.key('axis', 'y'), kind: 'line', x1: x0, y1: y0, x2: x0, y2: y0 + ih, stroke: 'muted', size: 1 })
    const step = niceStep(L.ymax - L.ymin, Math.max(2, Math.min(5, Math.floor(ih / 28))))
    const digits = Math.max(0, -Math.floor(Math.log10(step)))
    for (let v = Math.ceil(L.ymin / step) * step; v <= L.ymax + step * 1e-9; v += step) {
      const t = Number(v.toFixed(digits))
      out.push({ key: env.key('ytick', t), kind: 'line', x1: x0 - 3, y1: Y(t), x2: x0, y2: Y(t), stroke: 'muted', size: 1 })
      out.push({ key: env.key('ynum', t), kind: 'text', x: x0 - 6, y: Y(t), text: fmt(t), size: 10, align: 'right', fill: 'muted' })
    }
    out.push({ key: env.key('xnum', 0), kind: 'text', x: x0, y: y0 + ih + 9, text: '0', size: 10, align: 'center', fill: 'muted' })
    out.push({ key: env.key('xnum', 1), kind: 'text', x: x0 + iw, y: y0 + ih + 9, text: String(L.kmax), size: 10, align: 'right', fill: 'muted' })
    // 지금 프레임의 세로선
    out.push({ key: env.key('now', 0), kind: 'line', x1: X(props.k), y1: y0, x2: X(props.k), y2: y0 + ih, stroke: 'muted', size: 1, dash: true })

    let lx = x0
    props.lines.forEach((l, j) => {
      const color = j ? { series: j + 2 } : 'accent'
      const s = props.src && props.src.values[j]
      const label = `${l.name} ${fmt(l.now)}`
      const name = { key: env.key('name', l.name), kind: 'text', x: lx, y: area.y + 8, text: label, size: 11, fill: color, z: 2 }
      if (s) name.src = { ...s, at: null }
      out.push(name)
      lx += label.length * 6.8 + 14
      if (!l.points.length) return
      // 값이 바뀐 프레임에서 꺾이는 계단 선. 마지막 값은 지금 프레임까지 잇는다
      const pts = []
      l.points.forEach(([k, v], i) => {
        if (i) pts.push([X(k), Y(l.points[i - 1][1])])
        pts.push([X(k), Y(v)])
      })
      const last = l.points[l.points.length - 1]
      pts.push([X(Math.max(props.k, last[0])), Y(last[1])])
      const line = { key: env.key('line', l.name), kind: 'path', points: pts, closed: false, stroke: color, size: 2, z: 1 }
      if (s) line.src = { ...s, at: null }
      out.push(line)
      out.push({ key: env.key('dot', l.name), kind: 'circle', cx: X(Math.max(props.k, last[0])), cy: Y(last[1]), r: 3.5, fill: color, z: 2 })
    })
    return out
  },
}
