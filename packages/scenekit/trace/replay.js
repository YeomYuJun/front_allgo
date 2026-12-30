// 봉투 하나의 재생 읽기. 프레임 k개를 적용한 뷰 상태와 rec 값 저장소를 돌려준다.
// SNAPSHOT_EVERY 프레임마다 스냅샷을 두고, 직전 위치에서 앞으로 가면 거기서 이어 적용한다.

import { VIEW_TYPES } from './schema.js'
import { initStates, cloneStates, applyOp, applyRecSet, cloneRecValues } from './state.js'

export const SNAPSHOT_EVERY = 256

function opsOf(frame) {
  if (!frame || !frame.args) return []
  return frame.op === 'group' && Array.isArray(frame.args.ops) ? frame.args.ops : [frame]
}

/*
 * envelope: runTraceGate 나 runKitGate 가 돌려준 봉투 하나
 * 반환: { total, at(k), line(k) }. at(k) 는 { views, values, touched } 이고 다음 at 호출에서 같은 객체를 다시 쓸 수 있다.
 * k번째 프레임은 frames[k - 1] 이다. at(0) 의 touched 는 비어 있고 line(0) 은 null 이다.
 */
export function createReplay(envelope) {
  const frames = Array.isArray(envelope?.frames) ? envelope.frames : []
  const decls = (Array.isArray(envelope?.meta?.views) ? envelope.meta.views : []).filter((d) => d && VIEW_TYPES[d.type])
  const declsById = new Map(decls.map((d) => [d.id, d]))
  const kinds = new Map((Array.isArray(envelope?.meta?.names) ? envelope.meta.names : []).filter((n) => n).map((n) => [n.name, n.kind]))
  const total = frames.length
  const snaps = new Map([[0, { views: initStates(decls), values: new Map() }]])
  let cur = null

  function apply(st, frame, k) {
    for (const o of opsOf(frame)) {
      if (o.op === 'rec') {
        if (o.args.set && typeof o.args.set === 'object') applyRecSet(st.values, o.args.set, kinds)
        continue
      }
      const decl = declsById.get(o.args.v)
      const vs = st.views.get(o.args.v)
      if (!decl || !vs || typeof o.op !== 'string') continue
      applyOp(decl, vs, o.op.slice(o.op.indexOf('.') + 1), o.args, k)
    }
  }

  function copy(st) {
    return { views: cloneStates(declsById, st.views), values: cloneRecValues(st.values) }
  }

  function touchedBy(frame) {
    const views = new Set(), names = new Set()
    for (const o of opsOf(frame)) {
      if (o.op === 'rec') { for (const n of Object.keys(o.args.set || {})) names.add(n) }
      else if (declsById.has(o.args.v)) views.add(o.args.v)
    }
    // 근거로 읽은 칸의 이름도 이 프레임이 다룬 이름이다(연출 계층이 그 줄을 흐리게 하지 않는다)
    const from = frame && frame.why && frame.why.from
    if (from && typeof from === 'object') for (const n of Object.keys(from)) names.add(n)
    return { views, names }
  }

  function clamp(k) {
    const n = Math.trunc(Number(k))
    return Number.isFinite(n) ? Math.max(0, Math.min(total, n)) : 0
  }

  function at(k) {
    const head = clamp(k)
    let base = Math.floor(head / SNAPSHOT_EVERY) * SNAPSHOT_EVERY
    while (base > 0 && !snaps.has(base)) base -= SNAPSHOT_EVERY
    let st, i
    if (cur && cur.k <= head && cur.k >= base) {
      st = cur.st; i = cur.k
    } else {
      st = copy(snaps.get(base)); i = base
    }
    for (; i < head; i++) {
      apply(st, frames[i], i)
      if ((i + 1) % SNAPSHOT_EVERY === 0 && !snaps.has(i + 1)) snaps.set(i + 1, copy(st))
    }
    cur = { k: head, st }
    return { views: st.views, values: st.values, touched: touchedBy(head > 0 ? frames[head - 1] : null) }
  }

  function line(k) {
    const n = clamp(k)
    const f = n > 0 ? frames[n - 1] : null
    return f && Number.isInteger(f.line) ? f.line : null
  }

  return { total, at, line }
}
