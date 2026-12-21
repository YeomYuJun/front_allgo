// grid: 격자(DP 표, 지도). 칸이 충분히 크면 행·열 머리를 그린다. 기존 뷰 array2d 에 대응한다.
// 값은 table(행 길이가 달라도 됨, 가장 긴 행이 열 수) 또는 문자열 list(한 글자가 한 칸).
// props: { title, rows, cols, values(칸 순서 r*cols+c), walls, regions: [{ tag, r, c, h, w }], tags, pointers, labels, ramp, links, markers, src,
//          heights(칸 순서 0..1 또는 null), sheets({ focus, list: [{ index, values }] } 또는 null) }
// 깊이: 칸은 heights 만큼 떠오르고 벽은 일정한 높이로 선다. 축이 셋인 값은 그리는 층 말고 다른 층도 sheet 번호를 붙인 ghost 칸으로 낸다.

import { fmt, TITLE_H } from '../text.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS, BindError, asBindResult, need, resolveCommon, resolveHeight, heightsOf, srcOf, cellStyle, titleNodes, voidNodes, sentinelText, peakOf } from '../common.js'

// 칸 한 변의 상한(px). 상자가 크면 이 크기까지 칸을 키워 상자를 채운다
export const CELL_MAX = 64
// 깊이를 주는 칸 수의 상한. 이보다 큰 격자는 평면으로 둔다
export const DEPTH_CELLS = 2500
// 함께 내는 층 수의 상한(그리는 층의 앞뒤로 고르게)과 층 전체 칸 수의 상한
export const SHEETS_MAX = 16
export const SHEET_CELLS = 6000
// 가장 높은 칸과 벽이 떠오르는 높이(칸 한 변에 대한 비율)
const LIFT_RATIO = 0.9
const WALL_RATIO = 0.45
// 칸 한 변의 읽기 하한(px): 이보다 작으면 칸 글자를 그리지 않는다. 머리글은 HDR_MIN 이상에서 그리고 22px 마다 하나로 솎는다
export const READ_MIN = 12, HDR_MIN = 8
// 칸 글자 크기의 하한(px)과 고정폭 글자 한 자의 폭 비율
const TEXT_MIN = 9, CHAR_RATIO = 0.62

/* 층 count 개 중 focus 를 포함해 최대 SHEETS_MAX 개의 이어진 층 번호 */
export function sheetWindow(count, focus) {
  if (count <= SHEETS_MAX) return Array.from({ length: count }, (_, i) => i)
  const start = Math.max(0, Math.min(count - SHEETS_MAX, focus - Math.floor(SHEETS_MAX / 2)))
  return Array.from({ length: SHEETS_MAX }, (_, i) => start + i)
}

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
    ...COMMON_OPTIONS, marks: 'gridMarks', walls: 'path', regions: 'regions', layer: { oneOf: ['number', 'path'] },
    shape: { list: { oneOf: ['number', 'path'] } }, layerAxis: 'number', ...DEPTH_OPTIONS,
  },

  fromValues(ref, opts, read) {
    return asBindResult(() => {
      let value = need(read, ref, ['table', 'list', 'cube'])
      let layer = null
      // shape 로 접은 한 줄 배열인지(수 하나인 색인을 원래 배열의 색인으로 읽는다)
      let flatIndex = false
      // 축이 셋인 값의 층 수와 층 l 의 행들
      let layerCount = 0, layerRows = null
      const got = read(ref)
      const dims = opts && Array.isArray(opts.shape) ? opts.shape.map((d) => (typeof d === 'number' ? d : need(read, d, ['scalar']))) : null
      if (dims && got && got.kind === 'list' && !value.some((x) => typeof x === 'string' && x.length > 1)) {
        // 한 줄로 편 배열을 shape(색인 순서의 축 크기 2개나 3개)로 접는다. 3축이면 layerAxis 축의 layer 번째 단면을 그린다
        const raw = typeof opts.layer === 'string' ? need(read, opts.layer, ['scalar']) : typeof opts.layer === 'number' ? opts.layer : 0
        const folded = foldFlat(value, dims, Number.isInteger(opts.layerAxis) ? opts.layerAxis : 0, Number.isInteger(raw) ? raw : 0)
        if (!folded) throw new BindError('BIND_KIND', ref, `shape must be 2 or 3 positive sizes whose product is at most the length of ${ref}`)
        value = folded.rows
        layer = folded.layer
        flatIndex = true
        if (layer !== null) {
          const flatAll = need(read, ref, ['list']), ax = Number.isInteger(opts.layerAxis) ? opts.layerAxis : 0
          layerCount = dims[ax === 1 || ax === 2 ? ax : 0]
          layerRows = (l) => foldFlat(flatAll, dims, ax, l).rows
        }
      } else if (got && got.kind === 'cube') {
        // 3단 배열(cube)은 layer 번째 층을 격자로 그린다. layer 는 수나 scalar 경로이고 없으면 0
        const raw = opts && typeof opts.layer === 'string' ? need(read, opts.layer, ['scalar']) : opts && typeof opts.layer === 'number' ? opts.layer : 0
        layer = Number.isInteger(raw) ? Math.max(0, Math.min(value.length - 1, raw)) : 0
        const cubeAll = value
        layerCount = cubeAll.length
        layerRows = (l) => cubeAll[l] || []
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
      // 수 하나인 색인: shape 로 접은 한 줄 배열이면 원래 배열의 색인(칸 하나), 그 밖의 격자에서는 행 번호(행 전체)다
      const lineMarks = [], rowPointers = []
      const scalarAt = (path) => {
        if (flatIndex || typeof path !== 'string') return null
        const g = read(path)
        return g && g.kind === 'scalar' && typeof g.value === 'number' ? g.value : null
      }
      const inRows = (r) => Number.isInteger(r) && r >= 0 && r < rows
      const inCols = (q) => Number.isInteger(q) && q >= 0 && q < cols
      for (const m of opts && Array.isArray(opts.marks) ? opts.marks : []) {
        if (!m || typeof m.tag !== 'string') continue
        if ('row' in m) { const r = need(read, m.row, ['scalar']); if (inRows(r)) lineMarks.push({ tag: m.tag, row: r, src: srcOf(m.row) }) }
        else if ('col' in m) { const q = need(read, m.col, ['scalar']); if (inCols(q)) lineMarks.push({ tag: m.tag, col: q, src: srcOf(m.col) }) }
        else if ('at' in m) { const r = scalarAt(m.at); if (inRows(r)) lineMarks.push({ tag: m.tag, row: r, src: srcOf(m.at) }) }
        else if ('each' in m && !flatIndex) {
          const g = typeof m.each === 'string' ? read(m.each) : null
          for (const r of g && Array.isArray(g.value) ? g.value : []) if (typeof r === 'number' && inRows(r)) lineMarks.push({ tag: m.tag, row: r, src: srcOf(m.each) })
        }
      }
      for (const p of opts && Array.isArray(opts.pointers) ? opts.pointers : []) {
        if (!p || typeof p.name !== 'string') continue
        const r = scalarAt(p.at)
        if (inRows(r)) rowPointers.push({ name: p.name, row: r, src: srcOf(p.at) })
      }
      const toIndex = (v) => {
        if (typeof v === 'number') return flatIndex ? v : -1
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
      const values = flattenRows(main, rows, cols)
      // 높이: height 옵션, 없으면 ramp. 둘 다 없으면 칸은 떠오르지 않는다(값의 크기가 뜻을 갖는지는 구성이 정한다). 벽 칸은 0
      let heights = n <= DEPTH_CELLS ? resolveHeight(read, opts, flatten, () => (common.ramp ? heightsOf(common.ramp) : null)) : null
      if (heights && walls) heights = heights.map((h, i) => (walls[i] ? 0 : h))
      // 다른 층: 그리는 층과 같은 모양인 것만, 층 번호를 붙여 값만 낸다
      let sheets = null
      if (layer !== null && layerRows && layerCount > 1 && !(opts && opts.flat === true)) {
        const list = []
        for (const l of sheetWindow(layerCount, layer)) {
          if (l === layer) continue
          const rs = toRows(layerRows(l))
          if (rs && rs.length === rows && rs.every((r) => r.length <= cols)) list.push({ index: l, values: flattenRows(rs, rows, cols) })
        }
        if (list.length && (list.length + 1) * n <= SHEET_CELLS) sheets = { focus: layer, list }
      }
      return {
        ...common,
        title: layer === null ? common.title ?? ref : `${common.title ?? ref} [${layer}]`,
        rows, cols,
        values, heights, sheets, flat: !!(opts && opts.flat === true),
        walls, regions, lineMarks, rowPointers,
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
      pointers: [], labels: null, ramp: null, links: [], markers: [], lineMarks: [], rowPointers: [],
      src: { values: { view: decl.id }, labels: null, ramp: null, walls: null },
    }
  },

  // 제목, 열 머리, 칸 상한 크기로 그린 행들의 높이. 행 수는 고른 프레임 중 가장 많은 것
  cap({ props, samples } = {}) {
    const rows = peakOf(samples, props, (p) => p.rows)
    return rows ? TITLE_H + 18 + rows * CELL_MAX + 4 : null
  },

  // 상자에 놓았을 때의 칸 한 변(px). 줄이 놓일 열을 고를 때 쓴다(model.js 의 areaAt)
  fitSize(props, box) {
    if (!props || !props.rows || !props.cols || !box) return 0
    return Math.max(0, Math.min(CELL_MAX, (box.w - 18) / props.cols, (box.h - TITLE_H - 18) / props.rows))
  },

  build(props, box, env) {
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const { rows, cols } = props
    // 기록된 빈 격자: 제목과 빈 틀
    if (!rows || !cols) return [...titleNodes(props, box, env), ...voidNodes(area, env)]

    let size = Math.min(CELL_MAX, area.w / cols, area.h / rows)
    const hdr = size >= HDR_MIN ? 18 : 0
    if (hdr) size = Math.min(CELL_MAX, (area.w - hdr) / cols, (area.h - hdr) / rows)
    const gw = size * cols
    const x0 = area.x + hdr + Math.max(0, (area.w - hdr - gw) / 2)
    const y0 = area.y + hdr
    // 제목은 격자의 왼쪽 끝(행 머리 포함)에서 시작한다
    const out = titleNodes(props, box, env, undefined, x0 - hdr)
    if (props.sheets) for (const n of out) n.sheet = props.sheets.focus
    const gap = size >= 6 ? 1 : 0
    const s = size - gap
    const src = props.src || {}
    // 큰 칸은 칸 글자도 키운다(칸 변의 0.3 배, 최대 18). 그 크기로 칸 폭에 들어가지 않는 글자와 작은 칸은 draw.js 의 맞춤(13, 12, 11)을 쓴다
    const bigText = s >= 48 ? Math.min(18, Math.round(s * 0.3)) : null
    const text = sentinelText(props.values, env.sentinel)
    // 11px 로도 칸 폭에 들어가지 않는 글자는 들어가는 크기(TEXT_MIN 까지)로 줄여 쓴다. 그보다 길면 draw.js 가 뒤를 자른다.
    // READ_MIN 미만인 칸의 글자는 draw.js 가 그리지 않는다
    const shrink = (t) => { const fit = Math.floor((s - 3) / (CHAR_RATIO * Math.max(1, t.length))); return fit >= 11 ? {} : { size: Math.max(TEXT_MIN, fit) } }
    const sizeFor = (t) => (bigText && t.length * bigText * CHAR_RATIO <= s - 4 ? { size: bigText } : s >= READ_MIN && t ? shrink(t) : {})
    const pos = (i) => [x0 + (i % cols) * size, y0 + Math.floor(i / cols) * size]
    const idxOf = (i) => [Math.floor(i / cols), i % cols]
    // 칸 i 가 떠오르는 높이(px). 벽은 일정한 높이로 선다
    const deep = !props.flat && rows * cols <= DEPTH_CELLS
    const liftMax = Math.max(6, Math.min(56, size * LIFT_RATIO))
    const liftOf = (i) => (props.walls && props.walls[i] && !(props.tags && props.tags[i]) ? Math.max(4, size * WALL_RATIO) : props.heights ? props.heights[i] * liftMax : 0)
    const up = (node, i, extra = 0) => { const h = deep ? liftOf(i) : 0; if (h > 0 || extra > 0) node.lift = h + extra; return node }
    const sheet = props.sheets ? props.sheets.focus : null
    const onSheet = (node) => { if (sheet !== null) node.sheet = sheet; return node }

    for (let i = 0; i < rows * cols; i++) {
      const [x, y] = pos(i)
      const [r, c] = idxOf(i)
      const tag = props.tags ? props.tags[i] : null
      const wall = props.walls ? props.walls[i] : false
      const node = { key: env.key('cell', `${r},${c}`), kind: 'rect', x, y, w: s, h: s, font: 'mono' }
      if (wall && !tag) Object.assign(node, { fill: 'wall' })
      else Object.assign(node, cellStyle(tag, props.ramp ? props.ramp[i] : null), { text: wall ? '' : text(props.values[i]) }, wall ? {} : sizeFor(text(props.values[i])))
      if (tag) node.tag = tag
      if (src.values) node.src = sheet === null ? { ...src.values, at: [r, c] } : { ...src.values, at: [r, c], layer: sheet }
      out.push(onSheet(up(node, i)))
      if (props.labels && s >= 22) {
        const t = fmt(props.labels[i])
        if (t) {
          const lab = { key: env.key('label', `${r},${c}`), kind: 'text', x: x + 3, y: y + 7, text: t, size: 9, fill: 'muted', z: 1 }
          if (src.labels) lab.src = { ...src.labels, at: [r, c] }
          out.push(onSheet(up(lab, i, 0.5)))
        }
      }
    }

    // 포인터가 놓인 행과 열: 머리 글자를 포인터 색으로 쓰고 그 행과 열에 옅은 띠를 깐다
    const rowPointers = props.rowPointers || [], lineMarks = props.lineMarks || []
    const ptrRows = new Set([...props.pointers.map((p) => Math.floor(p.at / cols)), ...rowPointers.map((p) => p.row), ...lineMarks.filter((m) => m.row !== undefined).map((m) => m.row)])
    const ptrCols = new Set([...props.pointers.map((p) => p.at % cols), ...lineMarks.filter((m) => m.col !== undefined).map((m) => m.col)])
    if (hdr) {
      const step = Math.ceil(22 / size)
      // 솎은 머리글은 step 칸 안에 포인터 머리글이 있으면 빼서 두 글자가 겹치지 않게 한다
      const near = (set, k) => { for (let d = 1; d < step; d++) if (set.has(k - d) || set.has(k + d)) return true; return false }
      const shown = (set, k) => set.has(k) || (k % step === 0 && !near(set, k))
      for (let c = 0; c < cols; c++) {
        if (!shown(ptrCols, c)) continue
        out.push(onSheet({ key: env.key('col', c), kind: 'text', x: x0 + (c + 0.5) * size, y: area.y + hdr / 2, text: String(c), size: 11, align: 'center', fill: ptrCols.has(c) ? 'st:compare' : 'muted' }))
      }
      for (let r = 0; r < rows; r++) {
        if (!shown(ptrRows, r)) continue
        out.push(onSheet({ key: env.key('row', r), kind: 'text', x: x0 - hdr / 2, y: y0 + (r + 0.5) * size, text: String(r), size: 11, align: 'center', fill: ptrRows.has(r) ? 'st:compare' : 'muted' }))
      }
    }
    // 띠의 key 는 포인터 이름이라 포인터가 옮겨 가면 띠도 같이 미끄러진다
    if (props.pointers.length <= 2 && size >= 6) {
      for (const p of props.pointers) {
        const r = Math.floor(p.at / cols), c = p.at % cols
        out.push(onSheet({ key: env.key('ptrband', `r:${p.name}`), kind: 'rect', x: x0, y: y0 + r * size, w: gw - gap, h: s, fill: 'st:compare', opacity: 0.16, z: 0.5 }))
        out.push(onSheet({ key: env.key('ptrband', `c:${p.name}`), kind: 'rect', x: x0 + c * size, y: y0, w: s, h: rows * size - gap, fill: 'st:compare', opacity: 0.16, z: 0.5 }))
      }
    }

    // 행·열 표시: 그 행(열) 전체에 tag 색 띠를 깔고 테두리를 두른다. 칸마다 tag 를 붙이지 않아 칸의 표시와 겹쳐도 둘 다 보인다
    lineMarks.forEach((m, j) => {
      const isRow = m.row !== undefined
      const x = isRow ? x0 : x0 + m.col * size, y = isRow ? y0 + m.row * size : y0
      const w = isRow ? gw - gap : s, h = isRow ? s : rows * size - gap
      const id = isRow ? `r${j}` : `c${j}`
      out.push(onSheet({ key: env.key('linemark', id), kind: 'rect', x, y, w, h, fill: `st:${m.tag}`, opacity: 0.3, z: 0.6 }))
      const edge = { key: env.key('lineedge', id), kind: 'path', points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true, stroke: `st:${m.tag}`, size: 2.5, tag: m.tag, z: 2 }
      if (m.src) edge.src = { ...m.src, at: null }
      out.push(onSheet(edge))
    })
    // 행 포인터: 수 하나를 가리키는 포인터는 그 행에 띠를 깔고 행의 오른쪽에 이름을 쓴다
    rowPointers.forEach((p) => {
      out.push(onSheet({ key: env.key('ptrband', `r:${p.name}`), kind: 'rect', x: x0, y: y0 + p.row * size, w: gw - gap, h: s, fill: 'st:compare', opacity: 0.16, z: 0.5 }))
      const label = { key: env.key('ptrname', p.name), kind: 'text', x: x0 + gw + 4, y: y0 + (p.row + 0.5) * size, text: p.name, size: 10, fill: 'st:compare', z: 2 }
      if (p.src) label.src = { ...p.src, at: null }
      out.push(onSheet(label))
    })

    ;(props.regions || []).forEach((g, j) => {
      const x = x0 + g.c * size, y = y0 + g.r * size, w = g.w * size - gap, h = g.h * size - gap
      const node = { key: env.key('region', j), kind: 'path', points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true, stroke: `st:${g.tag}`, size: 2.5, z: 2 }
      if (g.src) node.src = { ...g.src, at: null }
      // 영역 테두리는 안쪽 칸 중 가장 높은 칸의 높이에 둔다
      let top = 0
      if (deep) for (let r = g.r; r < g.r + g.h; r++) for (let c = g.c; c < g.c + g.w; c++) top = Math.max(top, liftOf(r * cols + c))
      if (top > 0) node.lifts = node.points.map(() => top + 0.5)
      out.push(onSheet(node))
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
      out.push(onSheet(up(ring, p.at, 0.5)))
      if (s >= 34) out.push(onSheet(up(label, p.at, 0.75)))
    }

    props.links.forEach((l, j) => {
      const [ax, ay] = pos(l.from), [bx, by] = pos(l.to)
      const x1 = ax + s / 2, y1 = ay + s / 2, x2 = bx + s / 2, y2 = by + s / 2
      const d = Math.hypot(x2 - x1, y2 - y1) || 1
      const cut = Math.min(s * 0.3, d / 3)
      const ux = (x2 - x1) / d, uy = (y2 - y1) / d
      const link = { key: env.key('link', j), kind: 'arrow', x1: x1 + ux * cut, y1: y1 + uy * cut, x2: x2 - ux * cut, y2: y2 - uy * cut, stroke: 'accent', size: 1.5, z: 3 }
      if (deep && (liftOf(l.from) > 0 || liftOf(l.to) > 0)) { link.lift1 = liftOf(l.from) + 1; link.lift2 = liftOf(l.to) + 1 }
      out.push(onSheet(link))
    })

    props.markers.forEach((m, j) => {
      const [x, y] = pos(m.at)
      out.push(onSheet(up({ key: env.key('marker', j), kind: 'text', x: x + s - 3, y: y + 7, text: m.text, font: 'sans', size: 10, align: 'right', fill: 'accent', z: 4 }, m.at, 1)))
    })

    // 다른 층의 칸: 값만 그린 ghost 노드. 그리는 층과 같은 자리에 놓이고 sheet 번호로 구분한다
    for (const sh of props.sheets ? props.sheets.list : []) {
      for (let i = 0; i < rows * cols; i++) {
        const [x, y] = pos(i)
        const [r, c] = idxOf(i)
        const t = text(sh.values[i])
        const node = { key: env.key('layer', `${sh.index}/${r},${c}`), kind: 'rect', x, y, w: s, h: s, font: 'mono', fill: fmt(sh.values[i]) ? 'st:done' : 'cell', text: t, ...sizeFor(t), sheet: sh.index, ghost: true }
        if (src.values) node.src = { ...src.values, at: [r, c], layer: sh.index }
        out.push(node)
      }
      out.push({ key: env.key('layertitle', sh.index), kind: 'text', x: Math.max(box.x, x0 - hdr), y: box.y + TITLE_H / 2, text: `[${sh.index}]`, font: 'sans', size: 12, fill: 'muted', sheet: sh.index, ghost: true })
    }
    return out
  },
}
