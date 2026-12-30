// agm-trace/1 봉투의 범용 렌더러. frameLab 의 renderer 계약 { draw(ctx, view), stat(view) } 을 구현한다.
// meta.views 로 캔버스를 나누고 유형별 모듈에 그리기를 맡긴다.
// 256프레임마다 뷰 상태 스냅샷을 저장하고 가장 가까운 스냅샷(또는 직전 상태)에서 이어 적용한다.

import { TAGS } from '../../trace/schema.js'
import { initStates, applyFrame, cloneStates } from '../../trace/state.js'
import array1d from './array1d.js'
import array2d from './array2d.js'
import graph from './graph.js'
import tree from './tree.js'
import stack from './stack.js'
import queue from './queue.js'
import heap from './heap.js'
import map from './map.js'
import scalars from './scalars.js'
import intervals from './intervals.js'
import log from './log.js'
import { fmt, leftText, sans, fgMute, TITLE_H } from '../style.js'
import { arrangeViews } from '../../scene/layoutRules.js'

export const SNAPSHOT_EVERY = 256

import { EMPTY_TEXT } from '../../scene/text.js'
export { EMPTY_TEXT }

/* 그릴 내용이 없는 상태인지. 배열과 격자는 빈 칸을 그리므로 크기가 정해지지 않았을 때만 해당한다 */
export function isEmptyState(type, st) {
  switch (type) {
    case 'array1d':
    case 'array2d': return st.values.length === 0
    case 'map': return st.entries.size === 0 && st.tags.size === 0
    case 'scalars': return st.vars.size === 0
    case 'stack':
    case 'queue': return st.items.length === 0
    case 'heap': return st.size === 0
    case 'graph':
    case 'tree': return st.nodes.size === 0
    case 'intervals': return st.items.size === 0 && st.sweep === null
    default: return false
  }
}

export const VIEW_MODULES = { array1d, array2d, graph, tree, stack, queue, heap, map, scalars, intervals, log }

const PAD = 12, GAP = 16

function stackColumn(list, x, y, w, h, out) {
  const total = list.reduce((s, d) => s + VIEW_MODULES[d.type].weight, 0)
  const free = h - GAP * (list.length - 1)
  let cy = y
  for (const d of list) {
    const bh = (free * VIEW_MODULES[d.type].weight) / total
    out.set(d.id, { x, y: cy, w, h: bh })
    cy += bh + GAP
  }
}

/* 뷰별 그리기 영역. 유형별 배치 규칙(layoutRules.js)으로 넓은 열(main)과 오른쪽 열을 정한다.
   넓은 화면에서 두 열 모두에 뷰가 있으면 두 열, 아니면 main 뒤에 나머지를 이어 한 열 */
export function layoutBoxes(decls, W, H, categories = null) {
  const out = new Map()
  const vs = decls.filter((d) => VIEW_MODULES[d.type]?.draw)
  if (!vs.length) return out
  const { main, side } = arrangeViews(vs, categories)
  const iw = W - 2 * PAD, ih = H - 2 * PAD
  if (main.length && side.length && W >= 560) {
    const mw = Math.round((iw - GAP) * 0.66)
    stackColumn(main, PAD, PAD, mw, ih, out)
    stackColumn(side, PAD + mw + GAP, PAD, iw - mw - GAP, ih, out)
  } else {
    stackColumn([...main, ...side], PAD, PAD, iw, ih, out)
  }
  return out
}

function opsOf(frame) {
  if (!frame) return []
  return frame.op === 'group' ? frame.args.ops : [frame]
}

/* 기록에 나온 tag 를 범례 순서로. visit/enter 는 렌더러가 붙이는 기본 tag 를 더한다 */
function legendOf(frames) {
  const used = new Set()
  for (const f of frames) {
    for (const o of opsOf(f)) {
      if (o.op === 'rec') continue
      if (o.args.tag) used.add(o.args.tag)
      if (o.op === 'graph.visit' || o.op === 'graph.relax') { used.add('done'); used.add('active') }
      if (o.op === 'tree.enter' || o.op === 'tree.call') { used.add('active'); used.add('candidate') }
      if (o.op === 'tree.exit' || o.op === 'tree.ret') used.add('done')
    }
  }
  return TAGS.filter((t) => used.has(t))
}

export function createGenericRenderer() {
  let c = null

  function prepare(view) {
    if (c && c.frames === view.frames && c.meta === view.meta) return c
    const decls = Array.isArray(view.meta?.views) ? view.meta.views.filter((d) => VIEW_MODULES[d.type]) : []
    const declsById = new Map(decls.map((d) => [d.id, d]))
    const frames = view.frames || []
    const initial = initStates(decls)
    const layouts = new Map()
    const needLayout = decls.filter((d) => VIEW_MODULES[d.type].layout)
    if (needLayout.length) {
      const final = cloneStates(declsById, initial)
      for (let k = 0; k < frames.length; k++) applyFrame(declsById, final, frames[k], k)
      for (const d of needLayout) layouts.set(d.id, VIEW_MODULES[d.type].layout(d, final.get(d.id)))
    }
    c = {
      frames, meta: view.meta, decls, declsById, layouts,
      snaps: new Map([[0, initial]]),
      cur: null,
      legend: legendOf(frames),
      boxes: null, W: -1, H: -1,
    }
    return c
  }

  /* head 개 프레임을 적용한 상태. 직전 상태가 가장 가까운 스냅샷보다 앞서 있으면 거기서 이어 간다 */
  function statesAt(head) {
    let base = Math.floor(head / SNAPSHOT_EVERY) * SNAPSHOT_EVERY
    while (base > 0 && !c.snaps.has(base)) base -= SNAPSHOT_EVERY
    let states, k
    if (c.cur && c.cur.k <= head && c.cur.k >= base) {
      states = c.cur.states; k = c.cur.k
    } else {
      states = cloneStates(c.declsById, c.snaps.get(base)); k = base
    }
    for (; k < head; k++) {
      applyFrame(c.declsById, states, c.frames[k], k)
      if ((k + 1) % SNAPSHOT_EVERY === 0 && !c.snaps.has(k + 1)) c.snaps.set(k + 1, cloneStates(c.declsById, states))
    }
    c.cur = { k: head, states }
    return states
  }

  return {
    draw(ctx, view) {
      prepare(view)
      if (!c.decls.length) return
      if (c.W !== view.W || c.H !== view.H || !c.boxes) {
        c.boxes = layoutBoxes(c.decls, view.W, view.H, view.meta && view.meta.categories)
        c.W = view.W; c.H = view.H
      }
      const head = Math.min(view.head, c.frames.length)
      const states = statesAt(head)
      const ops = opsOf(c.frames[head - 1])
      for (const d of c.decls) {
        const mod = VIEW_MODULES[d.type]
        const box = c.boxes.get(d.id)
        if (!mod.draw || !box || box.w < 8 || box.h < 8) continue
        ctx.save()
        ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip()
        const st = states.get(d.id)
        mod.draw(ctx, box, d, st, { layout: c.layouts.get(d.id), ops, k: head })
        // 제목만 남는 빈 뷰에는 비어 있다는 글을 적는다
        if (isEmptyState(d.type, st) && box.h >= TITLE_H + 20) {
          leftText(ctx, EMPTY_TEXT, box.x, box.y + TITLE_H + 10, box.w, fgMute(), sans(12))
        }
        ctx.restore()
      }
    },

    /* 상태 줄 정보: 프레임 위치, 코드 줄, 핵심 값 3개(첫 scalars 뷰), log 글, 범례 tag */
    stat(view) {
      prepare(view)
      const head = Math.min(view.head || 0, c.frames.length)
      const frame = c.frames[head - 1] || null
      const states = statesAt(head)
      const sv = c.decls.find((d) => d.type === 'scalars')
      const lv = c.decls.find((d) => d.type === 'log')
      const values = sv ? [...states.get(sv.id).vars.values()].slice(0, 3).map((x) => ({ name: x.name, value: fmt(x.value) })) : []
      return {
        phase: view.phase,
        frame: head,
        total: c.frames.length,
        line: frame && Number.isInteger(frame.line) ? frame.line : null,
        op: frame ? frame.op : null,
        note: frame && frame.note ? frame.note : null,
        why: null,
        values,
        changes: [],
        log: lv ? log.stat(states.get(lv.id)) : null,
        legend: c.legend,
        unverifiedViews: Array.isArray(c.meta?.unverifiedViews) ? c.meta.unverifiedViews : [],
      }
    },
  }
}
