// array: 가로 칸 배열. 위에 색인, 아래에 포인터. 기존 뷰 array1d 에 대응한다.
// props: { title, values, tags, pointers, cuts, labels, ramp, links, markers, chars, src, heights(0..1 배열 또는 null) }
// cuts: 칸 사이 경계. at 이 k 이면 k-1 번 칸과 k 번 칸 사이(0 이면 왼쪽 끝, n 이면 오른쪽 끝)에 세로선과 이름을 그린다.
// 깊이: 값이 모두 수이면 칸이 값에 비례해 떠오른다(막대). height 옵션으로 다른 값을 높이로 쓸 수 있다.
// 줄 접기: 한 줄에 놓은 칸 폭이 WRAP_MIN 아래로 내려가고 접은 줄이 상자 높이에 들어가면 여러 줄로 접는다(rowPlan). 색인, 포인터, 경계선, 연결선, 표시가 접힌 자리를 따른다.
// 보초 값: 다른 값보다 훨씬 큰 수(common.js 의 sentinelFloor)는 무한대 기호로 쓴다. 노드의 src 는 그대로라 출처 표시는 원래 값을 읽는다.

import { fmt, TITLE_H } from '../text.js'
import { sortPointerNames } from '../layoutRules.js'
import { COMMON_OPTIONS, DEPTH_OPTIONS, asBindResult, need, resolveCommon, resolveHeight, heightsOf, allNumeric, srcOf, cellText, cellStyle, titleNodes, voidNodes, sentinelText, peakOf } from '../common.js'

const PTR_H = 16
// 깊이를 주는 칸 수의 상한과 가장 높은 칸이 떠오르는 높이(칸 폭에 대한 비율, px 범위)
const DEPTH_CELLS = 512
// 가장 높은 칸의 높이: 칸 폭의 LIFT_RATIO 배, LIFT_MIN~LIFT_MAX px.
// 기본 카메라(yaw -0.4)에서 높이 h 인 상자 윗면은 판 위로 왼쪽 tan(0.4)h = 0.42h 만큼 밀려 보인다.
// 왼쪽 칸 글자(13px 고정폭 두세 자, 칸 폭의 0.4배 안팎)를 가리지 않으려면 h <= (cw - 0.4cw) / (2 x 0.42) = 0.71cw
const LIFT_RATIO = 0.7, LIFT_MIN = 8, LIFT_MAX = 42
// 칸 폭과 칸 높이의 상한(px)
const CW_MAX = 60, CH_MAX = 52
// 줄 접기: 한 줄일 때 칸 폭이 WRAP_MIN 보다 좁으면 접고, 접은 줄의 칸 폭은 WRAP_CW 이상으로 잡는다.
// 11px 고정폭 세 자(약 20px)와 색인 글자가 들어가는 폭이다
export const WRAP_MIN = 26, WRAP_CW = 34
// 접은 줄 하나의 칸 수 후보(큰 것부터). 줄의 첫 색인이 읽기 쉬운 수가 되게 한다
const PER_ROW = [64, 50, 40, 32, 25, 20, 16, 10, 8, 5, 4]
// 접은 줄마다 두는 포인터 줄 수와 줄 사이 여백(px)
const WRAP_PTR_ROWS = 2, WRAP_GAP = 6
// 접는 줄 수의 상한과 접은 줄 하나의 최소 높이(색인 16, 칸 12, 포인터 줄, 여백)
export const WRAP_ROWS_MAX = 8
const WRAP_PITCH_MIN = 16 + 12 + WRAP_PTR_ROWS * PTR_H + WRAP_GAP

/*
 * 칸 n 개를 폭 w, 높이 h 에 놓는 계획 { per(줄마다 칸 수), rows(줄 수), cw(칸 폭) }.
 * 한 줄에 놓은 칸 폭이 WRAP_MIN 이상이거나 폭이 칸 네 개도 못 놓을 만큼 좁으면 한 줄이다.
 * 접으면 WRAP_ROWS_MAX 줄을 넘거나 줄마다 WRAP_PITCH_MIN 을 h 안에 놓지 못하는 경우도 한 줄이다(칸이 좁아지지만 상자를 넘지 않는다)
 */
export function rowPlan(n, w, h = Infinity) {
  const single = Math.min(CW_MAX, w / Math.max(1, n))
  const one = { per: Math.max(1, n), rows: 1, cw: single }
  const most = Math.floor(w / WRAP_CW)
  if (n <= 1 || single >= WRAP_MIN || most < 4) return one
  const per = PER_ROW.find((k) => k <= most) || most
  const rows = Math.ceil(n / per)
  if (rows > WRAP_ROWS_MAX || rows * WRAP_PITCH_MIN > h) return one
  return { per, rows, cw: Math.min(CW_MAX, w / per) }
}

export default {
  name: 'array',
  legacyType: 'array1d',
  area: 'main',
  weight: 1,
  options: { ...COMMON_OPTIONS, cuts: 'pointers', chars: 'boolean', ...DEPTH_OPTIONS },

  // 제목, 색인 줄, 칸(최대 52), 포인터 두 줄까지의 높이. width(줄 상자의 폭)가 있으면 그 폭에서 접힌 줄 수만큼이다
  cap({ props, samples, width } = {}) {
    const one = TITLE_H + 16 + CH_MAX + 2 * PTR_H + 8
    if (!(width > 0)) return one
    const n = peakOf(samples, props, (p) => (Array.isArray(p.values) ? p.values.length : 0))
    const plan = rowPlan(n, width)
    if (plan.rows <= 1) return one
    return TITLE_H + plan.rows * (16 + Math.min(CH_MAX, Math.max(plan.cw, 12)) + WRAP_PTR_ROWS * PTR_H + WRAP_GAP) + 8
  },

  fromValues(ref, opts, read, ctx) {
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
      const flatten = (v) => (Array.isArray(v) && v.length === n && !v.some(Array.isArray) ? v : null)
      const chars = !!(opts && opts.chars)
      const heights = n <= DEPTH_CELLS ? resolveHeight(read, opts, flatten, () => (!chars && allNumeric(values) ? heightsOf(values) : null)) : null
      const cuts = []
      for (const c of Array.isArray(opts && opts.cuts) ? opts.cuts : []) {
        if (!c || typeof c.name !== 'string' || typeof c.at !== 'string') continue
        // 재생 화면(lenient)에서는 아직 기록되지 않은 경계를 건너뛴다
        if (ctx && ctx.lenient && !read(c.at)) continue
        const k = need(read, c.at, ['scalar'])
        if (Number.isInteger(k) && k >= 0 && k <= n) cuts.push({ name: c.name, at: k, src: srcOf(c.at) })
      }
      return {
        ...common,
        title: common.title ?? ref,
        values: values.slice(),
        cuts,
        heights,
        chars,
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
      cuts: [],
      labels: null, ramp: null, links: [], markers: [], chars: false, heights: null,
      src: { values: { view: decl.id }, labels: null, ramp: null },
    }
  },

  build(props, box, env) {
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const n = props.values.length
    // 기록된 빈 배열: 제목과 빈 틀
    if (!n) return [...titleNodes(props, box, env), ...voidNodes(area, env)]

    const { per, rows, cw } = rowPlan(n, area.w, area.h)
    const wrapped = rows > 1
    const byAt = new Map()
    for (const p of props.pointers) {
      if (!byAt.has(p.at)) byAt.set(p.at, [])
      byAt.get(p.at).push(p)
    }
    const cuts = Array.isArray(props.cuts) ? props.cuts : []
    // 접은 줄은 포인터 줄 수를 고정해 포인터가 겹치고 풀릴 때 줄이 오르내리지 않게 한다
    const ptrRows = wrapped ? WRAP_PTR_ROWS : Math.max(cuts.length ? 1 : 0, ...[...byAt.values()].map((l) => l.length))
    const idxH = cw >= 18 ? 16 : 0
    const extra = idxH + ptrRows * PTR_H + (wrapped ? WRAP_GAP : 0)
    const ch = Math.max(4, Math.min(CH_MAX, Math.max(cw, 12), area.h / rows - extra))
    const pitch = ch + extra
    const x0 = area.x + (area.w - cw * Math.min(per, n)) / 2
    const cellX = (i) => x0 + (i % per) * cw
    const cellY = (i) => area.y + idxH + Math.floor(i / per) * pitch
    // 제목은 칸 줄의 왼쪽 끝에서 시작한다
    const out = titleNodes(props, box, env, undefined, x0)
    const gap = cw >= 6 ? 1 : 0
    const src = props.src || {}
    const at = (i) => (src.values ? { ...src.values, at: i } : undefined)
    const center = (i) => [cellX(i) + cw / 2, cellY(i) + ch / 2]
    const liftMax = Math.max(LIFT_MIN, Math.min(LIFT_MAX, cw * LIFT_RATIO))
    const liftOf = (i) => (props.heights ? props.heights[i] * liftMax : 0)
    const up = (node, i, extra2 = 0) => { const h = liftOf(i); if (h > 0) node.lift = h + extra2; return node }
    const text = sentinelText(props.values, env.sentinel)

    for (let i = 0; i < n; i++) {
      const x = cellX(i), y0 = cellY(i)
      const tag = props.tags ? props.tags[i] : null
      const node = {
        key: env.key('cell', i), kind: 'rect', x, y: y0, w: cw - gap, h: ch,
        ...cellStyle(tag, props.ramp ? props.ramp[i] : props.heights ? props.heights[i] * 0.8 : null),
        text: cellText(props.values[i], props.chars, text), font: 'mono',
      }
      if (tag) node.tag = tag
      // 표시가 없는 칸을 포인터가 가리키면 비교 중 색으로 칠한다(떠오른 칸이 아래의 포인터 표시를 가려도 읽는 칸이 보이게)
      if (byAt.has(i) && !tag) Object.assign(node, cellStyle('compare', null))
      if (at(i)) node.src = at(i)
      out.push(up(node, i))
      if (idxH && (cw >= 26 || i % Math.ceil(26 / cw) === 0)) {
        out.push({ key: env.key('idx', i), kind: 'text', x: x + cw / 2, y: y0 - idxH + 8, text: String(i), size: 11, align: 'center', fill: 'muted' })
      }
      if (props.labels && cw >= 22 && ch >= 22) {
        const t = fmt(props.labels[i])
        if (t) {
          const lab = { key: env.key('label', i), kind: 'text', x: x + 3, y: y0 + 7, text: t, size: 9, fill: 'muted', z: 1 }
          if (src.labels) lab.src = { ...src.labels, at: i }
          out.push(up(lab, i, 0.5))
        }
      }
    }

    for (const [i, list] of byAt) {
      const cx = cellX(i) + cw / 2
      const ty = cellY(i) + ch + 2
      list.forEach((p, r) => {
        // 접은 줄에서는 포인터 줄을 넘는 이름이 아래 줄의 색인을 덮으므로 그리지 않는다
        if (wrapped && r >= ptrRows) return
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

    // 경계선은 칸 줄 위아래로 조금 넘게 긋고, 이름은 선 아래 포인터 줄에 둔다. at 이 n 이면 마지막 칸의 오른쪽 끝, 아니면 at 번 칸의 왼쪽 끝이다
    cuts.forEach((cut, r) => {
      const cell = Math.min(cut.at, n - 1)
      const x = cellX(cell) + (cut.at >= n ? cw : 0) - gap / 2
      const y0 = cellY(cell)
      const s = cut.src ? { ...cut.src, at: cut.at } : undefined
      const bar = { key: env.key('cut', cut.name), kind: 'line', x1: x, y1: y0 - 4, x2: x, y2: y0 + ch + 4, stroke: 'st:compare', size: 2.5, z: 2 }
      const label = { key: env.key('cutname', cut.name), kind: 'text', x, y: y0 + ch + 14 + (wrapped ? Math.min(r, ptrRows - 1) : r) * PTR_H, text: cut.name, size: 11, align: 'center', fill: 'st:compare', z: 1 }
      if (s) { bar.src = s; label.src = s }
      out.push(bar, label)
    })

    props.links.forEach((l, j) => {
      const [ax, ay] = center(l.from), [bx, by] = center(l.to)
      const d = Math.hypot(bx - ax, by - ay) || 1
      const cut = Math.min(cw * 0.3, d / 3)
      const ux = (bx - ax) / d, uy = (by - ay) / d
      const link = { key: env.key('link', j), kind: 'arrow', x1: ax + ux * cut, y1: ay + uy * cut, x2: bx - ux * cut, y2: by - uy * cut, stroke: 'accent', size: 1.5, z: 2 }
      if (liftOf(l.from) > 0 || liftOf(l.to) > 0) { link.lift1 = liftOf(l.from) + 1; link.lift2 = liftOf(l.to) + 1 }
      out.push(link)
    })

    props.markers.forEach((m, j) => {
      const x = cellX(m.at)
      out.push(up({ key: env.key('marker', j), kind: 'text', x: x + cw - gap - 3, y: cellY(m.at) + 7, text: m.text, font: 'sans', size: 10, align: 'right', fill: 'accent', z: 3 }, m.at, 1))
    })
    return out
  },
}
