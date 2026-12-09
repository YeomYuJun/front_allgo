// 키트 렌더러. frameLab 의 renderer 계약 { draw(ctx, view), stat(view) } 에 hit(x, y), sceneAt(k) 를 더한다.
// view.input.record 가 'kit' 이면 composition.scene 의 구성 줄을, 아니면 meta.views 를 fromLegacy 로 바꾼 기본 구성을 그린다.
// layout(props) 가 있는 구성 요소는 마지막 프레임 props 로 한 번 계산한 고정 배치를 env.layout 으로 넘긴다.

import { TAGS } from '../tracer/schema.js'
import { createReplay } from '../tracer/replay.js'
import { arrangeViews } from '../traceViews/layoutRules.js'
import { createGenericRenderer } from '../traceViews/genericRenderer.js'
import { fmt, TITLE_H } from '../traceViews/style.js'
import { prefersReducedMotion } from '../motion.js'
import { getComponent, byLegacyType, makeReader, makeEnv } from './registry.js'
import { parseLine } from './compose.js'
import { buildScene } from './layout.js'
import { titleNodes, emptyNode } from './common.js'
import { createTransition } from './core/transition.js'
import { drawScene } from './core/draw.js'
import { customComponent, customProps } from './custom.js'
import { hitNode } from './core/hit.js'
import { directOn, refsOf, focusSet, applyFocus } from './direct.js'

export const RENDERERS = ['legacy', 'kit']
// 범례를 정할 때 장면을 만들어 볼 프레임 수(처음과 끝 포함, 고르게)
const LEGEND_SAMPLES = 24
const DEFAULT_W = 800, DEFAULT_H = 480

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
            return comp.fromValues(p.arg, p.opts || {}, makeReader(st.values), { views: st.views, k, history: history ? (path) => history(path, k) : undefined })
          },
      }
    }).filter(Boolean)
  }
  const decls = (Array.isArray(meta && meta.views) ? meta.views : []).filter((d) => d && d.type !== 'log' && byLegacyType(d.type))
  const { main, side } = arrangeViews(decls, meta && meta.categories)
  const line = (d, area) => {
    const comp = byLegacyType(d.type)
    return {
      comp, area, title: d.title || d.id,
      props: (st, recent) => { const s = st.views.get(d.id); return s ? comp.fromLegacy(d, s, recent) : null },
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
    // 줄별 최대 높이. 프레임마다 상자가 움직이지 않게 구성 줄 인자와 마지막 프레임 props 로 한 번 정한다
    c.caps = lines.map((l, i) => (typeof l.comp.cap === 'function' ? l.comp.cap({ arg: l.arg, props: lastProps[i] }) : null))
    c.legend = legendOf()
    return c
  }

  /* 프레임 k 의 장면. 값이 없거나 바인딩이 실패한 줄은 제목과 빈 안내로 그린다 */
  function build(k, W, H) {
    const st = c.replay.at(k)
    const recent = { k, ops: opsOf(c.frames[k - 1]) }
    const entries = c.lines.map((l, i) => {
      const p = l.props(st, recent)
      if (isProps(p)) return { comp: l.comp, props: p, area: l.area, cap: c.caps[i] }
      return { comp: placeholder(l.comp, l.title), props: {}, area: l.area, cap: c.caps[i] }
    })
    return buildScene(entries, W, H, (i) => makeEnv(i, c.layouts[i] ? { layout: c.layouts[i] } : {}))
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
      const scene = sceneAt(head, view.W, view.H)
      shown = tr.frame({
        id: c, head, scene, now: performance.now(),
        playing: !!view.playing, speed: view.speed || 1, reduced: prefersReducedMotion(),
      })
      c.head = head
      // 연출 설정이 켜진 키트 기록이면 이 프레임이 바꾼 이름을 읽는 줄 밖의 노드를 흐리게 그린다
      const focus = directOn() && c.record === 'kit' ? focusSet(refsOf(c.comp), c.replay.at(head).touched) : null
      drawScene(ctx, applyFocus(shown, focus))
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
      const n = hitNode(shown, x, y)
      if (!n) return null
      return { ...n.src, line: lineOf(n.src, c ? c.head || 0 : 0) }
    },

    sceneAt(k) { return sceneAt(k) },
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
    current() { return last },
  }
}
