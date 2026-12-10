// plane: 좌표평면의 점, 선분, 다각형. 축과 눈금을 그리고 x, y 축척을 같게 둔다. 대응하는 기존 뷰는 없다.
// 첫 인자: 점의 경로(table 의 [x, y] 행 또는 x, y 필드 records). segments 는 점 색인 쌍 table, polygon 은 점 색인 list,
// polylines 는 점 색인 list 경로의 배열(각각 열린 꺾은선).
// props: { title, xs, ys, zs(점마다 세 번째 좌표 또는 null), tags, labels, markers, segments, polygon, polylines: [{ points, src }], src }
// 깊이: 점이 [x, y, z] 행이거나 x, y, z 필드 records 이거나 height 옵션이 있으면 점이 z 만큼 떠오른다(x, y 와 같은 축척).

import { fmt, TITLE_H } from '../text.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS, BindError, asBindResult, need, resolveCommon, srcOf, titleNodes, emptyNode } from '../common.js'

const { title, area, marks, markers, labels } = COMMON_OPTIONS

const fin = (v) => typeof v === 'number' && Number.isFinite(v)

/* 점 값을 [xs, ys] 로. 좌표가 유한한 수가 아니면 null 칸 */
export function toPoints(v) {
  if (!Array.isArray(v)) return null
  const xs = [], ys = []
  for (const p of v) {
    if (Array.isArray(p)) { xs.push(fin(p[0]) ? p[0] : null); ys.push(fin(p[1]) ? p[1] : null) }
    else if (p && typeof p === 'object') { xs.push(fin(p.x) ? p.x : null); ys.push(fin(p.y) ? p.y : null) }
    else return null
  }
  return [xs, ys]
}

/* 점 값의 세 번째 좌표(행의 2번 칸 또는 z 필드). 유한한 수가 하나도 없으면 null */
export function toDepths(v) {
  if (!Array.isArray(v)) return null
  const zs = v.map((p) => (Array.isArray(p) ? p[2] : p && typeof p === 'object' ? p.z : null)).map((z) => (fin(z) ? z : null))
  return zs.some((z) => z !== null) ? zs : null
}

/* 데이터 축 범위. 점이 없으면 -1..1, 폭이 0 인 축은 값 +-1 */
export function dataRange(xs, ys) {
  const fx = xs.filter(fin), fy = ys.filter(fin)
  const span = (a) => {
    if (!a.length) return [-1, 1]
    const lo = Math.min(...a), hi = Math.max(...a)
    return lo === hi ? [lo - 1, hi + 1] : [lo, hi]
  }
  const [xmin, xmax] = span(fx), [ymin, ymax] = span(fy)
  return { xmin, xmax, ymin, ymax }
}

/* 눈금 간격: 범위를 약 count 칸으로 나누는 1, 2, 5 x 10^k */
export function niceStep(range, count = 5) {
  if (!(range > 0)) return 1
  const raw = range / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const f = raw / mag
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag
}

/* 눈금 값. 부동소수 오차를 간격의 자릿수로 정리한다 */
function ticks(lo, hi, step) {
  const out = []
  const digits = Math.max(0, -Math.floor(Math.log10(step)))
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(digits)))
  return out
}

const pairOf = (row, n) => Array.isArray(row) && row.length >= 2 && [row[0], row[1]].every((i) => Number.isInteger(i) && i >= 0 && i < n)

export default {
  name: 'plane',
  legacyType: null,
  area: 'main',
  weight: 3,
  options: { title, area, marks, markers, labels, segments: 'path', polygon: 'path', polylines: { list: 'path' }, ...DEPTH_OPTIONS },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      const o = opts || {}
      const raw = need(read, ref, ['table', 'records', 'list'])
      const pts = toPoints(raw)
      if (!pts) throw new BindError('BIND_KIND', ref, `${ref} must be [x, y] rows or records with x and y`)
      const [xs, ys] = pts
      const n = xs.length
      const common = resolveCommon(read, { title: o.title, marks: o.marks, markers: o.markers, labels: o.labels }, {
        n,
        idxKinds: ['scalar'],
        listKinds: ['list'],
        toIndex: (v) => (typeof v === 'number' ? v : -1),
        flatten: (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null),
      })
      const segments = typeof o.segments === 'string'
        ? need(read, o.segments, ['table', 'list']).filter((r) => pairOf(r, n)).map((r) => [r[0], r[1]])
        : []
      const polygon = typeof o.polygon === 'string'
        ? need(read, o.polygon, ['list']).filter((i) => Number.isInteger(i) && i >= 0 && i < n)
        : null
      const polylines = (Array.isArray(o.polylines) ? o.polylines : []).map((p) => ({
        points: need(read, p, ['list']).filter((i) => Number.isInteger(i) && i >= 0 && i < n),
        src: srcOf(p),
      }))
      // 세 번째 좌표: height 경로(점마다 수 하나), 없으면 점 값의 z
      let zs = null
      if (o.flat !== true) {
        if (typeof o.height === 'string') {
          const h = need(read, o.height, ['list'])
          if (h.length !== n) throw new BindError('BIND_KIND', o.height, 'height must have one entry per point')
          zs = h.map((z) => (fin(z) ? z : null))
        } else zs = toDepths(raw)
      }
      return {
        title: common.title ?? ref,
        xs, ys, zs,
        tags: common.tags, labels: common.labels, markers: common.markers,
        segments, polygon, polylines,
        src: { values: srcOf(ref), labels: common.src.labels, segments: srcOf(o.segments), polygon: srcOf(o.polygon) },
      }
    })
  },

  fromLegacy() { return null },

  layout(props) {
    const fz = (props.zs || []).filter(fin)
    const range = dataRange(props.xs, props.ys)
    return fz.length ? { ...range, zmin: Math.min(...fz), zmax: Math.max(...fz) } : range
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env)
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const n = props.xs.length
    if (!n) { if (area.h >= 20) out.push(emptyNode(area, env)); return out }
    const L = env.layout && fin(env.layout.xmin) ? env.layout : dataRange(props.xs, props.ys)
    // 여백: 왼쪽은 y 눈금 글자, 아래는 x 눈금 글자 자리
    const padL = 34, padB = 18, pad = 8
    const iw = Math.max(1, area.w - padL - pad), ih = Math.max(1, area.h - padB - pad)
    const xr = L.xmax - L.xmin, yr = L.ymax - L.ymin
    const s = Math.min(iw / xr, ih / yr) / 1.08
    const cx0 = area.x + padL + iw / 2, cy0 = area.y + pad + ih / 2
    const mx = (L.xmin + L.xmax) / 2, my = (L.ymin + L.ymax) / 2
    const X = (x) => cx0 + (x - mx) * s
    const Y = (y) => cy0 - (y - my) * s
    // 보이는 데이터 범위(같은 축척이라 한 축은 범위보다 넓다)
    const vx0 = mx - iw / 2 / s, vx1 = mx + iw / 2 / s, vy0 = my - ih / 2 / s, vy1 = my + ih / 2 / s

    const step = niceStep(Math.max(xr, yr))
    const ax = vy0 <= 0 && 0 <= vy1 ? Y(0) : area.y + pad + ih
    const ay = vx0 <= 0 && 0 <= vx1 ? X(0) : area.x + padL
    out.push({ key: env.key('axis', 'x'), kind: 'line', x1: area.x + padL, y1: ax, x2: area.x + padL + iw, y2: ax, stroke: 'muted', size: 1 })
    out.push({ key: env.key('axis', 'y'), kind: 'line', x1: ay, y1: area.y + pad, x2: ay, y2: area.y + pad + ih, stroke: 'muted', size: 1 })
    // 두 축이 만나는 자리의 눈금 글자는 축선 위에 놓이므로 따로 둔다. 원점이면 '0' 하나를 왼쪽 아래에 쓴다
    const onY = (v) => Math.abs(X(v) - ay) < 1, onX = (v) => Math.abs(Y(v) - ax) < 1
    const xs = ticks(vx0, vx1, step), ys = ticks(vy0, vy1, step)
    const origin = xs.some((v) => v === 0 && onY(v)) && ys.some((v) => v === 0 && onX(v))
    const ylabX = Math.max(ay - 9, area.x + 2 + 28), xlabY = Math.min(ax + 11, area.y + area.h - 4)
    for (const v of xs) {
      out.push({ key: env.key('xtick', v), kind: 'line', x1: X(v), y1: ax - 3, x2: X(v), y2: ax + 3, stroke: 'muted', size: 1 })
      if (origin && v === 0) continue
      const cross = onY(v)
      out.push({ key: env.key('xnum', v), kind: 'text', x: cross ? X(v) + 4 : X(v), y: xlabY, text: fmt(v), size: 10, align: cross ? 'left' : 'center', fill: 'muted' })
    }
    for (const v of ys) {
      out.push({ key: env.key('ytick', v), kind: 'line', x1: ay - 3, y1: Y(v), x2: ay + 3, y2: Y(v), stroke: 'muted', size: 1 })
      if (origin && v === 0) continue
      out.push({ key: env.key('ynum', v), kind: 'text', x: ylabX, y: onX(v) ? Y(v) - 8 : Y(v), text: fmt(v), size: 10, align: 'right', fill: 'muted' })
    }
    if (origin) out.push({ key: env.key('origin', 0), kind: 'text', x: ylabX, y: xlabY, text: '0', size: 10, align: 'right', fill: 'muted' })

    const src = props.src || {}
    const ok = (i) => fin(props.xs[i]) && fin(props.ys[i])
    // 점 i 가 떠오르는 높이(px). 가장 낮은 z 가 바닥이고 x, y 와 같은 축척을 쓰되 평면 한 변의 0.8 배를 넘지 않게 줄인다
    const zs = props.zs, fz = zs ? zs.filter(fin) : []
    const zmin = fin(L.zmin) && fin(L.zmax) && L.zmax > L.zmin ? L.zmin : fz.length ? Math.min(...fz) : 0
    const zmax = fin(L.zmin) && fin(L.zmax) && L.zmax > L.zmin ? L.zmax : fz.length ? Math.max(...fz) : 0
    const zs1 = zmax > zmin ? Math.min(s, (Math.min(iw, ih) * 0.8) / (zmax - zmin)) : 0
    const liftOf = (i) => (zs && fin(zs[i]) && zs1 ? Math.max(0, (zs[i] - zmin) * zs1) : 0)
    const up = (node, i) => { const h = liftOf(i); if (h > 0) node.lift = h; return node }
    if (zs1) {
      // z 축: 두 축이 만나는 자리에서 보는 쪽으로 뻗는다. 눈금은 x, y 와 같은 간격이다
      const top = (zmax - zmin) * zs1
      out.push({ key: env.key('axis', 'z'), kind: 'line', x1: ay, y1: ax, x2: ay, y2: ax, lift1: 0, lift2: top, stroke: 'muted', size: 1 })
      for (const v of ticks(zmin, zmax, niceStep(zmax - zmin))) {
        const h = (v - zmin) * zs1
        if (h <= 0) continue
        out.push({ key: env.key('znum', v), kind: 'text', x: ay - 6, y: ax + 6, text: fmt(v), size: 10, align: 'right', fill: 'muted', lift: h })
      }
    }
    const liftsOf = (node, idx) => { if (zs1 && idx.some((i) => liftOf(i) > 0)) node.lifts = idx.map(liftOf); return node }
    if (props.polygon && props.polygon.filter(ok).length >= 2) {
      const ring = props.polygon.filter(ok)
      const poly = { key: env.key('polygon', 0), kind: 'path', points: ring.map((i) => [X(props.xs[i]), Y(props.ys[i])]), closed: ring.length >= 3, stroke: 'accent', size: 2, z: 1 }
      if (src.polygon) poly.src = { ...src.polygon, at: null }
      out.push(liftsOf(poly, ring))
    }
    ;(props.polylines || []).forEach((pl, j) => {
      const pts = pl.points.filter(ok)
      if (pts.length < 2) return
      const line = { key: env.key('polyline', j), kind: 'path', points: pts.map((i) => [X(props.xs[i]), Y(props.ys[i])]), closed: false, stroke: j ? { series: j + 2 } : 'accent', size: 2, z: 1 }
      if (pl.src) line.src = { ...pl.src, at: null }
      out.push(liftsOf(line, pts))
    })
    props.segments.forEach(([a, b]) => {
      if (!ok(a) || !ok(b)) return
      const seg = { key: env.key('seg', `${a}-${b}`), kind: 'line', x1: X(props.xs[a]), y1: Y(props.ys[a]), x2: X(props.xs[b]), y2: Y(props.ys[b]), stroke: 'fg', size: 1.5, z: 1 }
      if (src.segments) seg.src = { ...src.segments, at: [a, b] }
      if (liftOf(a) > 0 || liftOf(b) > 0) { seg.lift1 = liftOf(a); seg.lift2 = liftOf(b) }
      out.push(seg)
    })
    for (let i = 0; i < n; i++) {
      if (!ok(i)) continue
      const tag = props.tags ? props.tags[i] : null
      const pt = { key: env.key('point', i), kind: 'circle', cx: X(props.xs[i]), cy: Y(props.ys[i]), r: tag ? 5 : 4, fill: tag ? `st:${tag}` : 'fg', z: 2 }
      if (tag) pt.tag = tag
      if (src.values) pt.src = { ...src.values, at: i }
      out.push(up(pt, i))
      const lab = props.labels ? fmt(props.labels[i]) : ''
      if (lab) {
        const t = { key: env.key('label', i), kind: 'text', x: pt.cx + 7, y: pt.cy - 7, text: lab, size: 10, fill: 'muted', z: 3 }
        if (src.labels) t.src = { ...src.labels, at: i }
        out.push(up(t, i))
      }
    }
    props.markers.forEach((m, j) => {
      if (!ok(m.at)) return
      out.push(up({ key: env.key('marker', j), kind: 'text', x: X(props.xs[m.at]) + 7, y: Y(props.ys[m.at]) + 8, text: m.text, font: 'sans', size: 10, fill: 'accent', z: 4 }, m.at))
    })
    return out
  },
}
