// 스프링 움직임. 장면 노드의 수치 필드를 목표값으로 끌어당기는 감쇠 스프링으로 움직인다.
// 자리는 넘침 없이 붙고 높이(lift)는 조금 넘쳤다 가라앉는다. 판 위에서 빠르게 옮겨 가는 노드는 속력에 비례해 떠오른다.
// DOM 과 three 에 기대지 않는다.

const PLACE = ['x', 'y', 'w', 'h', 'radius', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'size']
const DEPTH = ['lift', 'lift1', 'lift2']
// 스프링 상수(강성, 감쇠). 자리는 임계 감쇠에 가깝고 높이는 덜 감쇠한다
export const PLACE_K = 190, PLACE_C = 26
export const LIFT_K = 150, LIFT_C = 13
export const FADE_RATE = 9
// 옮겨 가는 노드가 떠오르는 높이: 속력(px/초)에 곱하는 값과 상한(px)
export const HOP_GAIN = 0.07, HOP_MAX = 46
// 처음 나타날 때 자리에 따라 늦추는 시간의 상한(초)
export const WAVE_SPAN = 0.55
const REST = 0.05
const STEP = 1 / 120

const anchor = (n) => (n.kind === 'circle' ? [n.cx, n.cy] : n.kind === 'line' || n.kind === 'arrow' ? [n.x1, n.y1] : n.kind === 'path' ? n.points[0] : [n.x, n.y])

/*
 * 스프링 상태. frame({ id, scene, now, reduced }) 은 지금 그릴 노드 배열을 돌려준다.
 * id 가 바뀌면(다른 기록) 모든 노드가 높이 0 에서 자리 순서대로 늦춰져 올라온다.
 * moving() 은 아직 움직이는 노드가 있는지다.
 */
export function createSprings() {
  const items = new Map()
  let lastId, lastNow = 0, moving = false, started = false

  function enter(n, now, wave) {
    const val = {}, vel = {}
    for (const f of PLACE) if (typeof n[f] === 'number') { val[f] = n[f]; vel[f] = 0 }
    for (const f of DEPTH) { val[f] = 0; vel[f] = 0 }
    const pts = Array.isArray(n.points) ? n.points.map((p) => p.slice()) : null
    return { target: n, val, vel, pts, lifts: pts ? pts.map(() => 0) : null, liftsVel: pts ? pts.map(() => 0) : null, opacity: 0, flash: 0, hop: 0, wake: now + wave * 1000, gone: false }
  }

  function integrate(it, dt) {
    const t = it.target
    let busy = false
    let speed2 = 0
    for (const f of PLACE) {
      if (typeof t[f] !== 'number') continue
      if (typeof it.val[f] !== 'number') { it.val[f] = t[f]; it.vel[f] = 0 }
      const a = PLACE_K * (t[f] - it.val[f]) - PLACE_C * it.vel[f]
      it.vel[f] += a * dt
      it.val[f] += it.vel[f] * dt
      if (Math.abs(t[f] - it.val[f]) > REST || Math.abs(it.vel[f]) > REST * 20) busy = true
      else { it.val[f] = t[f]; it.vel[f] = 0 }
      if (f === 'x' || f === 'y' || f === 'cx' || f === 'cy') speed2 += it.vel[f] * it.vel[f]
    }
    for (const f of DEPTH) {
      const goal = t[f] || 0
      const a = LIFT_K * (goal - it.val[f]) - LIFT_C * it.vel[f]
      it.vel[f] += a * dt
      it.val[f] += it.vel[f] * dt
      if (Math.abs(goal - it.val[f]) > REST || Math.abs(it.vel[f]) > REST * 20) busy = true
      else { it.val[f] = goal; it.vel[f] = 0 }
    }
    if (it.pts && Array.isArray(t.points) && t.points.length === it.pts.length) {
      for (let i = 0; i < it.pts.length; i++) {
        for (let k = 0; k < 2; k++) {
          const d = t.points[i][k] - it.pts[i][k]
          if (Math.abs(d) > REST) { it.pts[i][k] += d * Math.min(1, dt * 14); busy = true } else it.pts[i][k] = t.points[i][k]
        }
        const goal = (t.lifts && t.lifts[i]) || 0
        const a = LIFT_K * (goal - it.lifts[i]) - LIFT_C * it.liftsVel[i]
        it.liftsVel[i] += a * dt
        it.lifts[i] += it.liftsVel[i] * dt
        if (Math.abs(goal - it.lifts[i]) > REST || Math.abs(it.liftsVel[i]) > REST * 20) busy = true
      }
    } else if (Array.isArray(t.points)) {
      it.pts = t.points.map((p) => p.slice())
      it.lifts = t.points.map((_, i) => (t.lifts && t.lifts[i]) || 0)
      it.liftsVel = t.points.map(() => 0)
    }
    // 판 위에서 옮겨 가는 속력만큼 떠오른다
    const hopGoal = Math.min(HOP_MAX, Math.sqrt(speed2) * HOP_GAIN)
    it.hop += (hopGoal - it.hop) * Math.min(1, dt * 18)
    if (it.hop > REST) busy = true
    const fade = it.gone ? 0 : t.opacity ?? 1
    if (Math.abs(fade - it.opacity) > 0.01) { it.opacity += (fade - it.opacity) * Math.min(1, dt * FADE_RATE); busy = true } else it.opacity = fade
    if (it.flash > 0.01) { it.flash *= Math.exp(-dt * 3.2); busy = true } else it.flash = 0
    return busy
  }

  function snap(it) {
    const t = it.target
    for (const f of PLACE) if (typeof t[f] === 'number') { it.val[f] = t[f]; it.vel[f] = 0 }
    for (const f of DEPTH) { it.val[f] = t[f] || 0; it.vel[f] = 0 }
    if (Array.isArray(t.points)) { it.pts = t.points.map((p) => p.slice()); it.lifts = t.points.map((_, i) => (t.lifts && t.lifts[i]) || 0); it.liftsVel = t.points.map(() => 0) }
    it.opacity = it.gone ? 0 : t.opacity ?? 1
    it.hop = 0; it.flash = 0
  }

  function output(it) {
    const t = it.target
    const n = { ...t, ...it.val, opacity: Math.max(0, Math.min(1, it.opacity)) }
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

  return {
    frame({ id, scene, now, reduced = false }) {
      const fresh = !started || id !== lastId
      if (fresh) { items.clear(); started = true; lastId = id; lastNow = now }
      // 자리 순서로 늦추는 기준: 장면의 왼쪽 위에서 오른쪽 아래로
      let span = 1, minS = 0
      if (fresh && scene.length) {
        const sums = scene.map((n) => { const [x, y] = anchor(n); return x + y })
        minS = Math.min(...sums); span = Math.max(1, Math.max(...sums) - minS)
      }
      const seen = new Set()
      for (const n of scene) {
        seen.add(n.key)
        let it = items.get(n.key)
        if (!it || it.target.kind !== n.kind) {
          const [x, y] = anchor(n)
          it = enter(n, now, fresh && !reduced ? ((x + y - minS) / span) * WAVE_SPAN : 0)
          items.set(n.key, it)
        } else {
          if ((it.target.text ?? '') !== (n.text ?? '')) it.flash = 1
          it.target = n
          it.gone = false
        }
      }
      for (const [key, it] of items) if (!seen.has(key)) { if (it.gone && it.opacity <= 0.02) items.delete(key); else it.gone = true }

      let left = Math.min(0.1, Math.max(0, (now - lastNow) / 1000))
      lastNow = now
      moving = false
      if (reduced) { for (const it of items.values()) snap(it) } else {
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
      for (const n of scene) { const it = items.get(n.key); if (it) out.push(output(it)) }
      for (const [key, it] of items) if (it.gone && it.opacity > 0.02) out.push({ ...output(it), key: `${key}:gone` })
      return out
    },
    moving() { return moving },
  }
}
