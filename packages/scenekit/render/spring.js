// 스프링 움직임. 장면 노드의 수치 필드를 목표값으로 끌어당기는 감쇠 스프링으로 움직인다.
// 자리는 넘침 없이 붙고 높이(lift)는 조금 넘쳤다 가라앉는다. 판 위에서 빠르게 옮겨 가는 노드는 속력에 비례해 떠오른다.
// DOM 과 three 에 기대지 않는다.

const PLACE = ['x', 'y', 'w', 'h', 'radius', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'size', 'd']
const DEPTH = ['lift', 'lift1', 'lift2']
// 자리 스프링: 고유 각진동수(1/초)와 감쇠비
export const PLACE_W = 13.8, PLACE_ZETA = 0.95
// 높이 스프링: 올라갈 때와 내려갈 때의 각진동수, 감쇠비
export const LIFT_W_UP = 17.5, LIFT_W_DOWN = 14, LIFT_ZETA = 0.74
export const FADE_RATE = 9
// 옮겨 가는 노드가 떠오르는 높이: 속력(px/초)에 곱하는 값과 상한(px). 음의 방향으로 가는 노드는 HOP_BACK 배만 떠서 맞바꾸는 두 칸이 서로 넘어간다
export const HOP_GAIN = 0.07, HOP_MAX = 46, HOP_BACK = 0.3
// 처음 나타날 때 자리에 따라 늦추는 시간의 상한(초)
export const WAVE_SPAN = 0.55
// 값이 바뀐 칸의 발광이 줄어드는 비율(1/초)과 수 값을 세는 시간(초)
export const FLASH_RATE = 3.2, COUNT_SECS = 0.55
// 한 프레임에 여러 칸이 바뀔 때: 기준 칸에서의 거리(px)를 이 속력(px/초)으로 나눈 만큼 늦춘다. 상한(초)
export const SPREAD_SPEED = 950, SPREAD_MAX = 0.35
const REST = 0.05
const STEP = 1 / 240

const isRound = (n) => n.kind === 'circle' || n.kind === 'ball'
const anchor = (n) => (isRound(n) ? [n.cx, n.cy] : n.kind === 'line' || n.kind === 'arrow' ? [n.x1, n.y1] : n.kind === 'path' ? n.points[0] : [n.x, n.y])
const placeOf = (n) => (isRound(n) ? { cx: n.cx, cy: n.cy } : { x: n.x, y: n.y })
const NUM = /^-?\d+(\.\d+)?$/

/* 감쇠 스프링 한 단계. s: { x, v }. w: 각진동수, zeta: 감쇠비 */
export function stepSpring(s, goal, dt, w, zeta) {
  s.v += (w * w * (goal - s.x) - 2 * zeta * w * s.v) * dt
  s.x += s.v * dt
}

/* s 를 goal 로 dt 초 동안 움직인다(1/240초 하위 단계). 아직 움직이면 true */
export function advanceSpring(s, goal, dt, w, zeta, rest = 1e-3) {
  let left = Math.max(0, dt)
  while (left > 1e-6) { const h = Math.min(STEP, left); left -= h; stepSpring(s, goal, h, w, zeta) }
  if (Math.abs(goal - s.x) > rest || Math.abs(s.v) > rest * 10) return true
  s.x = goal; s.v = 0
  return false
}

/* 같은 묶음('<줄>:<역할>')의 칸 둘이 서로의 글자를 가졌으면 맞바꿈. 큐(flow 'shift')는 한 칸 밀림. 반환 { from: Map<key, 직전 노드>, gone, moved } */
function findMoves(prev, next) {
  const from = new Map(), gone = [], moved = new Set()
  const before = new Map(prev.map((n) => [n.key, n]))
  const groupOf = (key) => { const i = typeof key === 'string' ? key.lastIndexOf(':') : -1; return i < 0 ? null : { group: key.slice(0, i), idx: key.slice(i + 1) } }
  const groups = new Map()
  for (const b of next) {
    if (b.kind !== 'rect' && !isRound(b)) continue
    const g = groupOf(b.key)
    if (!g) continue
    if (!groups.has(g.group)) groups.set(g.group, [])
    groups.get(g.group).push(b)
  }
  const txt = (n) => n.text ?? ''
  for (const [group, cells] of groups) {
    if (cells.some((b) => b.flow === 'shift')) {
      const byIdx = (n) => Number(groupOf(n.key).idx)
      const A = prev.filter((a) => a.kind === 'rect' && a.flow === 'shift' && groupOf(a.key)?.group === group).sort((x, y) => byIdx(x) - byIdx(y))
      const B = cells.slice().sort((x, y) => byIdx(x) - byIdx(y))
      const same = A.length === B.length && A.every((a, i) => txt(a) === txt(B[i]))
      const shifted = A.length >= 2 && B.length >= A.length - 1 && A.slice(1).every((a, i) => txt(a) === txt(B[i]))
      if (!same && shifted) {
        for (let i = 0; i < A.length - 1; i++) from.set(B[i].key, A[i + 1])
        gone.push(A[0])
        for (const a of A) moved.add(a.key)
      }
      continue
    }
    const changed = cells.filter((b) => { const a = before.get(b.key); return a && a.kind === b.kind && txt(a) !== txt(b) })
    if (changed.length !== 2) continue
    const [b1, b2] = changed
    const a1 = before.get(b1.key), a2 = before.get(b2.key)
    if (txt(a1) === txt(b2) && txt(a2) === txt(b1)) { from.set(b1.key, a2); from.set(b2.key, a1) }
  }
  return { from, gone, moved }
}

/*
 * 스프링 상태. frame({ id, head, scene, now, reduced, playing, speed, origin }) 은 지금 그릴 노드 배열을, moving() 은 움직이는 노드가 있는지를 돌려준다.
 * 새 key 는 자리 순서대로 늦춰져 올라오고, id 가 바뀌어도 같은 key 가 절반 이상이면 그 자리에서 옮겨 간다. 맞바꾼 칸은 서로의 자리에서 출발한다.
 * 여러 칸이 한 번에 바뀌면 origin(장면 px, 없으면 active 칸)에서 먼 칸일수록 늦게 바뀐다.
 */
export function createSprings() {
  const items = new Map()
  let lastId, lastHead = null, lastNow = 0, moving = false, started = false
  let prevScene = []

  function enter(n, now, wave) {
    const val = {}, vel = {}
    for (const f of PLACE) if (typeof n[f] === 'number') { val[f] = n[f]; vel[f] = 0 }
    for (const f of DEPTH) { val[f] = 0; vel[f] = 0 }
    const pts = Array.isArray(n.points) ? n.points.map((p) => p.slice()) : null
    return { target: n, val, vel, pts, lifts: pts ? pts.map(() => 0) : null, liftsVel: pts ? pts.map(() => 0) : null, opacity: 0, flash: 0, hop: 0, wake: now + wave * 1000, gone: false, pending: null, count: null, outKey: null }
  }

  /* 새 목표를 넣는다. 글자가 바뀌면 발광을 켜고, 두 값이 수이면 세기를 시작한다 */
  function retarget(it, n, now, quiet, reduced) {
    const a = it.target.text ?? '', b = n.text ?? ''
    if (a !== b && !quiet) {
      it.flash = reduced ? 0 : 1
      if (!reduced && NUM.test(a) && NUM.test(b)) it.count = { from: Number(a), to: Number(b), dec: (b.split('.')[1] || '').length, t0: now }
      else it.count = null
    }
    it.target = n
    it.gone = false
  }

  function spring(it, f, goal, dt, w, zeta) {
    const s = { x: it.val[f], v: it.vel[f] }
    stepSpring(s, goal, dt, w, zeta)
    it.val[f] = s.x; it.vel[f] = s.v
    if (Math.abs(goal - s.x) > REST || Math.abs(s.v) > REST * 20) return true
    it.val[f] = goal; it.vel[f] = 0
    return false
  }

  function integrate(it, dt) {
    const t = it.target
    let busy = false
    let vx = 0, vy = 0
    for (const f of PLACE) {
      if (typeof t[f] !== 'number') continue
      if (typeof it.val[f] !== 'number') { it.val[f] = t[f]; it.vel[f] = 0 }
      if (spring(it, f, t[f], dt, PLACE_W, PLACE_ZETA)) busy = true
      if (f === 'x' || f === 'cx') vx += it.vel[f]
      if (f === 'y' || f === 'cy') vy += it.vel[f]
    }
    for (const f of DEPTH) {
      const goal = t[f] || 0
      if (spring(it, f, goal, dt, goal > it.val[f] ? LIFT_W_UP : LIFT_W_DOWN, LIFT_ZETA)) busy = true
    }
    if (it.pts && Array.isArray(t.points) && t.points.length === it.pts.length) {
      for (let i = 0; i < it.pts.length; i++) {
        for (let k = 0; k < 2; k++) {
          const d = t.points[i][k] - it.pts[i][k]
          if (Math.abs(d) > REST) { it.pts[i][k] += d * Math.min(1, dt * 14); busy = true } else it.pts[i][k] = t.points[i][k]
        }
        const goal = (t.lifts && t.lifts[i]) || 0
        const s = { x: it.lifts[i], v: it.liftsVel[i] }
        stepSpring(s, goal, dt, goal > s.x ? LIFT_W_UP : LIFT_W_DOWN, LIFT_ZETA)
        it.lifts[i] = s.x; it.liftsVel[i] = s.v
        if (Math.abs(goal - s.x) > REST || Math.abs(s.v) > REST * 20) busy = true
      }
    } else if (Array.isArray(t.points)) {
      it.pts = t.points.map((p) => p.slice())
      it.lifts = t.points.map((_, i) => (t.lifts && t.lifts[i]) || 0)
      it.liftsVel = t.points.map(() => 0)
    }
    // 판 위에서 옮겨 가는 속력만큼 떠오른다. 음의 방향으로 가는 노드는 덜 떠서 마주 지나는 칸과 겹치지 않는다
    const speed = Math.hypot(vx, vy)
    const hopGoal = Math.min(HOP_MAX, speed * HOP_GAIN) * (vx + vy >= 0 ? 1 : HOP_BACK)
    it.hop += (hopGoal - it.hop) * Math.min(1, dt * 18)
    if (it.hop > REST) busy = true
    const fade = it.gone ? 0 : t.opacity ?? 1
    if (Math.abs(fade - it.opacity) > 0.01) { it.opacity += (fade - it.opacity) * Math.min(1, dt * FADE_RATE); busy = true } else it.opacity = fade
    if (it.flash > 0.01) { it.flash *= Math.exp(-dt * FLASH_RATE); busy = true } else it.flash = 0
    return busy
  }

  function snap(it) {
    if (it.pending) { it.target = it.pending.n; it.pending = null }
    const t = it.target
    for (const f of PLACE) if (typeof t[f] === 'number') { it.val[f] = t[f]; it.vel[f] = 0 }
    for (const f of DEPTH) { it.val[f] = t[f] || 0; it.vel[f] = 0 }
    if (Array.isArray(t.points)) { it.pts = t.points.map((p) => p.slice()); it.lifts = t.points.map((_, i) => (t.lifts && t.lifts[i]) || 0); it.liftsVel = t.points.map(() => 0) }
    it.opacity = it.gone ? 0 : t.opacity ?? 1
    it.hop = 0; it.flash = 0; it.count = null; it.wake = 0
  }

  function output(it, now) {
    const t = it.target
    const n = { ...t, ...it.val, opacity: Math.max(0, Math.min(1, it.opacity)) }
    if (it.outKey) n.key = it.outKey
    if (it.pts) { n.points = it.pts; if (it.lifts.some((v) => v > REST)) n.lifts = it.lifts.map((v) => Math.max(0, v)) }
    if (t.kind === 'line' || t.kind === 'arrow') {
      n.lift1 = Math.max(0, it.val.lift1 + (t.lift1 === undefined ? it.val.lift : 0))
      n.lift2 = Math.max(0, it.val.lift2 + (t.lift2 === undefined ? it.val.lift : 0))
      delete n.lift
    } else {
      n.lift = Math.max(0, it.val.lift + it.hop)
      delete n.lift1; delete n.lift2
    }
    if (it.flash > 0) n.flash = it.flash
    if (it.count) {
      const p = Math.min(1, (now - it.count.t0) / (COUNT_SECS * 1000))
      if (p >= 1) it.count = null
      else { const e = 1 - Math.pow(1 - p, 3); n.text = (it.count.from + (it.count.to - it.count.from) * e).toFixed(it.count.dec) }
    }
    return n
  }

  /* 지금 장면에서 늦춤의 기준 자리. origin 이 없으면 active 칸 */
  function originOf(scene, origin) {
    if (Array.isArray(origin)) return origin
    const a = scene.find((n) => n.tag === 'active' && (n.kind === 'rect' || isRound(n)))
    if (!a) return null
    return isRound(a) ? [a.cx, a.cy] : [a.x + a.w / 2, a.y + a.h / 2]
  }

  return {
    frame({ id, head = null, scene, now, reduced = false, playing = false, speed = 1, origin = null }) {
      let fresh = !started
      if (started && id !== lastId) {
        let kept = 0
        for (const n of scene) { const it = items.get(n.key); if (it && it.target.kind === n.kind) kept++ }
        fresh = kept * 2 < scene.length
      }
      if (fresh) items.clear()
      const newId = id !== lastId
      started = true; lastId = id
      if (!lastNow) lastNow = now
      // 맞바꾼 칸과 한 칸 밀린 칸: head 가 1~2 칸 바뀐 같은 기록에서만 본다
      const step = head !== null && lastHead !== null && !newId ? head - lastHead : 0
      const moves = step && Math.abs(step) <= 2 && !reduced ? findMoves(prevScene, scene) : null
      if (head !== null) lastHead = head
      // 처음 보는 key 의 늦춤: 장면의 왼쪽 위에서 오른쪽 아래로
      const newcomers = scene.filter((n) => { const it = items.get(n.key); return !it || it.target.kind !== n.kind })
      let span = 1, minS = 0
      if (newcomers.length) {
        const sums = newcomers.map((n) => { const [x, y] = anchor(n); return x + y })
        minS = Math.min(...sums); span = Math.max(1, Math.max(...sums) - minS)
      }
      // 글자가 바뀐 칸(맞바꿈 제외)이 둘 이상이면 기준 자리에서의 거리만큼 늦춘다
      const changed = []
      if (step && !reduced) {
        for (const n of scene) {
          const it = items.get(n.key)
          if (it && it.target.kind === n.kind && !(moves && moves.from.has(n.key)) && (it.target.text ?? '') !== (n.text ?? '')) changed.push(n)
        }
      }
      const at = changed.length > 1 ? originOf(scene, origin) : null
      const interval = playing ? 1 / Math.max(speed || 1, 1e-6) : Infinity
      const cap = Math.min(SPREAD_MAX, interval * 0.5)
      const delays = new Map()
      if (at) for (const n of changed) { const [x, y] = anchor(n); delays.set(n.key, Math.min(cap, (Math.abs(x - at[0]) + Math.abs(y - at[1])) / SPREAD_SPEED)) }

      const seen = new Set()
      for (const n of scene) {
        seen.add(n.key)
        let it = items.get(n.key)
        if (!it || it.target.kind !== n.kind) {
          const [x, y] = anchor(n)
          it = enter(n, now, reduced ? 0 : ((x + y - minS) / span) * WAVE_SPAN)
          items.set(n.key, it)
          continue
        }
        const src = moves && moves.from.get(n.key)
        if (src) {
          // 맞바꾼 칸: 직전 칸의 자리와 높이에서 출발한다. 글자는 같은 값이 옮겨 온 것이라 발광하지 않는다
          if (it.pending) { it.target = it.pending.n; it.pending = null }
          for (const [f, v] of Object.entries(placeOf(src))) { it.val[f] = v; it.vel[f] = 0 }
          it.val.lift = src.lift || 0; it.vel.lift = 0
          it.count = null; it.flash = 0
          retarget(it, n, now, true, reduced)
          continue
        }
        const d = delays.get(n.key)
        if (d > 0) { it.pending = { n, at: now + d * 1000 }; it.gone = false; continue }
        if (it.pending) { it.pending.n = n; continue }
        retarget(it, n, now, false, reduced)
      }
      if (moves) {
        // 한 칸 밀려 맨 앞에서 빠진 값은 제자리에서 흐려진다
        for (const a of moves.gone) {
          const ghost = enter(a, now, 0)
          for (const f of DEPTH) ghost.val[f] = a[f] || 0
          ghost.opacity = a.opacity ?? 1; ghost.gone = true; ghost.outKey = `${a.key}:gone`
          items.set(`${a.key}:gone`, ghost)
          seen.add(`${a.key}:gone`)
        }
        for (const k of moves.moved) if (!seen.has(k)) items.delete(k)
      }
      for (const [key, it] of items) if (!seen.has(key)) { if (it.gone && it.opacity <= 0.02) items.delete(key); else it.gone = true }
      prevScene = scene

      let left = Math.min(0.1, Math.max(0, (now - lastNow) / 1000))
      lastNow = now
      moving = false
      if (reduced) { for (const it of items.values()) snap(it) } else {
        for (const it of items.values()) {
          if (it.pending && now >= it.pending.at) { const n = it.pending.n; it.pending = null; retarget(it, n, now, false, reduced) }
          if (it.pending || it.count) moving = true
        }
        while (left > 1e-6) {
          const dt = Math.min(STEP, left)
          left -= dt
          for (const it of items.values()) {
            if (now < it.wake) { moving = true; continue }
            if (integrate(it, dt)) moving = true
          }
        }
      }
      const out = []
      for (const n of scene) { const it = items.get(n.key); if (it) out.push(output(it, now)) }
      for (const [key, it] of items) if (it.gone && it.opacity > 0.02 && !seen.has(key)) out.push({ ...output(it, now), key: it.outKey || `${key}:gone` })
      for (const [key, it] of items) if (it.outKey && it.opacity > 0.02 && seen.has(key)) out.push(output(it, now))
      return out
    },
    moving() { return moving },
  }
}
