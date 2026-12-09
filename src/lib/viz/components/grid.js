// grid: 격자(DP 표, 지도). 칸이 충분히 크면 행·열 머리를 그린다. 기존 뷰 array2d 에 대응한다.
// 값은 table(행 길이가 달라도 됨, 가장 긴 행이 열 수) 또는 문자열 list(한 글자가 한 칸).
// props: { title, rows, cols, values(칸 순서 r*cols+c), walls, regions: [{ tag, r, c, h, w }], tags, pointers, labels, ramp, links, markers, src }

import { fmt, TITLE_H } from '../../traceViews/style.js'
import { COMMON_OPTIONS, BindError, asBindResult, need, resolveCommon, srcOf, cellStyle, titleNodes, emptyNode, peakOf } from '../common.js'

// 칸 한 변의 상한(px). 상자가 크면 이 크기까지 칸을 키워 상자를 채운다
export const CELL_MAX = 64

/* 값 하나를 행 배열로. 문자열 행은 글자로 나눈다. 행이 아닌 원소가 있으면 null */
export function toRows(v) {
  if (!Array.isArray(v)) return null
  if (v.every((r) => typeof r === 'string')) return v.map((r) => [...r])
  if (v.every((r) => Array.isArray(r))) return v
  return null
}

/* 행 배열을 rows x cols 칸 순서 배열로. 빈 자리는 null */
export function flattenRows(rowsArr, rows, cols) {
  const out = new Array(rows * cols).fill(null)
  rowsArr.forEach((row, r) => row.forEach((x, c) => { if (c < cols) out[r * cols + c] = x === undefined ? null : x }))
  return out
}

/* walls 칸 판정: true, 1, '#' 이 벽이다 */
export function isWall(v) { return v === true || v === 1 || v === '#' }

/*
 * regions 값 하나를 사각 영역 목록으로. 값은 [r, c, h, w] 또는 [r, c, 한 변] 하나이거나 그런 행의 table 이다.
 * 격자와 겹치는 부분만 남기고, 겹치지 않거나 형식이 다른 행은 버린다.
 */
export function toRects(v, rows, cols) {
  const list = Array.isArray(v) && v.length && v.every(Array.isArray) ? v : [v]
  const out = []
  for (const q of list) {
    if (!Array.isArray(q) || (q.length !== 3 && q.length !== 4) || !q.every(Number.isInteger)) continue
    const [r, c, h] = q
    const w = q.length === 4 ? q[3] : h
    const r0 = Math.max(0, r), c0 = Math.max(0, c), r1 = Math.min(rows, r + h), c1 = Math.min(cols, c + w)
    if (r1 > r0 && c1 > c0) out.push({ r: r0, c: c0, h: r1 - r0, w: c1 - c0 })
  }
  return out
}

/*
 * 한 줄로 편 배열을 격자 행으로 접는다. dims 는 색인 순서의 축 크기(2개 또는 3개)다.
 * 2축이면 dims[0] 행 x dims[1] 열. 3축이면 axis 축을 at(범위 안으로 맞춤)에 고정한 단면이고 남은 두 축이 순서대로 행과 열이다.
 * 반환: { rows, layer }(2축이면 layer 는 null). 크기가 양의 정수가 아니거나 곱이 배열 길이를 넘으면 null
 */
export function foldFlat(flat, dims, axis = 0, at = 0) {
  if (!Array.isArray(dims) || (dims.length !== 2 && dims.length !== 3) || !dims.every((d) => Number.isInteger(d) && d > 0)) return null
  if (dims.reduce((a, b) => a * b, 1) > flat.length) return null
  if (dims.length === 2) {
    return { rows: Array.from({ length: dims[0] }, (_, r) => flat.slice(r * dims[1], (r + 1) * dims[1])), layer: null }
  }
  const ax = axis === 1 || axis === 2 ? axis : 0
  const fixed = Math.max(0, Math.min(dims[ax] - 1, at))
  const [p, q] = [0, 1, 2].filter((i) => i !== ax)
  const rows = Array.from({ length: dims[p] }, (_, i) => Array.from({ length: dims[q] }, (_, j) => {
    const idx = [0, 0, 0]
    idx[ax] = fixed; idx[p] = i; idx[q] = j
    return flat[(idx[0] * dims[1] + idx[1]) * dims[2] + idx[2]]
  }))
  return { rows, layer: fixed }
}

export default {
  name: 'grid',
  legacyType: 'array2d',
  area: 'main',
  weight: 3,
  options: {
    ...COMMON_OPTIONS, walls: 'path', regions: 'regions', layer: { oneOf: ['number', 'path'] },
    shape: { list: { oneOf: ['number', 'path'] } }, layerAxis: 'number',
  },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      let value = need(read, ref, ['table', 'list', 'cube'])
      let layer = null
      const got = read(ref)
      const dims = opts && Array.isArray(opts.shape) ? opts.shape.map((d) => (typeof d === 'number' ? d : need(read, d, ['scalar']))) : null
      if (dims && got && got.kind === 'list' && !value.some((x) => typeof x === 'string' && x.length > 1)) {
        // 한 줄로 편 배열을 shape(색인 순서의 축 크기 2개나 3개)로 접는다. 3축이면 layerAxis 축의 layer 번째 단면을 그린다
        const raw = typeof opts.layer === 'string' ? need(read, opts.layer, ['scalar']) : typeof opts.layer === 'number' ? opts.layer : 0
        const folded = foldFlat(value, dims, Number.isInteger(opts.layerAxis) ? opts.layerAxis : 0, Number.isInteger(raw) ? raw : 0)
        if (!folded) throw new BindError('BIND_KIND', ref, `shape must be 2 or 3 positive sizes whose product is at most the length of ${ref}`)
        value = folded.rows
        layer = folded.layer
      } else if (got && got.kind === 'cube') {
        // 3단 배열(cube)은 layer 번째 층을 격자로 그린다. layer 는 수나 scalar 경로이고 없으면 0
        const raw = opts && typeof opts.layer === 'string' ? need(read, opts.layer, ['scalar']) : opts && typeof opts.layer === 'number' ? opts.layer : 0
        layer = Number.isInteger(raw) ? Math.max(0, Math.min(value.length - 1, raw)) : 0
        value = value[layer] || []
      }
      const main = toRows(value)
      if (!main) throw new BindError('BIND_KIND', ref, `${ref} must be a table or a list of strings`)
      const rows = main.length
      const cols = Math.max(0, ...main.map((r) => r.length))
      const n = rows * cols
      const flatten = (v) => {
        const rs = toRows(v)
        if (rs && rs.length === rows && rs.every((r) => r.length <= cols)) return flattenRows(rs, rows, cols)
        if (Array.isArray(v) && v.length === n && !v.some(Array.isArray)) return v
        return null
      }
      const toIndex = (v) => {
        if (typeof v === 'number') return v
        if (Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) && Number.isInteger(v[1])) {
          const [r, c] = v
          return r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : -1
        }
        return -1
      }
      const common = resolveCommon(read, opts, { n, toIndex, flatten, idxKinds: ['list', 'scalar'], listKinds: ['table', 'list'] })
      let walls = null
      if (opts && typeof opts.walls === 'string') {
        const w = flatten(need(read, opts.walls, ['table', 'list']))
        if (!w) throw new BindError('BIND_KIND', opts.walls, 'walls must have the same shape as the main value')
        walls = w.map(isWall)
      }
      // 사각 영역: 안쪽 칸 중 marks 가 칠하지 않은 칸을 영역 tag 로 칠하고 테두리를 긋는다
      const regions = []
      for (const g of opts && Array.isArray(opts.regions) ? opts.regions : []) {
        if (!g || typeof g.tag !== 'string') continue
        const v = need(read, g.rect, ['list', 'table'])
        for (const q of toRects(v, rows, cols)) {
          regions.push({ tag: g.tag, ...q, src: srcOf(g.rect) })
          for (let r = q.r; r < q.r + q.h; r++) for (let c = q.c; c < q.c + q.w; c++) if (!common.tags[r * cols + c]) common.tags[r * cols + c] = g.tag
        }
      }
      return {
        ...common,
        title: layer === null ? common.title ?? ref : `${common.title ?? ref} [${layer}]`,
        rows, cols,
        values: flattenRows(main, rows, cols),
        walls, regions,
        src: { ...common.src, values: srcOf(ref), walls: srcOf(opts && opts.walls) },
      }
    })
  },

  fromLegacy(decl, state) {
    const rows = decl.rows || 0, cols = decl.cols || 0
    const n = rows * cols
    const values = state.values.slice(0, n)
    const hasWall = decl.wall !== undefined
    return {
      title: decl.title || decl.id,
      rows, cols, values,
      walls: hasWall ? values.map((v) => v === decl.wall) : null,
      tags: state.tags.slice(0, n),
      pointers: [], labels: null, ramp: null, links: [], markers: [],
      src: { values: { view: decl.id }, labels: null, ramp: null, walls: null },
    }
  },

  // 제목, 열 머리, 칸 상한 크기로 그린 행들의 높이. 행 수는 고른 프레임 중 가장 많은 것
  cap({ props, samples } = {}) {
    const rows = peakOf(samples, props, (p) => p.rows)
    return rows ? TITLE_H + 18 + rows * CELL_MAX + 4 : null
  },

  build(props, box, env) {
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const { rows, cols } = props
    if (!rows || !cols) { const out = titleNodes(props, box, env); if (area.h >= 20) out.push(emptyNode(area, env)); return out }

    let size = Math.min(CELL_MAX, area.w / cols, area.h / rows)
    const hdr = size >= 16 ? 18 : 0
    if (hdr) size = Math.min(CELL_MAX, (area.w - hdr) / cols, (area.h - hdr) / rows)
    const gw = size * cols
    const x0 = area.x + hdr + Math.max(0, (area.w - hdr - gw) / 2)
    const y0 = area.y + hdr
    // 제목은 격자의 왼쪽 끝(행 머리 포함)에서 시작한다
    const out = titleNodes(props, box, env, undefined, x0 - hdr)
    const gap = size >= 6 ? 1 : 0
    const s = size - gap
    const src = props.src || {}
    // 큰 칸은 칸 글자도 키운다(칸 변의 0.3 배, 최대 18). 그 크기로 칸 폭에 들어가지 않는 글자와 작은 칸은 draw.js 의 맞춤(13, 12, 11)을 쓴다
    const bigText = s >= 48 ? Math.min(18, Math.round(s * 0.3)) : null
    const sizeFor = (t) => (bigText && t.length * bigText * 0.62 <= s - 4 ? { size: bigText } : {})
    const pos = (i) => [x0 + (i % cols) * size, y0 + Math.floor(i / cols) * size]
    const idxOf = (i) => [Math.floor(i / cols), i % cols]

    for (let i = 0; i < rows * cols; i++) {
      const [x, y] = pos(i)
      const [r, c] = idxOf(i)
      const tag = props.tags ? props.tags[i] : null
      const wall = props.walls ? props.walls[i] : false
      const node = { key: env.key('cell', `${r},${c}`), kind: 'rect', x, y, w: s, h: s, font: 'mono' }
      if (wall && !tag) Object.assign(node, { fill: 'wall' })
      else Object.assign(node, cellStyle(tag, props.ramp ? props.ramp[i] : null), { text: wall ? '' : fmt(props.values[i]) }, wall ? {} : sizeFor(fmt(props.values[i])))
      if (tag) node.tag = tag
      if (src.values) node.src = { ...src.values, at: [r, c] }
      out.push(node)
      if (props.labels && s >= 22) {
        const t = fmt(props.labels[i])
        if (t) {
          const lab = { key: env.key('label', `${r},${c}`), kind: 'text', x: x + 3, y: y + 7, text: t, size: 9, fill: 'muted', z: 1 }
          if (src.labels) lab.src = { ...src.labels, at: [r, c] }
          out.push(lab)
        }
      }
    }

    // 포인터가 놓인 행과 열: 머리 글자를 포인터 색으로 쓰고 그 행과 열에 옅은 띠를 깐다
    const ptrRows = new Set(props.pointers.map((p) => Math.floor(p.at / cols)))
    const ptrCols = new Set(props.pointers.map((p) => p.at % cols))
    if (hdr) {
      const step = Math.ceil(22 / size)
      for (let c = 0; c < cols; c++) {
        if (c % step && !ptrCols.has(c)) continue
        out.push({ key: env.key('col', c), kind: 'text', x: x0 + (c + 0.5) * size, y: area.y + hdr / 2, text: String(c), size: 11, align: 'center', fill: ptrCols.has(c) ? 'st:compare' : 'muted' })
      }
      for (let r = 0; r < rows; r++) {
        if (r % step && !ptrRows.has(r)) continue
        out.push({ key: env.key('row', r), kind: 'text', x: x0 - hdr / 2, y: y0 + (r + 0.5) * size, text: String(r), size: 11, align: 'center', fill: ptrRows.has(r) ? 'st:compare' : 'muted' })
      }
    }
    // 띠의 key 는 포인터 이름이라 포인터가 옮겨 가면 띠도 같이 미끄러진다
    if (props.pointers.length <= 2 && size >= 6) {
      for (const p of props.pointers) {
        const r = Math.floor(p.at / cols), c = p.at % cols
        out.push({ key: env.key('ptrband', `r:${p.name}`), kind: 'rect', x: x0, y: y0 + r * size, w: gw - gap, h: s, fill: 'st:compare', opacity: 0.16, z: 0.5 })
        out.push({ key: env.key('ptrband', `c:${p.name}`), kind: 'rect', x: x0 + c * size, y: y0, w: s, h: rows * size - gap, fill: 'st:compare', opacity: 0.16, z: 0.5 })
      }
    }

    ;(props.regions || []).forEach((g, j) => {
      const x = x0 + g.c * size, y = y0 + g.r * size, w = g.w * size - gap, h = g.h * size - gap
      const node = { key: env.key('region', j), kind: 'path', points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true, stroke: `st:${g.tag}`, size: 2.5, z: 2 }
      if (g.src) node.src = { ...g.src, at: null }
      out.push(node)
    })

    // 포인터: 칸 테두리와 칸 아래쪽 이름. 같은 칸의 이름은 위로 쌓는다
    const perCell = new Map()
    for (const p of props.pointers) {
      const [x, y] = pos(p.at)
      const k = perCell.get(p.at) || 0
      perCell.set(p.at, k + 1)
      const at = idxOf(p.at)
      const ring = { key: env.key('ptr', p.name), kind: 'rect', x: x - 1, y: y - 1, w: s + 2, h: s + 2, stroke: 'st:compare', z: 1 + k }
      const label = { key: env.key('ptrname', p.name), kind: 'text', x: x + s / 2, y: y + s - 6 - k * 11, text: p.name, size: 10, align: 'center', fill: 'st:compare', z: 2 }
      if (p.src) { ring.src = { ...p.src, at }; label.src = { ...p.src, at } }
      // 칸이 작으면 이름이 칸 글자를 덮으므로 테두리만 그린다
      out.push(ring)
      if (s >= 34) out.push(label)
    }

    props.links.forEach((l, j) => {
      const [ax, ay] = pos(l.from), [bx, by] = pos(l.to)
      const x1 = ax + s / 2, y1 = ay + s / 2, x2 = bx + s / 2, y2 = by + s / 2
      const d = Math.hypot(x2 - x1, y2 - y1) || 1
      const cut = Math.min(s * 0.3, d / 3)
      const ux = (x2 - x1) / d, uy = (y2 - y1) / d
      out.push({ key: env.key('link', j), kind: 'arrow', x1: x1 + ux * cut, y1: y1 + uy * cut, x2: x2 - ux * cut, y2: y2 - uy * cut, stroke: 'accent', size: 1.5, z: 3 })
    })

    props.markers.forEach((m, j) => {
      const [x, y] = pos(m.at)
      out.push({ key: env.key('marker', j), kind: 'text', x: x + s - 3, y: y + 7, text: m.text, font: 'sans', size: 10, align: 'right', fill: 'accent', z: 4 })
    })
    return out
  },
}
