// 키트 렌더러. frameLab 의 renderer 계약 { draw(ctx, view), stat(view) } 에 hit(x, y), sceneAt(k) 를 더한다.
// view.input.record 가 'kit' 이면 composition.scene 의 구성 줄을, 아니면 meta.views 를 fromLegacy 로 바꾼 기본 구성을 그린다.
// layout(props) 가 있는 구성 요소는 마지막 프레임 props 로 한 번 계산한 고정 배치를 env.layout 으로 넘긴다.

import { TAGS } from '../trace/schema.js'
import { createReplay } from '../trace/replay.js'
import { arrangeViews } from '../scene/layoutRules.js'
import { createGenericRenderer } from './legacy/genericRenderer.js'
import { fmt, TITLE_H } from './style.js'
import { prefersReducedMotion } from './motion.js'
import { getComponent, byLegacyType, makeReader, makeEnv } from '../scene/registry.js'
import { parseLine } from '../scene/compose.js'
import { buildScene, layoutBoxes, TWO_COL_MIN_W } from '../scene/layout.js'
import { titleNodes, emptyNode } from '../scene/common.js'
import { createTransition, findMoves } from './transition.js'
import { boundsOf } from './metrics.js'
import { changedKeys, decorate } from '../scene/emphasis.js'
import { drawScene } from './draw.js'
import { customComponent, customProps } from '../scene/custom.js'
import { hitNode } from './hit.js'
import { directOn, refsOf, focusSet, applyFocus } from '../scene/direct.js'

export const RENDERERS = ['legacy', 'kit']
// 범례를 정할 때 장면을 만들어 볼 프레임 수(처음과 끝 포함, 고르게)
const LEGEND_SAMPLES = 24
const DEFAULT_W = 800, DEFAULT_H = 480
// 줄 높이 상한과 맞춤 범위를 정할 때 보는 프레임 수의 상한, 맞춤 확대 상한, 캔버스 가장자리 여백
const CAP_SAMPLES = 240, FIT_SAMPLES = 24, FIT_MAX = 1.5, FIT_MARGIN = 14
// 2열 배치에서 왼쪽 열 내용과 오른쪽 열 내용 사이에 두는 간격
const PACK_GAP = 48

/* 0..total 에서 고르게 고른 n 개 이하의 프레임 번호(처음과 끝 포함) */
function sampleFrames(total, n = CAP_SAMPLES) {
  if (total + 1 <= n) return Array.from({ length: total + 1 }, (_, k) => k)
  return Array.from({ length: n }, (_, s) => Math.round((s * total) / (n - 1)))
}

/* 목록에서 고르게 고른 n 개(처음과 끝 포함) */
function pick(list, n) {
  return Array.from({ length: n }, (_, s) => list[Math.round((s * (list.length - 1)) / (n - 1))])
}

function opsOf(frame) {
  if (!frame || !frame.args) return []
  return frame.op === 'group' && Array.isArray(frame.args.ops) ? frame.args.ops : [frame]
}

/*
 * 렌더러 설정. 주소의 ?renderer= 가 있으면(개발 서버와 평가 하네스) 그 값, 없으면 env 값, 그것도 아니면 legacy.
 * env: VITE_AI_RENDERER 값, search: location.search, allowQuery: 주소 값을 받을지
 */
export function rendererSetting(env, search = '', allowQuery = true) {
  const q = allowQuery ? new URLSearchParams(search || '').get('renderer') : null
  if (RENDERERS.includes(q)) return q
  return RENDERERS.includes(env) ? env : 'legacy'
}

/* 기록과 설정으로 쓸 렌더러 이름. 키트 방식 기록은 설정과 무관하게 kit */
export function pickRenderer(input, setting) {
  if (input && input.record === 'kit') return 'kit'
  return setting === 'kit' ? 'kit' : 'legacy'
}

// 격자 줄에 포인터가 없을 때 [행, 열] 로 읽어 볼 scalar 이름 쌍(앞의 것이 우선)
const ROW_COL_NAMES = [['r', 'c'], ['row', 'col'], ['i', 'j'], ['y', 'x'], ['cr', 'cc'], ['cy', 'cx']]

/*
 * 격자 구성 줄에 pointers 옵션이 없으면, 기록된 scalar 중 행·열 이름 쌍을 찾아 그 칸을 가리키는 포인터를 더한 옵션을 돌려준다.
 * 쌍이 없으면 옵션 그대로. 칸 밖의 값이면 격자가 포인터를 그리지 않는다.
 */
function withAutoPointer(name, opts, read) {
  if (name !== 'grid' || (Array.isArray(opts.pointers) && opts.pointers.length)) return opts
  const isInt = (p) => { const g = read(p); return !!g && g.kind === 'scalar' && Number.isInteger(g.value) }
  const pair = ROW_COL_NAMES.find(([a, b]) => isInt(a) && isInt(b))
  return pair ? { ...opts, pointers: [{ name: `${pair[0]},${pair[1]}`, at: pair }] } : opts
}

/* 맞춤과 정렬에 쓰는 노드 범위. 글자 노드는 폭이 넓은 글자(한글 등)를 글자 크기만큼으로 세어 boundsOf 보다 넓게 잡는다 */
function extentOf(n) {
  const b = boundsOf(n)
  if (!b || n.kind !== 'text') return b
  const extra = [...n.text].filter((ch) => ch.codePointAt(0) >= 0x1100).length * (n.size || 12) * 0.4
  return { ...b, x: n.align === 'center' ? b.x - extra / 2 : n.align === 'right' ? b.x - extra : b.x, w: b.w + extra }
}

/* 노드를 가로로 dx 만큼 옮긴 사본 */
function shiftX(n, dx) {
  switch (n.kind) {
    case 'rect': case 'text': return { ...n, x: n.x + dx }
    case 'circle': return { ...n, cx: n.cx + dx }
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
export function linesOf(meta, input, history = null) {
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
        comp, area: p.opts && p.opts.area, title, arg: p.arg,
        props: p.name === 'custom'
          ? (st, recent) => customProps(meta, line, recent ? recent.k : 0, title)
          : (st, recent) => {
            const k = recent ? recent.k : 0
            const read = makeReader(st.values)
            // lenient: 아직 기록되지 않은 값이 있어도 그릴 수 있는 만큼 그린다(게이트의 바인딩 검사는 이 값을 주지 않는다)
            return comp.fromValues(p.arg, withAutoPointer(p.name, p.opts || {}, read), read, { views: st.views, k, lenient: true, history: history ? (path) => history(path, k) : undefined })
          },
      }
    }).filter(Boolean)
  }
  const decls = (Array.isArray(meta && meta.views) ? meta.views : []).filter((d) => d && d.type !== 'log' && byLegacyType(d.type))
  const scalarDecls = decls.filter((d) => d.type === 'scalars')
  const { main, side } = arrangeViews(decls, meta && meta.categories)
  const line = (d, area) => {
    const comp = byLegacyType(d.type)
    return {
      comp, area, title: d.title || d.id,
      props: (st, recent) => {
        const s = st.views.get(d.id)
        if (!s) return null
        const p = comp.fromLegacy(d, s, recent)
        // 격자에 포인터가 없으면 scalars 뷰의 행·열 이름 쌍이 가리키는 칸에 포인터를 둔다
        if (comp.name === 'grid' && p && Array.isArray(p.pointers) && !p.pointers.length) {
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

export function createKitRenderer() {
  let c = null
  let shown = []
  const tr = createTransition()

  function prepare(view) {
    const input = view.input || null
    const comp = input && input.record === 'kit' ? input.composition : null
    const record = input && input.record === 'kit' ? 'kit' : 'verbs'
    if (c && c.frames === view.frames && c.meta === view.meta && c.record === record && c.comp === comp) return c
    const frames = view.frames || []
    const meta = view.meta || {}
    const replay = createReplay({ meta, frames })
    const lines = linesOf(meta, input, historyOf({ meta, frames }))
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
    c.caps = lines.map((l, i) => {
      if (typeof l.comp.cap !== 'function') return null
      const samples = []
      for (const k of c.sampleKs) {
        try { const p = l.props(replay.at(k), { k, ops: opsOf(frames[k - 1]) }); if (isProps(p)) samples.push(p) } catch { /* 값이 없는 프레임은 건너뛴다 */ }
      }
      return l.comp.cap({ arg: l.arg, props: lastProps[i], samples })
    })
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
    const cur = sceneAt(head, W, H)
    let nodes = cur
    if (head > 0) {
      const prev = build(head - 1, W, H)
      const changed = changedKeys(prev, cur)
      if (changed.size) {
        const { from } = findMoves(prev, cur)
        for (const n of cur) if (n.flow === 'shift' && from.has(n.key)) changed.delete(n.key)
        nodes = decorate(cur, changed)
      }
    }
    c.deco = { k: head, W, H, nodes }
    return nodes
  }

  const lineOfKey = (key) => parseInt(key, 10)
  const isSide = (i) => { const l = c.lines[i]; return !!l && (l.area || l.comp.area) === 'side' }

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
      if (isProps(p)) return { comp: l.comp, props: p, area: l.area, cap: c.caps[i] }
      blank.add(i)
      return { comp: placeholder(l.comp, l.title), props: {}, area: l.area, cap: c.caps[i] }
    })
    const nodes = buildScene(entries, W, H, (i) => makeEnv(i, c.layouts[i] ? { layout: c.layouts[i] } : {}))
    for (const n of nodes) if (n.key.endsWith(':empty:0')) blank.add(lineOfKey(n.key))
    return { nodes, blank }
  }

  /*
   * 줄별 가로 정렬 { boxes, dx }. 규칙: 모든 줄의 내용을 그 줄 상자의 가로 가운데에 둔다.
   * dx[i] 는 고른 프레임들에서 줄 i 의 내용이 차지한 범위를 상자 가운데로 옮기는 거리다(범위가 상자보다 넓으면 0).
   * 값이 없는 프레임은 범위에서 뺀다. 프레임마다 바뀌지 않게 (W, H) 마다 한 번 계산한다.
   */
  function alignFor(W, H) {
    if (c.align && c.align.W === W && c.align.H === H) return c.align
    const boxes = layoutBoxes(c.lines.map((l, i) => ({ area: l.area || l.comp.area, weight: l.comp.weight, cap: c.caps[i] })), W, H)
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
    const two = W >= TWO_COL_MIN_W && c.lines.some((_, i) => isSide(i)) && c.lines.some((_, i) => !isSide(i))
    if (two) {
      let mainX1 = -Infinity, sideX0 = Infinity
      for (const k of fitKs()) {
        for (const n of aligned(k, W, H)) {
          const b = extentOf(n)
          if (!b) continue
          if (isSide(lineOfKey(n.key))) sideX0 = Math.min(sideX0, b.x)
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
    return dx ? nodes.map((n) => (isSide(lineOfKey(n.key)) ? shiftX(n, dx) : n)) : nodes
  }

  function sceneAt(k, W = c ? c.W : DEFAULT_W, H = c ? c.H : DEFAULT_H) {
    if (!c) return []
    const head = Math.max(0, Math.min(c.replay.total, Math.trunc(k) || 0))
    if (c.cache && c.cache.k === head && c.cache.W === W && c.cache.H === H) return c.cache.nodes
    const nodes = build(head, W, H)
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

  return {
    draw(ctx, view) {
      prepare(view)
      c.W = view.W; c.H = view.H
      const head = Math.min(view.head || 0, c.replay.total)
      const scene = decorated(head, view.W, view.H)
      shown = tr.frame({
        id: c, head, scene, now: performance.now(),
        playing: !!view.playing, speed: view.speed || 1, reduced: prefersReducedMotion(),
      })
      c.head = head
      // 연출 설정이 켜진 키트 기록이면 이 프레임이 바꾼 이름을 읽는 줄 밖의 노드를 흐리게 그린다
      const focus = directOn() && c.record === 'kit' ? focusSet(refsOf(c.comp), c.replay.at(head).touched) : null
      const fit = fitFor(view.W, view.H)
      ctx.save()
      ctx.translate(fit.tx, fit.ty)
      ctx.scale(fit.s, fit.s)
      drawScene(ctx, applyFocus(shown, focus))
      ctx.restore()
    },

    /* 상태 줄 정보. 필드는 genericRenderer 의 stat 과 같다 */
    stat(view) {
      prepare(view)
      const head = Math.min(view.head || 0, c.replay.total)
      const frame = c.frames[head - 1] || null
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
        values,
        log,
        legend: c.legend,
        unverifiedViews: Array.isArray(c.meta.unverifiedViews) ? c.meta.unverifiedViews : [],
      }
    },

    /* (x, y) 에 그려진 노드의 src 에 그 값을 마지막으로 기록한 줄(line)을 더한 것. 없으면 null */
    hit(x, y) {
      // 캔버스 좌표를 장면 좌표로 되돌린다(draw 의 맞춤 변환의 역)
      const fit = c && c.fit ? c.fit : { s: 1, tx: 0, ty: 0 }
      const n = hitNode(shown, (x - fit.tx) / fit.s, (y - fit.ty) / fit.s)
      if (!n) return null
      return { ...n.src, line: lineOf(n.src, c ? c.head || 0 : 0) }
    },

    sceneAt(k) { return sceneAt(k) },

    /* 장면 좌표 (x, y) 가 마지막으로 그린 캔버스에서 놓인 자리 [x, y] */
    toCanvas(x, y) {
      const fit = c && c.fit ? c.fit : { s: 1, tx: 0, ty: 0 }
      return [x * fit.s + fit.tx, y * fit.s + fit.ty]
    },
  }
}

/*
 * 설정과 기록에 따라 매 호출 키트 렌더러와 기존 렌더러 중 하나에 맡기는 렌더러.
 * setting: 'legacy' | 'kit'. hit, sceneAt 는 키트 렌더러를 쓸 때만 값을 낸다.
 */
export function createAutoRenderer(setting) {
  const kit = createKitRenderer()
  const legacy = createGenericRenderer()
  let last = 'legacy'
  const use = (view) => {
    last = pickRenderer(view && view.input, setting)
    return last === 'kit' ? kit : legacy
  }
  return {
    draw(ctx, view) { use(view).draw(ctx, view) },
    stat(view) { return use(view).stat(view) },
    hit(x, y) { return last === 'kit' ? kit.hit(x, y) : null },
    sceneAt(k) { return last === 'kit' ? kit.sceneAt(k) : null },
    toCanvas(x, y) { return last === 'kit' ? kit.toCanvas(x, y) : [x, y] },
    current() { return last },
  }
}
