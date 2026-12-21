// 스프링 움직임. 장면 노드의 수치 필드를 목표값으로 끌어당기는 감쇠 스프링으로 움직인다.
// 자리는 넘침 없이 붙고 높이(lift)는 조금 넘쳤다 가라앉는다. 판 위에서 빠르게 옮겨 가는 노드는 속력에 비례해 떠오른다.
// DOM 과 three 에 기대지 않는다. 수 하나의 스프링은 gfx/springs.js 의 것을 쓴다.

import { stepSpring, advanceSpring, SPRING_STEP } from '../gfx/springs.js'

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
// 값이 바뀐 칸의 발광이 줄어드는 비율(1/초)
export const FLASH_RATE = 3.2
// 한 프레임에 여러 칸이 바뀔 때: 기준 칸에서의 거리(px)를 이 속력(px/초)으로 나눈 만큼 늦춘다. 상한(초)
export const SPREAD_SPEED = 950, SPREAD_MAX = 0.35
const REST = 0.05
const STEP = SPRING_STEP

// 멈춘 노드의 높이가 이만큼(px) 이하로만 바뀌면 스프링 없이 바로 옮긴다
export const LIFT_NUDGE = 1
// 거의 멈춘 것으로 보는 높이 속력의 상한(px/초)
const NEAR_REST_SPEED = 5

// 스프링이 움직이거나 발광·세기를 시작하는 필드. 이 밖의 필드(색, tag 등)는 바뀌어도 출력만 다시 만들면 된다
const MOTION = [...PLACE, 'kind', 'opacity', 'text']

/*
 * 스프링을 깨울 필요가 없는 변화인지: MOTION 필드와 points, lifts 가 같고 높이 필드(lift, lift1, lift2)의 차가 모두 LIFT_NUDGE 이하.
 * 색이나 tag 처럼 스프링이 다루지 않는 필드는 달라도 된다
 */
export function liftNudge(a, b) {
  for (const k of MOTION) if (a[k] !== b[k]) return false
  if (JSON.stringify(a.points) !== JSON.stringify(b.points) || JSON.stringify(a.lifts) !== JSON.stringify(b.lifts)) return false
  for (const k of DEPTH) if (Math.abs((a[k] || 0) - (b[k] || 0)) > LIFT_NUDGE) return false
  return true
}

/* 두 장면 노드의 필드가 모두 같은지(배열과 객체 필드는 내용으로 비교한다) */
export function sameNode(a, b) {
  if (a === b) return true
  for (const k in a) if (!(k in b)) return false
  for (const k in b) {
    const x = a[k], y = b[k]
    if (x === y) continue
    if (x && y && typeof x === 'object' && typeof y === 'object') { if (!sameValue(x, y)) return false; continue }
    return false
  }
  return true
}

/* 배열과 객체를 내용으로 비교한다(장면 노드의 src, fill, points, lifts) */
function sameValue(x, y) {
  if (x === y) return true
  if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false
  if (Array.isArray(x) !== Array.isArray(y)) return false
  if (Array.isArray(x)) {
    if (x.length !== y.length) return false
    for (let i = 0; i < x.length; i++) if (!sameValue(x[i], y[i])) return false
    return true
  }
  const keys = Object.keys(x)
  if (keys.length !== Object.keys(y).length) return false
  for (const k of keys) if (!sameValue(x[k], y[k])) return false
  return true
}

const isRound = (n) => n.kind === 'circle' || n.kind === 'ball'
const anchor = (n) => (isRound(n) ? [n.cx, n.cy] : n.kind === 'line' || n.kind === 'arrow' ? [n.x1, n.y1] : n.kind === 'path' ? n.points[0] : [n.x, n.y])
const placeOf = (n) => (isRound(n) ? { cx: n.cx, cy: n.cy } : { x: n.x, y: n.y })

export { stepSpring, advanceSpring }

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
  let prevScene = [], lastOut = [], awake = 0, lastLive = 0, lastSteps = 0

  // 멈춘 노드(sleep)는 적분하지 않고 마지막 출력(out)을 다시 쓴다. 목표 값이 바뀌거나 등장, 퇴장, 지연이 생기면 깨운다
  function enter(n, now, wave) {
    const val = {}, vel = {}
    for (const f of PLACE) if (typeof n[f] === 'number') { val[f] = n[f]; vel[f] = 0 }
    for (const f of DEPTH) { val[f] = 0; vel[f] = 0 }
    const pts = Array.isArray(n.points) ? n.points.map((p) => p.slice()) : null
    return { target: n, val, vel, pts, lifts: pts ? pts.map(() => 0) : null, liftsVel: pts ? pts.map(() => 0) : null, opacity: 0, flash: 0, hop: 0, wake: now + wave * 1000, gone: false, pending: null, outKey: null, sleep: false, busy: true, out: null }
  }

  function rouse(it) { it.sleep = false; it.busy = true; it.springing = true; it.out = null }

  /* 높이가 지금 목표에서 LIFT_NUDGE 안이고 높이 속력이 NEAR_REST_SPEED(px/초) 이하인지. 멈춘 노드는 늘 참이다 */
  function nearRest(it) {
    if (it.sleep) return true
    if (it.pending || it.hop > REST) return false
    for (const f of DEPTH) if (Math.abs((it.val[f] || 0) - (it.target[f] || 0)) > LIFT_NUDGE || Math.abs(it.vel[f] || 0) > NEAR_REST_SPEED) return false
    return true
  }

  /* 새 목표를 넣는다. 값이 같은 노드면 깨우지 않는다. 글자가 바뀌면 새 글자로 바로 바꾸고 발광을 켠다(중간 값을 그리지 않는다) */
  function retarget(it, n, now, quiet, reduced) {
    if (it.target === n && !it.gone) return
    if (!it.gone && sameNode(it.target, n)) { it.target = n; return }
    // 거의 멈춘 노드의 높이만 조금(LIFT_NUDGE 이하) 바뀌면 스프링 없이 바로 옮기고 깨우지 않는다(높이 축척이 바뀔 때 모든 칸이 깨지 않게)
    if (!it.gone && !quiet && nearRest(it) && liftNudge(it.target, n)) {
      for (const f of DEPTH) { it.val[f] = n[f] || 0; it.vel[f] = 0 }
      it.target = n
      it.out = null
      return
    }
    const a = it.target.text ?? '', b = n.text ?? ''
    if (a !== b && !quiet) it.flash = reduced ? 0 : 1
    it.target = n
    it.gone = false
    rouse(it)
  }

  /* 필드 하나를 한 하위 단계 움직인다(gfx/springs.js 의 stepSpring 과 같은 식, 객체를 만들지 않는다). 이미 목표에 멈춰 있으면 건너뛴다 */
  function spring(it, f, goal, dt, w, zeta) {
    const x = it.val[f], v = it.vel[f]
    if (v === 0 && x === goal) return false
    const nv = v + (w * w * (goal - x) - 2 * zeta * w * v) * dt
    const nx = x + nv * dt
    if (Math.abs(goal - nx) > REST || Math.abs(nv) > REST * 20) { it.val[f] = nx; it.vel[f] = nv; return true }
    it.val[f] = goal; it.vel[f] = 0
    return false
  }

  /* 목표 노드가 가진 자리 필드(PLACE 중 수인 것). 목표 객체마다 한 번 센다 */
  function fieldsOf(it) {
    if (it.fieldsFor !== it.target) { it.fieldsFor = it.target; it.fields = PLACE.filter((f) => typeof it.target[f] === 'number') }
    return it.fields
  }

  /* 스프링 필드(자리, 높이, 점, 떠오름)를 한 하위 단계 움직인다. 아직 움직이면 true */
  function integrate(it, dt) {
    const t = it.target
    let busy = false
    let vx = 0, vy = 0
    for (const f of fieldsOf(it)) {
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
    // 글자 노드는 떠오르지 않는다. 떠오른 글자는 무대가 화면 글자층으로 옮겨 그려 옮겨 가는 동안 글꼴이 바뀌어 보인다
    const hopGoal = t.kind === 'text' ? 0 : Math.min(HOP_MAX, speed * HOP_GAIN) * (vx + vy >= 0 ? 1 : HOP_BACK)
    it.hop += (hopGoal - it.hop) * Math.min(1, dt * 18)
    if (it.hop > REST) busy = true
    else it.hop = 0
    return busy
  }

  /* 불투명도와 발광을 dt 초 동안 지수로 줄인다(하위 단계 없이 한 번에). 아직 바뀌면 true */
  function decay(it, dt) {
    let busy = false
    const fade = it.gone ? 0 : it.target.opacity ?? 1
    if (Math.abs(fade - it.opacity) > 0.01) { it.opacity = fade + (it.opacity - fade) * Math.exp(-FADE_RATE * dt); busy = true } else it.opacity = fade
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
    it.hop = 0; it.flash = 0; it.wake = 0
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
      // 같은 장면이고 깨어 있는 노드가 없으면 지난 출력을 그대로 돌려준다
      if (started && id === lastId && scene === prevScene && !awake && !reduced) { lastNow = now; moving = false; return lastOut }
      const sameScene = started && id === lastId && scene === prevScene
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
      for (const n of sameScene ? [] : scene) {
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
          it.flash = 0
          retarget(it, n, now, true, reduced)
          continue
        }
        const d = delays.get(n.key)
        if (d > 0) { it.pending = { n, at: now + d * 1000 }; it.gone = false; rouse(it); continue }
        if (it.pending) { it.pending.n = n; continue }
        retarget(it, n, now, false, reduced)
      }
      if (sameScene) for (const [key, it] of items) if (!it.gone) seen.add(key)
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
      for (const [key, it] of items) {
        if (seen.has(key)) continue
        // 안내 글과 빈 틀(flow 'hint')은 흐려지지 않고 바로 사라진다. 들어오는 내용과 겹쳐 보이지 않게 한다
        if ((it.gone && it.opacity <= 0.02) || it.target.flow === 'hint') items.delete(key)
        else if (!it.gone) { it.gone = true; rouse(it) }
      }
      prevScene = scene

      let left = Math.min(0.1, Math.max(0, (now - lastNow) / 1000))
      lastNow = now
      moving = false
      const live = []
      if (reduced) { for (const it of items.values()) { snap(it); it.out = null; it.sleep = true } } else {
        for (const it of items.values()) {
          if (it.sleep) continue
          if (it.pending && now >= it.pending.at) { const n = it.pending.n; it.pending = null; retarget(it, n, now, false, reduced); rouse(it) }
          live.push(it)
        }
        lastLive = live.length; lastSteps = 0
        // 스프링 필드가 움직이는 노드만 하위 단계로 적분하고, 불투명도와 발광은 프레임마다 한 번 줄인다
        const total = left
        const moving2 = live.filter((it) => now >= it.wake && it.springing !== false)
        while (left > 1e-6) {
          const dt = Math.min(STEP, left)
          left -= dt
          lastSteps++
          for (const it of moving2) it.springing = integrate(it, dt)
        }
        for (const it of live) { if (now >= it.wake) it.busy = decay(it, total) || it.springing !== false }
        // 다 다가온 노드는 재운다. 출력은 이번 프레임에 한 번 더 만든다
        for (const it of live) {
          it.out = null
          if (it.pending || now < it.wake || it.busy) { moving = true; continue }
          // 멈출 때 남은 떠오름과 발광을 지워 최종 자리에 붙인다
          it.hop = 0; it.flash = 0
          it.sleep = true
        }
      }
      const out = []
      const emit = (it) => it.out || (it.out = output(it, now))
      for (const n of scene) { const it = items.get(n.key); if (it) out.push(emit(it)) }
      for (const [key, it] of items) if (it.gone && it.opacity > 0.02 && !seen.has(key)) out.push({ ...emit(it), key: it.outKey || `${key}:gone` })
      for (const [key, it] of items) if (it.outKey && it.opacity > 0.02 && seen.has(key)) out.push(emit(it))
      awake = 0
      for (const it of items.values()) if (!it.sleep) awake++
      lastOut = out
      return out
    },
    moving() { return moving },
    /* 확인용: 노드 수, 깨어 있는 노드 수, 그중 스프링 필드가 움직이는 노드 수, 지난 frame 에서 본 깨어 있는 노드 수와 하위 단계 수 */
    stats() {
      let springing = 0
      for (const it of items.values()) if (!it.sleep && it.springing !== false) springing++
      return { items: items.size, awake, springing, live: lastLive, steps: lastSteps }
    },
  }
}
