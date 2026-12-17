// w x h 들판. h 를 주지 않으면 정사각형이다
export function spawn(w, h = w) {
  return [Math.random() * w, Math.random() * h]
}

export function outOfBounds(x, y, w, h = w) {
  return x < 0 || x > w || y < 0 || y > h
}

const CROWD = 1.5 // 입자 수가 평균의 이 배를 넘는 구역에서 옮긴다
const TRIES = 8 // 새 자리를 고를 때 견주는 후보의 수

/*
 * 들판을 벗어난 입자와, 몰려 있는 입자 가운데 share 만큼을 빈 자리로 옮긴다.
 * 옮긴 뒤의 입자와 옮긴 입자의 번호(fresh)를 돌려준다
 */
export function refill(particles, w, h, share) {
  const n = particles.length, rows = Math.max(2, Math.round(Math.sqrt(n / 4 * h / w))), cols = Math.max(2, Math.round(rows * w / h))
  const zone = ([x, y]) => Math.min(rows - 1, Math.max(0, Math.floor(y / h * rows))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(x / w * cols)))
  const held = new Array(rows * cols).fill(0), out = (p) => outOfBounds(p[0], p[1], w, h), next = particles.slice(), fresh = []
  for (const p of particles) if (!out(p)) held[zone(p)]++

  function place(i) {
    let best = spawn(w, h)
    for (let k = 1; k < TRIES; k++) { const p = spawn(w, h); if (held[zone(p)] < held[zone(best)]) best = p }
    held[zone(best)]++
    next[i] = best
    fresh.push(i)
  }
  particles.forEach((p, i) => { if (out(p)) place(i) })
  const first = Math.floor(Math.random() * n)
  for (let k = 0, left = Math.round(n * share); k < n && left > 0; k++) {
    const i = (first + k) % n, z = zone(particles[i])
    if (out(particles[i]) || held[z] <= CROWD * n / held.length) continue
    held[z]--
    place(i)
    left--
  }
  return { particles: next, fresh }
}
