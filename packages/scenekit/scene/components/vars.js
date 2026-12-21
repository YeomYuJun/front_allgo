// vars: 변수 감시 패널. 이름 = 값 행. 기존 뷰 scalars 에 대응한다.
// 첫 인자는 경로 목록(경로 하나도 받는다). 넘치는 행은 +N 으로 줄인다.
// props: { title, rows: [{ name, value, hot }], src: { values: [{ name } | { view }] } }

import { fmt, TITLE_H } from '../text.js'
import { BindError, asBindResult, need, srcOf, titleNodes, emptyNode, shownFloor, sentinelText } from '../common.js'

const ROW = 22

export default {
  name: 'vars',
  legacyType: 'scalars',
  area: 'side',
  weight: 1.2,
  arg: { list: 'path' },
  options: { title: 'string', area: { enum: ['main', 'side'] } },

  // 제목과 행 수만큼의 높이. 행 수는 구성 줄의 경로 수, 없으면 props 의 행 수
  cap({ arg, props } = {}) {
    const n = Array.isArray(arg) ? arg.length : props && Array.isArray(props.rows) ? props.rows.length : 1
    return TITLE_H + Math.max(1, n) * ROW + 14
  },

  // ctx.lenient 이면 아직 기록되지 않은 경로의 행을 값 없이 남긴다(재생 화면). 아니면 BIND_MISSING(게이트 검사)
  fromValues(ref, opts, read, ctx) {
    return asBindResult(() => {
      const paths = typeof ref === 'string' ? [ref] : ref
      if (!Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string')) {
        throw new BindError('BIND_KIND', null, 'vars needs a list of paths')
      }
      const lenient = !!(ctx && ctx.lenient)
      const rows = paths.map((p) => (lenient && !read(p)
        ? { name: p, value: null, hot: false, unset: true }
        : { name: p, value: need(read, p, ['scalar', 'list']), hot: false }))
      return {
        title: opts && typeof opts.title === 'string' ? opts.title : null,
        rows,
        src: { values: paths.map(srcOf) },
      }
    })
  },

  // recent: { k, ops } (k 는 적용한 프레임 수). 직전 프레임에서 바뀐 변수는 hot
  fromLegacy(decl, state, recent) {
    const vars = [...state.vars.values()]
    const k = recent && Number.isInteger(recent.k) ? recent.k : null
    return {
      title: decl.title || decl.id,
      rows: vars.map((v) => ({ name: String(v.name), value: v.value, hot: k !== null && v.at === k - 1 })),
      src: { values: vars.map(() => ({ view: decl.id })) },
    }
  },

  /*
   * 변수마다 무한대 기호로 쓸 값의 하한 Map<이름, 하한>. samples 는 고른 프레임들의 props 다.
   * 변수의 첫 값이 그 뒤의 값들에 대해 보초 값일 때만 잡는다(best = 1e18 로 시작해 줄어드는 값).
   * 작은 값에서 시작해 커진 값은 계산 결과일 수 있으므로 그대로 쓴다
   */
  sentinel(samples) {
    const seen = new Map()
    for (const p of Array.isArray(samples) ? samples : []) {
      for (const r of p && Array.isArray(p.rows) ? p.rows : []) {
        if (typeof r.value !== 'number' || !Number.isFinite(r.value)) continue
        if (!seen.has(r.name)) seen.set(r.name, [])
        seen.get(r.name).push(r.value)
      }
    }
    const out = new Map()
    for (const [name, list] of seen) {
      const floor = shownFloor(list)
      if (floor !== null && Math.abs(list[0]) >= floor) out.set(name, floor)
    }
    return out
  },

  build(props, box, env) {
    const out = titleNodes(props, box, env, 'vars')
    const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
    const rows = props.rows
    if (!rows.length) { if (area.h >= 20) out.push(emptyNode(area, env)); return out }
    const fit = Math.max(0, Math.floor((area.h - 14) / ROW))
    const shown = Math.min(rows.length, fit)
    const nw = Math.min(140, Math.round(area.w * 0.4))
    const floors = env.sentinel instanceof Map ? env.sentinel : null
    const show = (r) => (floors && floors.has(r.name) ? sentinelText([], floors.get(r.name))(r.value) : fmt(r.value))
    for (let i = 0; i < shown; i++) {
      const r = rows[i]
      const cy = area.y + i * ROW + ROW / 2
      const s = props.src.values[i]
      out.push({ key: env.key('name', r.name), kind: 'text', x: area.x, y: cy, text: r.name, size: 12, fill: 'muted' })
      const val = { key: env.key('value', r.name), kind: 'text', x: area.x + nw, y: cy, text: r.unset ? '-' : show(r), size: 13, fill: r.unset ? 'muted' : r.hot ? 'st:compare' : 'fg' }
      if (s) val.src = { ...s, at: null }
      out.push(val)
    }
    if (rows.length > shown) out.push({ key: env.key('more', 0), kind: 'text', x: area.x, y: area.y + shown * ROW + 7, text: `+${rows.length - shown}`, size: 11, fill: 'muted' })
    return out
  },
}
