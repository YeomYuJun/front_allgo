// 감쇠 스프링: 수 하나(또는 수 묶음)를 목표값으로 끌어당긴다. 장면 노드와 three 에 기대지 않는다.
// 식: v += (w^2 (goal - x) - 2 zeta w v) dt, x += v dt. w 는 고유 각진동수(1/초), zeta 는 감쇠비(1 이면 넘치지 않는다).

// 하위 단계(초). 큰 dt 도 이 간격으로 나눠 적분한다
export const SPRING_STEP = 1 / 240

/* 감쇠 스프링 한 단계. s: { x, v } 를 그 자리에서 바꾼다 */
export function stepSpring(s, goal, dt, w, zeta) {
  s.v += (w * w * (goal - s.x) - 2 * zeta * w * s.v) * dt
  s.x += s.v * dt
}

/* s 를 goal 로 dt 초 동안 움직인다(SPRING_STEP 하위 단계). 목표와 rest 안으로 다가와 멈췄으면 목표에 붙이고 false, 아직 움직이면 true */
export function advanceSpring(s, goal, dt, w, zeta, rest = 1e-3) {
  let left = Math.max(0, dt)
  while (left > 1e-6) { const h = Math.min(SPRING_STEP, left); left -= h; stepSpring(s, goal, h, w, zeta) }
  if (Math.abs(goal - s.x) > rest || Math.abs(s.v) > rest * 10) return true
  s.x = goal; s.v = 0
  return false
}

/*
 * 수 묶음 스프링. 반환 { value, set(goal), snap(goal), step(dt) -> 아직 움직이면 true }.
 * value 는 지금 값 배열이다. opts: { w, zeta, rest }
 */
export function createVectorSpring(initial, { w = 13, zeta = 1, rest = 1e-3 } = {}) {
  const state = initial.map((x) => ({ x, v: 0 }))
  let goal = initial.slice()
  const out = {
    value: initial.slice(),
    set(g) { goal = g.slice() },
    snap(g) { goal = g.slice(); state.forEach((s, i) => { s.x = goal[i]; s.v = 0 }); out.value = goal.slice() },
    step(dt) {
      let moving = false
      state.forEach((s, i) => { if (advanceSpring(s, goal[i], dt, w, zeta, rest)) moving = true })
      out.value = state.map((s) => s.x)
      return moving
    },
  }
  return out
}
