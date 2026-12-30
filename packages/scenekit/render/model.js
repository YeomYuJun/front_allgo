// 장면 모델: 기록(봉투)과 구성으로 프레임마다의 장면 노드를 만든다. 그리는 쪽(2차원 캔버스, 3차원 무대)이 함께 쓴다.
// view.input.record 가 'kit' 이면 composition.scene 의 구성 줄을, 아니면 meta.views 를 fromLegacy 로 바꾼 기본 구성을 쓴다.
// layout(props) 가 있는 구성 요소는 마지막 프레임 props 로 한 번 계산한 고정 배치를 env.layout 으로 넘긴다.

import { TAGS } from '../trace/schema.js'
import { createReplay } from '../trace/replay.js'
import { stepChanges } from '../trace/stepChanges.js'
import { arrangeViews } from '../scene/layoutRules.js'
import { fmt, TITLE_H } from '../scene/text.js'
import { getComponent, byLegacyType, makeReader, makeEnv } from '../scene/registry.js'
import { parseLine } from '../scene/compose.js'
import { buildScene, layoutBoxes, TWO_COL_MIN_W } from '../scene/layout.js'
import { titleNodes, emptyNode, sentinelOver } from '../scene/common.js'
import { changedKeys, decorate, applyWhy } from '../scene/emphasis.js'
import { customComponent, customProps } from '../scene/custom.js'
import { findMoves } from './transition.js'
import { boundsOf } from './metrics.js'

// 범례를 정할 때 장면을 만들어 볼 프레임 수(처음과 끝 포함, 고르게)
const LEGEND_SAMPLES = 24
export const DEFAULT_W = 800, DEFAULT_H = 480
// 줄 높이 상한과 맞춤 범위를 정할 때 보는 프레임 수의 상한, 맞춤 확대 상한, 캔버스 가장자리 여백
const CAP_SAMPLES = 240, FIT_SAMPLES = 24, FIT_MAX = 1.5, FIT_MARGIN = 14
// 2열 배치에서 왼쪽 열 내용과 오른쪽 열 내용 사이에 두는 간격
const PACK_GAP = 48
// 좁은 열의 격자를 넓은 열로 옮기는 조건: 칸 한 변이 READ_CELL(px) 미만이고 옮기면 MOVE_GAIN 배 이상 커진다
const READ_CELL = 16, MOVE_GAIN = 1.3

/* 0..total 에서 고르게 고른 n 개 이하의 프레임 번호(처음과 끝 포함) */
function sampleFrames(total, n = CAP_SAMPLES) {
  if (total + 1 <= n) return Array.from({ length: total + 1 }, (_, k) => k)
  return Array.from({ length: n }, (_, s) => Math.round((s * total) / (n - 1)))
}

/* 목록에서 고르게 고른 n 개(처음과 끝 포함) */
function pick(list, n) {
  return Array.from({ length: n }, (_, s) => list[Math.round((s * (list.length - 1)) / (n - 1))])
}

export function opsOf(frame) {
  if (!frame || !frame.args) return []
  return frame.op === 'group' && Array.isArray(frame.args.ops) ? frame.args.ops : [frame]
}

// 격자 줄에 포인터가 없을 때 [행, 열] 로 읽어 볼 scalar 이름 쌍(앞의 것이 우선)
const ROW_COL_NAMES = [['r', 'c'], ['row', 'col'], ['i', 'j'], ['y', 'x'], ['cr', 'cc'], ['cy', 'cx']]

/*
 * 격자 구성 줄에 pointers 옵션이 없으면, 기록된 scalar 중 행·열 이름 쌍을 찾아 그 칸을 가리키는 포인터를 더한 옵션을 돌려준다.
 * 쌍이 없으면 옵션 그대로. 칸 밖의 값이면 격자가 포인터를 그리지 않는다.
 * 한 칸을 가리키는 marks(at)가 있으면 그 표시가 지금 칸이므로 더하지 않는다(dp[i + 1][j] 처럼 이름과 칸이 어긋난 포인터를 막는다).
 */
function withAutoPointer(name, opts, read) {
  if (name !== 'grid' || (Array.isArray(opts.pointers) && opts.pointers.length)) return opts
  if (Array.isArray(opts.marks) && opts.marks.some((m) => m && 'at' in m)) return opts
  const isInt = (p) => { const g = read(p); return !!g && g.kind === 'scalar' && Number.isInteger(g.value) }
  const pair = ROW_COL_NAMES.find(([a, b]) => isInt(a) && isInt(b))
  return pair ? { ...opts, pointers: [{ name: `${pair[0]},${pair[1]}`, at: pair }] } : opts
}

/* 맞춤과 정렬에 쓰는 노드 범위. 글자 노드는 폭이 넓은 글자(한글 등)를 글자 크기만큼으로 세어 boundsOf 보다 넓게 잡는다 */
export function extentOf(n) {
  const b = boundsOf(n)
  if (!b || n.kind !== 'text') return b
  const extra = [...n.text].filter((ch) => ch.codePointAt(0) >= 0x1100).length * (n.size || 12) * 0.4
  return { ...b, x: n.align === 'center' ? b.x - extra / 2 : n.align === 'right' ? b.x - extra : b.x, w: b.w + extra }
}

/* 노드를 가로로 dx 만큼 옮긴 사본 */
function shiftX(n, dx) {
  switch (n.kind) {
    case 'rect': case 'box': case 'text': return { ...n, x: n.x + dx }
    case 'circle': case 'ball': return { ...n, cx: n.cx + dx }
    case 'line': case 'arrow': return { ...n, x1: n.x1 + dx, x2: n.x2 + dx }
    case 'path': return { ...n, points: n.points.map(([x, y]) => [x + dx, y]) }
    default: return n
  }
}

/* 값이 아직 없는 줄을 그리는 대체 구성 요소. 같은 상자를 차지하고 제목과 빈 안내만 그린다 */
function placeholder(comp, title) {
  return {
    area: comp.area,
    weight: comp.weight,
    build(_props, box, env) {
      const out = titleNodes({ title }, box, env, comp.name)
      const area = { x: box.x, y: box.y + TITLE_H, w: box.w, h: Math.max(0, box.h - TITLE_H) }
      if (area.h >= 20) out.push(emptyNode(area, env))
      return out
    },
  }
}

/*
 * 그릴 줄 목록. 각 줄은 { comp, area, title, props(st, recent) -> props 또는 { error } }.
 * kit 이면 구성 줄을 파싱하고, 아니면 meta.views 를 arrangeViews 순서로 바꾼다(log 는 상태 줄로만 보인다).
 * history(path, k): 경로의 scalar 값이 프레임 k 까지 바뀐 이력 [[프레임, 값]...]. series 가 쓴다.
 */
// 기존 계측 기록의 배열·격자에서 끝쪽의 쓰이지 않은 칸을 잘라 그리는 조건: 선언 크기가 이 값을 넘을 때만 자른다.
// 작은 배열은 선언 길이 자체가 정보라서 그대로 둔다
export const TRIM_MIN_SIZE = 24, TRIM_MIN_CELLS = 256

// 빈 값: null·undefined·공백 문자열. 채움값과 같은 값을 넣은 set 은 그 칸을 계산한 기록이라 빈 값으로 보지 않는다(isNoOp 의 칸 set 과 같은 판단)
const blankValue = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

/*
 * 기존 계측 기록(verbs)의 array1d·array2d 뷰마다 전체 프레임에서 쓰인 범위를 구한다.
 * 쓰였다: 빈 값이 아닌 값을 넣었거나(채움값과 같은 값 포함), 표시(mark)·포인터·교환(swap)이 그 칸을 가리켰다.
 * 채움값이 0 인 뷰는 범위를 구하지 않는다(자르지 않는다). sync 는 채움값과 같은 칸에 set 을 내지 않아, 입력 데이터의 0 과 쓰이지 않은 칸을 기록으로 구별할 수 없다.
 * 반환: Map(뷰 id -> { n, sparse }(array1d, 쓰인 마지막 색인 + 1) 또는 { rows, cols, sparse }(array2d))
 * 뷰 크기는 기록에 마지막 값 하나만 남으므로(테스트마다 길이가 달라 상한으로 선언하고 채운 배열), 그리는 쪽에서 쓰이지 않은 꼬리를 뺀다
 * sparse: 쓰인 색인(격자는 행 번호와 열 번호 각각)이 0 부터 쓰인 끝까지 빈틈 없이 이어지지 않는다. 상한으로 선언하고 앞에서부터 채운 배열은
 *   빈틈이 없고, 실제 크기로 선언하고 의미로 색인하는 배열(비트마스크 dp 의 인접 비트 마스크처럼 건너뛰는 색인)은 빈틈이 있다. sparse 면 자르지 않는다
 */
export function usedExtents(views, frames) {
  const byId = new Map()
  const out = new Map()
  for (const d of Array.isArray(views) ? views : []) {
    if (!d || (d.type !== 'array1d' && d.type !== 'array2d') || d.fill === 0) continue
    byId.set(d.id, d)
    out.set(d.id, d.type === 'array1d' ? { n: 0, sparse: false } : { rows: 0, cols: 0, sparse: false })
  }
  if (!byId.size) return out
  // 뷰 id -> 쓰인 색인 집합(array1d 는 [색인], array2d 는 [행 번호, 열 번호])
  const seen = new Map([...byId.keys()].map((id) => [id, [new Set(), new Set()]]))
  for (const f of Array.isArray(frames) ? frames : []) {
    for (const o of opsOf(f)) {
      const a = o && o.args
      const d = a && byId.get(a.v)
      if (!d || typeof o.op !== 'string') continue
      const verb = o.op.slice(o.op.indexOf('.') + 1)
      if (verb === 'set' && blankValue(a.value)) continue
      if (verb !== 'set' && verb !== 'mark' && verb !== 'pointer' && verb !== 'swap') continue
      const e = out.get(d.id)
      if (d.type === 'array1d') {
        for (const i of verb === 'swap' ? [a.i, a.j] : [a.at]) {
          if (!Number.isInteger(i) || i < 0 || i >= (d.size || 0)) continue
          seen.get(d.id)[0].add(i)
          if (i + 1 > e.n) e.n = i + 1
        }
      } else if (Array.isArray(a.at)) {
        const [r, cc] = a.at
        if (Number.isInteger(r) && Number.isInteger(cc) && r >= 0 && cc >= 0 && r < (d.rows || 0) && cc < (d.cols || 0)) {
          seen.get(d.id)[0].add(r)
          seen.get(d.id)[1].add(cc)
          if (r + 1 > e.rows) e.rows = r + 1
          if (cc + 1 > e.cols) e.cols = cc + 1
        }
      }
    }
  }
  const gapless = (set, n) => set.size === n
  for (const [id, e] of out) {
    const [a, b] = seen.get(id)
    e.sparse = byId.get(id).type === 'array1d' ? !gapless(a, e.n) : !gapless(a, e.rows) || !gapless(b, e.cols)
  }
  return out
}

/* 쓰인 범위로 줄인 선언과 상태. 줄일 것이 없으면 받은 것 그대로 */
function trimmedLegacy(d, s, ext) {
  if (!ext || ext.sparse) return { d, s }
  if (d.type === 'array1d') {
    if (!(d.size > TRIM_MIN_SIZE) || ext.n >= d.size) return { d, s }
    const n = Math.max(1, ext.n)
    const pointers = {}
    for (const [name, at] of Object.entries(s.pointers || {})) if (at <= n) pointers[name] = at
    return { d: { ...d, size: n }, s: { ...s, pointers } }
  }
  const rows = d.rows || 0, cols = d.cols || 0
  if (!(rows * cols > TRIM_MIN_CELLS) || (ext.rows >= rows && ext.cols >= cols)) return { d, s }
  const R = Math.max(1, Math.min(rows, ext.rows)), C = Math.max(1, Math.min(cols, ext.cols))
  const cut = (list) => {
    const o = []
    for (let r = 0; r < R; r++) for (let cc = 0; cc < C; cc++) o.push(list[r * cols + cc])
    return o
  }
  return { d: { ...d, rows: R, cols: C }, s: { ...s, values: cut(s.values), tags: cut(s.tags) } }
}

export function linesOf(meta, input, history = null, frames = null) {
  if (input && input.record === 'kit') {
    const scene = input.composition && Array.isArray(input.composition.scene) ? input.composition.scene : []
    return scene.map((text, line) => {
      let p
      try { p = parseLine(text) } catch { return null }
      // kit.custom 은 게이트가 봉투에 미리 만든 노드(meta.custom)를 프레임 번호로 찾는다
      const comp = p.name === 'custom' ? customComponent : getComponent(p.name)
      if (!comp) return null
      const title = p.opts && typeof p.opts.title === 'string' ? p.opts.title : typeof p.arg === 'string' ? p.arg : null
      return {
        comp, area: p.opts && p.opts.area, title, arg: p.arg, floor: !!(p.opts && p.opts.floor === true),
        props: p.name === 'custom'
          ? (st, recent) => customProps(meta, line, recent ? recent.k : 0, title)
          : (st, recent) => {
            const k = recent ? recent.k : 0
            const read = makeReader(st.values)
            // lenient: 아직 기록되지 않은 값이 있어도 그릴 수 있는 만큼 그린다(게이트의 바인딩 검사는 이 값을 주지 않는다)
            const ctx = { views: st.views, k, lenient: true, history: history ? (path) => history(path, k) : undefined }
            let opts = withAutoPointer(p.name, p.opts || {}, read)
            let out = comp.fromValues(p.arg, opts, read, ctx)
            // 옵션이 가리키는 값(포인터의 색인 등)이 아직 기록되지 않았으면 그 항목만 빼고 다시 그린다. 주 값이 없을 때는 그대로 둔다
            for (let n = 0; n < MAX_DROPS && out && out.error && out.error.code === 'BIND_MISSING' && out.error.path !== p.arg; n++) {
              const next = dropPath(opts, out.error.path)
              if (next === opts) break
              opts = next
              out = comp.fromValues(p.arg, opts, read, ctx)
            }
            return out
          },
      }
    }).filter(Boolean)
  }
  const decls = (Array.isArray(meta && meta.views) ? meta.views : []).filter((d) => d && d.type !== 'log' && byLegacyType(d.type))
  const scalarDecls = decls.filter((d) => d.type === 'scalars')
  const extents = frames ? usedExtents(decls, frames) : new Map()
  const { main, side } = arrangeViews(decls, meta && meta.categories)
  const line = (d, area) => {
    const comp = byLegacyType(d.type)
    return {
      comp, area, title: d.title || d.id,
      props: (st, recent) => {
        const s = st.views.get(d.id)
        if (!s) return null
        const t = d.type === 'array1d' || d.type === 'array2d' ? trimmedLegacy(d, s, extents.get(d.id)) : { d, s }
        const p = comp.fromLegacy(t.d, t.s, recent)
        // 격자에 포인터도 현재 칸 표시(active, compare)도 없으면 scalars 뷰의 행·열 이름 쌍이 가리키는 칸에 포인터를 둔다
        const marked = p && Array.isArray(p.tags) && p.tags.some((t) => t === 'active' || t === 'compare')
        if (comp.name === 'grid' && p && Array.isArray(p.pointers) && !p.pointers.length && !marked) {
          const vars = new Map()
          for (const sd of scalarDecls) for (const v of (st.views.get(sd.id)?.vars?.values() || [])) vars.set(String(v.name), v.value)
          const pair = ROW_COL_NAMES.find(([a, b]) => Number.isInteger(vars.get(a)) && Number.isInteger(vars.get(b)))
          if (pair) {
            const r = vars.get(pair[0]), cc = vars.get(pair[1])
            if (r >= 0 && r < p.rows && cc >= 0 && cc < p.cols) p.pointers = [{ name: `${pair[0]},${pair[1]}`, at: r * p.cols + cc, src: null }]
          }
        }
        return p
      },
    }
  }
  return [...main.map((d) => line(d, 'main')), ...side.map((d) => line(d, 'side'))]
}

const isProps = (p) => p && typeof p === 'object' && !p.error

// 재생 화면에서 기록되지 않은 옵션 경로를 빼며 다시 그리는 횟수의 상한
const MAX_DROPS = 8
const POINT_KEYS = ['at', 'each', 'mask', 'from', 'to', 'rect', 'row', 'col']

/* 옵션에서 path 를 쓰는 항목을 뺀 사본. 뺄 것이 없으면 opts 그대로 */
export function dropPath(opts, path) {
  if (typeof path !== 'string' || !opts || typeof opts !== 'object') return opts
  const uses = (v) => v === path || (Array.isArray(v) && v.includes(path))
  let changed = false
  const out = {}
  for (const [key, v] of Object.entries(opts)) {
    if (Array.isArray(v) && v.length && v.every((it) => it && typeof it === 'object' && !Array.isArray(it))) {
      const kept = v.filter((it) => !POINT_KEYS.some((k) => uses(it[k])))
      if (kept.length !== v.length) changed = true
      out[key] = kept
    } else if (uses(v) && key !== 'title') {
      changed = true
    } else out[key] = v
  }
  return changed ? out : opts
}

/*
 * 봉투의 scalar 이력 읽기. 반환하는 history(path, k) 는 경로의 값이 바뀐 프레임만 [[프레임, 값]...] 으로 k 까지 준다.
 * 경로를 처음 물을 때 따로 둔 재생으로 실행 전체를 한 번 훑어 두고 다시 쓴다.
 */
export function historyOf(envelope) {
  const cache = new Map()
  let replay = null
  return function history(path, k) {
    let pts = cache.get(path)
    if (!pts) {
      replay = replay || createReplay(envelope)
      pts = []
      for (let i = 0; i <= replay.total; i++) {
        const got = makeReader(replay.at(i).values)(path)
        if (!got || got.kind !== 'scalar') continue
        if (!pts.length || pts[pts.length - 1][1] !== got.value) pts.push([i, got.value])
      }
      cache.set(path, pts)
    }
    let n = pts.length
    while (n && pts[n - 1][0] > k) n--
    return pts.slice(0, n)
  }
}


/*
 * 장면 모델. prepare(view) 로 기록을 정한 뒤 나머지를 부른다. view 는 frameLab 의 것({ meta, frames, input, W, H, head, ... }).
 * 반환: { prepare, state, sceneAt, decorated, fitFor, lineBoxes, lineOf, stat }
 */
export function createSceneModel() {
  let c = null

  function prepare(view) {
    const input = view.input || null
    const comp = input && input.record === 'kit' ? input.composition : null
    const record = input && input.record === 'kit' ? 'kit' : 'verbs'
    if (c && c.frames === view.frames && c.meta === view.meta && c.record === record && c.comp === comp) return c
    const frames = view.frames || []
    const meta = view.meta || {}
    const replay = createReplay({ meta, frames })
    const lines = linesOf(meta, input, historyOf({ meta, frames }), frames)
    c = { frames, meta, record, comp, replay, lines, layouts: [], cache: null, W: DEFAULT_W, H: DEFAULT_H, legend: [] }
    // 고정 배치: 마지막 프레임 props 로 한 번
    const last = replay.at(replay.total)
    const recentLast = { k: replay.total, ops: opsOf(frames[replay.total - 1]) }
    const lastProps = lines.map((l) => {
      try { const p = l.props(last, recentLast); return isProps(p) ? p : null } catch { return null }
    })
    c.layouts = lines.map((l, i) => {
      if (typeof l.comp.layout !== 'function' || !lastProps[i]) return null
      try { return l.comp.layout(lastProps[i]) } catch { return null }
    })
    // 줄별 최대 높이. 프레임마다 상자가 움직이지 않게 구성 줄 인자, 마지막 프레임 props, 고른 프레임들의 props(samples)로 한 번 정한다
    c.sampleKs = sampleFrames(replay.total)
    c.lastProps = lastProps
    const sampled = lines.map((l) => {
      const samples = []
      for (const k of c.sampleKs) {
        try { const p = l.props(replay.at(k), { k, ops: opsOf(frames[k - 1]) }); if (isProps(p)) samples.push(p) } catch { /* 값이 없는 프레임은 건너뛴다 */ }
      }
      return samples
    })
    // cap 은 줄이 놓이는 열의 폭을 받는 함수로 둔다(폭에 따라 줄을 접는 배열). 같은 폭이면 한 번만 계산한다
    c.caps = lines.map((l, i) => {
      if (typeof l.comp.cap !== 'function') return null
      const seen = new Map()
      return (width) => {
        if (!seen.has(width)) seen.set(width, l.comp.cap({ arg: l.arg, props: lastProps[i], samples: sampled[i], width }))
        return seen.get(width)
      }
    })
    // 보초 값의 하한: 줄마다 고른 프레임 전체에서 한 번 정해 env.sentinel 로 넘긴다
    c.floors = lines.map((l, i) => (typeof l.comp.sentinel === 'function' ? l.comp.sentinel(sampled[i]) : sentinelOver(sampled[i])))
    c.areas = null
    c.legend = legendOf()
    c.fit = null
    c.deco = null
    c.pack = null
    c.align = null
    return c
  }

  /* 맞춤, 정렬, 열 당기기의 범위를 볼 프레임 번호(FIT_SAMPLES 개 이하) */
  const fitKs = () => (c.sampleKs.length > FIT_SAMPLES ? pick(c.sampleKs, FIT_SAMPLES) : c.sampleKs)

  /*
   * 장면을 캔버스에 맞추는 변환 { s, tx, ty }. 고른 프레임들의 장면이 차지하는 범위를 캔버스 가운데에 두고,
   * 범위가 캔버스보다 작으면 FIT_MAX 배까지 키운다. 프레임마다 바뀌지 않게 (W, H) 마다 한 번 계산한다.
   * 줄마다 내용이 상자 가운데에 있으므로(alignFor) 한 열 장면의 범위는 캔버스 가운데에 대해 좌우가 같다.
   */
  function fitFor(W, H) {
    if (c.fit && c.fit.W === W && c.fit.H === H) return c.fit
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const k of fitKs()) {
      for (const n of build(k, W, H)) {
        const b = extentOf(n)
        if (!b) continue
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h)
      }
    }
    const bw = x1 - x0, bh = y1 - y0
    if (!(bw > 0 && bh > 0)) { c.fit = { W, H, s: 1, tx: 0, ty: 0 }; return c.fit }
    const s = Math.max(1, Math.min(FIT_MAX, (W - 2 * FIT_MARGIN) / bw, (H - 2 * FIT_MARGIN) / bh))
    // 범위가 캔버스보다 크면 옮기지 않는다
    const tx = bw * s <= W ? (W - bw * s) / 2 - x0 * s : 0
    const ty = bh * s <= H ? (H - bh * s) / 2 - y0 * s : 0
    c.fit = { W, H, s, tx, ty }
    return c.fit
  }

  /* 프레임 head 의 장면에 직전 프레임과 달라진 값의 강조를 입힌다. 큐에서 한 칸씩 밀린 값은 바뀐 값으로 세지 않는다 */
  function decorated(head, W, H) {
    if (c.deco && c.deco.k === head && c.deco.W === W && c.deco.H === H) return c.deco.nodes
    // 직전 단계를 먼저 읽는다. 재생 중에는 지난 호출이 만든 장면이 남아 있어 새로 만드는 것은 지금 단계 하나다
    const prev = head > 0 ? sceneAt(head - 1, W, H) : null
    const cur = sceneAt(head, W, H)
    let nodes = cur
    if (prev) {
      const changed = changedKeys(prev, cur)
      if (changed.size) {
        const { from } = findMoves(prev, cur)
        for (const n of cur) if (n.flow === 'shift' && from.has(n.key)) changed.delete(n.key)
        nodes = decorate(cur, changed)
      }
      // 이 프레임에 적힌 근거 칸(값을 만드는 데 읽은 칸)을 칠하고 바뀐 칸으로 화살표를 긋는다
      const why = c.frames[head - 1] && c.frames[head - 1].why
      if (why && why.from) nodes = applyWhy(nodes, why.from)
    }
    c.deco = { k: head, W, H, nodes }
    return nodes
  }

  const lineOfKey = (key) => parseInt(key, 10)

  /*
   * 줄 i 가 놓이는 열. 구성 줄의 area, 없으면 구성 요소의 area 다.
   * side 열의 줄 중 fitSize(props, 상자) 가 있는 구성 요소(격자)는, 그 칸이 READ_CELL 보다 작고 main 열로 옮겼을 때
   * MOVE_GAIN 배 이상 커지면 main 열로 옮긴다(마지막 프레임 props 기준). 화면 크기 (W, H) 마다 한 번 정한다
   */
  function areaAt(i, W, H) {
    if (!c.areas || c.areas.W !== W || c.areas.H !== H) {
      const list = c.lines.map((l) => ((l.area || l.comp.area) === 'side' ? 'side' : 'main'))
      const boxesOf = (areas) => layoutBoxes(c.lines.map((l, j) => ({ area: areas[j], weight: l.comp.weight, cap: c.caps[j] })), W, H)
      if (W >= TWO_COL_MIN_W) {
        c.lines.forEach((l, j) => {
          if (list[j] !== 'side' || typeof l.comp.fitSize !== 'function' || !c.lastProps[j]) return
          const now = l.comp.fitSize(c.lastProps[j], boxesOf(list)[j])
          if (now >= READ_CELL) return
          const moved = list.slice()
          moved[j] = 'main'
          if (l.comp.fitSize(c.lastProps[j], boxesOf(moved)[j]) >= now * MOVE_GAIN) list[j] = 'main'
        })
      }
      c.areas = { W, H, list }
    }
    return c.areas.list[i]
  }
  const isSide = (i, W, H) => !!c.lines[i] && areaAt(i, W, H) === 'side'

  /*
   * 프레임 k 의 장면(정렬 전) { nodes, blank }. 값이 없거나 바인딩이 실패한 줄은 제목과 빈 안내로 그린다.
   * blank 는 그렇게 그린 줄과 구성 요소가 빈 안내를 낸 줄의 번호다.
   */
  function rawBuild(k, W, H) {
    const st = c.replay.at(k)
    const recent = { k, ops: opsOf(c.frames[k - 1]) }
    const blank = new Set()
    const entries = c.lines.map((l, i) => {
      const p = l.props(st, recent)
      if (isProps(p)) return { comp: l.comp, props: p, area: areaAt(i, W, H), cap: c.caps[i] }
      blank.add(i)
      return { comp: placeholder(l.comp, l.title), props: {}, area: areaAt(i, W, H), cap: c.caps[i] }
    })
    const nodes = buildScene(entries, W, H, (i) => makeEnv(i, { ...(c.layouts[i] ? { layout: c.layouts[i] } : {}), sentinel: c.floors[i] }))
    for (const n of nodes) if (n.key.endsWith(':empty:0')) blank.add(lineOfKey(n.key))
    // 바닥에 눕히는 줄의 노드에 face 를 붙여 깊이를 그리는 렌더러가 판의 자세를 정하게 한다
    if (c.lines.some((l) => l.floor)) for (const n of nodes) if (c.lines[lineOfKey(n.key)]?.floor) n.face = 'up'
    return { nodes, blank }
  }

  /*
   * 줄별 가로 정렬 { boxes, dx }. 규칙: 모든 줄의 내용을 그 줄 상자의 가로 가운데에 둔다.
   * dx[i] 는 고른 프레임들에서 줄 i 의 내용이 차지한 범위를 상자 가운데로 옮기는 거리다(범위가 상자보다 넓으면 0).
   * 값이 없는 프레임은 범위에서 뺀다. 프레임마다 바뀌지 않게 (W, H) 마다 한 번 계산한다.
   */
  function alignFor(W, H) {
    if (c.align && c.align.W === W && c.align.H === H) return c.align
    const boxes = layoutBoxes(c.lines.map((l, i) => ({ area: areaAt(i, W, H), weight: l.comp.weight, cap: c.caps[i] })), W, H)
    const lo = c.lines.map(() => Infinity), hi = c.lines.map(() => -Infinity)
    for (const k of fitKs()) {
      const { nodes, blank } = rawBuild(k, W, H)
      for (const n of nodes) {
        const i = lineOfKey(n.key)
        const b = blank.has(i) ? null : extentOf(n)
        if (!b) continue
        lo[i] = Math.min(lo[i], b.x); hi[i] = Math.max(hi[i], b.x + b.w)
      }
    }
    const dx = c.lines.map((_, i) => (boxes[i] && hi[i] > lo[i] && hi[i] - lo[i] <= boxes[i].w ? boxes[i].x + boxes[i].w / 2 - (lo[i] + hi[i]) / 2 : 0))
    c.align = { W, H, boxes, dx }
    return c.align
  }

  /* 프레임 k 의 장면에 줄별 정렬을 적용한 것(열 당기기 전). 값이 없는 줄의 제목과 안내는 상자 가운데에 가운데 맞춤으로 둔다 */
  function aligned(k, W, H) {
    const { boxes, dx } = alignFor(W, H)
    const { nodes, blank } = rawBuild(k, W, H)
    return nodes.map((n) => {
      const i = lineOfKey(n.key)
      if (blank.has(i)) return n.kind === 'text' ? { ...n, x: boxes[i].x + boxes[i].w / 2, align: 'center' } : n
      return dx[i] ? shiftX(n, dx[i]) : n
    })
  }

  /*
   * 2열 배치에서 오른쪽 열을 왼쪽으로 당길 거리(0 이하). 고른 프레임들에서 왼쪽 열 내용의 오른쪽 끝과
   * 오른쪽 열 내용의 왼쪽 끝 사이를 PACK_GAP 으로 줄인다. (W, H) 마다 한 번 계산한다.
   */
  function packFor(W, H) {
    if (c.pack && c.pack.W === W && c.pack.H === H) return c.pack.dx
    let dx = 0
    const two = W >= TWO_COL_MIN_W && c.lines.some((_, i) => isSide(i, W, H)) && c.lines.some((_, i) => !isSide(i, W, H))
    if (two) {
      let mainX1 = -Infinity, sideX0 = Infinity
      for (const k of fitKs()) {
        for (const n of aligned(k, W, H)) {
          const b = extentOf(n)
          if (!b) continue
          if (isSide(lineOfKey(n.key), W, H)) sideX0 = Math.min(sideX0, b.x)
          else mainX1 = Math.max(mainX1, b.x + b.w)
        }
      }
      if (Number.isFinite(mainX1) && Number.isFinite(sideX0)) dx = Math.min(0, mainX1 + PACK_GAP - sideX0)
    }
    c.pack = { W, H, dx }
    return dx
  }

  /* 프레임 k 의 장면. 오른쪽 열의 노드는 packFor 만큼 왼쪽으로 옮긴다 */
  function build(k, W, H) {
    const dx = packFor(W, H)
    const nodes = aligned(k, W, H)
    return dx ? nodes.map((n) => (isSide(lineOfKey(n.key), W, H) ? shiftX(n, dx) : n)) : nodes
  }

  function sceneAt(k, W = c ? c.W : DEFAULT_W, H = c ? c.H : DEFAULT_H) {
    if (!c) return []
    const head = Math.max(0, Math.min(c.replay.total, Math.trunc(k) || 0))
    if (c.cache && c.cache.k === head && c.cache.W === W && c.cache.H === H) return c.cache.nodes
    // 직전에 만든 장면도 남겨 둔다. 재생 중 다음 단계의 강조(decorated)가 직전 단계의 장면을 다시 만들지 않는다
    if (c.cache2 && c.cache2.k === head && c.cache2.W === W && c.cache2.H === H) return c.cache2.nodes
    const nodes = build(head, W, H)
    c.cache2 = c.cache
    c.cache = { k: head, W, H, nodes }
    return nodes
  }

  /* 장면 노드의 tag 를 범례 순서로. 고르게 고른 프레임의 장면에서 모은다 */
  function legendOf() {
    const used = new Set()
    const total = c.replay.total
    const n = Math.min(LEGEND_SAMPLES, total + 1)
    for (let s = 0; s < n; s++) {
      const k = n === 1 ? total : Math.round((s * total) / (n - 1))
      for (const node of build(k, DEFAULT_W, DEFAULT_H)) if (node.tag) used.add(node.tag)
    }
    return TAGS.filter((t) => used.has(t))
  }

  /* 이름(경로의 첫 토막) 또는 뷰 id 를 head 이전에 마지막으로 바꾼 프레임의 줄 번호 */
  function lineOf(src, head) {
    if (!c || !src) return null
    const name = typeof src.name === 'string' ? src.name.match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0] : null
    for (let k = Math.min(head, c.frames.length) - 1; k >= 0; k--) {
      const f = c.frames[k]
      const hit = opsOf(f).some((o) => (o.op === 'rec'
        ? name && o.args && o.args.set && Object.prototype.hasOwnProperty.call(o.args.set, name)
        : src.view && o.args && o.args.v === src.view))
      if (hit) return Number.isInteger(f.line) ? f.line : null
    }
    return null
  }


  /*
   * 줄마다 그 줄의 노드가 차지하는 범위 [{ x, y, w, h } 또는 null]. 고른 프레임들의 장면에서 모아 (W, H) 마다 한 번 계산한다.
   * 3차원 무대가 줄 하나를 판 하나로 놓을 때 판의 자리와 크기로 쓴다.
   */
  function lineBoxes(W, H) {
    if (c.boxes && c.boxes.W === W && c.boxes.H === H) return c.boxes.list
    const acc = c.lines.map(() => null)
    for (const k of fitKs()) {
      for (const n of build(k, W, H)) {
        const b = extentOf(n)
        if (!b) continue
        const i = lineOfKey(n.key)
        const a = acc[i]
        if (!a) acc[i] = { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }
        else { a.x0 = Math.min(a.x0, b.x); a.y0 = Math.min(a.y0, b.y); a.x1 = Math.max(a.x1, b.x + b.w); a.y1 = Math.max(a.y1, b.y + b.h) }
      }
    }
    const list = acc.map((a) => (a ? { x: a.x0, y: a.y0, w: a.x1 - a.x0, h: a.y1 - a.y0 } : null))
    c.boxes = { W, H, list }
    return list
  }

  /* 상태 줄 정보. 필드는 legacy/genericRenderer 의 stat 과 같다 */
  function stat(view) {
      prepare(view)
      const head = Math.min(view.head || 0, c.replay.total)
      const frame = c.frames[head - 1] || null
      // 이 프레임이 바꾼 값(직전 상태와 대조). 같은 단계에서는 다시 구하지 않는다
      if (!c.changes || c.changes.k !== head) c.changes = { k: head, list: head > 0 ? stepChanges(frame, c.replay.at(head - 1).values) : [] }
      const st = c.replay.at(head)
      const recent = { k: head, ops: opsOf(frame) }
      let values = [], log = null
      for (const l of c.lines) {
        if (values.length && log !== null) break
        if (!values.length && (l.comp.name === 'vars')) {
          const p = l.props(st, recent)
          if (isProps(p)) values = p.rows.slice(0, 3).map((r) => ({ name: r.name, value: fmt(r.value) }))
        }
        if (log === null && l.comp.name === 'text' && c.record === 'kit') {
          const p = l.props(st, recent)
          if (isProps(p) && p.text) log = p.text
        }
      }
      if (c.record !== 'kit') {
        const lv = (c.meta.views || []).find((d) => d && d.type === 'log')
        const s = lv ? st.views.get(lv.id) : null
        if (s && s.text != null) log = String(s.text)
      }
      return {
        phase: view.phase,
        frame: head,
        total: c.frames.length,
        line: frame && Number.isInteger(frame.line) ? frame.line : null,
        op: frame ? frame.op : null,
        note: frame && frame.note ? frame.note : null,
        why: frame && frame.why && typeof frame.why.text === 'string' ? frame.why.text : null,
        values,
        changes: c.changes.list,
        log,
        legend: c.legend,
        unverifiedViews: Array.isArray(c.meta.unverifiedViews) ? c.meta.unverifiedViews : [],
      }
  }

  return {
    prepare,
    /* 지금 기록의 상태({ replay, lines, frames, meta, record, comp, legend, ... }). prepare 전에는 null */
    state() { return c },
    sceneAt, decorated, fitFor, lineBoxes, lineOf, stat,
  }
}
