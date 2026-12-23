// Octree Nearest Neighbor 의 재생 상태와, 응답(상자 배열, 탐색 단계)을 그림이 쓰는 값으로 바꾸는 순수 함수.
// 트리와 탐색은 백엔드가 계산한다. 그리기는 stage/plots/octree.js.

const clamp01 = (v) => Math.max(0, Math.min(1, v))

/* 상자마다 { min, size, depth }. 뿌리는 0~1 이고 자식은 부모의 절반 크기에 octant 의 비트만큼 옮긴 자리다. 부모의 번호는 늘 자식보다 작다 */
export function boxesOf(nodes, dims) {
  const out = []
  nodes.parent.forEach((p, i) => {
    if (p < 0) { out.push({ min: new Array(dims).fill(0), size: 1, depth: 0 }); return }
    const up = out[p], size = up.size / 2, o = nodes.octant[i]
    out.push({ min: up.min.map((v, a) => v + (o >> a & 1) * size), size, depth: up.depth + 1 })
  })
  return out
}

/* i 번 상자가 점 k 개를 넣은 때에 쪼개져 있는가 */
export const splitAt = (nodes, i, k) => nodes.firstChild[i] >= 0 && nodes.born[nodes.firstChild[i]] <= k

/* 점 k 개를 넣은 때에 있는 상자의 번호들과 그중 잎 */
export function aliveAt(nodes, k) {
  const boxes = [], leaves = []
  nodes.born.forEach((b, i) => {
    if (b > k) return
    boxes.push(i)
    if (!splitAt(nodes, i, k)) leaves.push(i)
  })
  return { boxes, leaves }
}

/* k 번째 점을 넣다가 쪼개져 생긴 상자들 */
export function bornAt(nodes, k) {
  const out = []
  if (k > 0) nodes.born.forEach((b, i) => { if (b === k) out.push(i) })
  return out
}

/* 탐색의 앞 n 단계를 적용한 상태. now 는 마지막에 적용한 단계 */
export function searchState(steps, n) {
  const st = { now: null, scanned: [], pruned: [], best: -1, radius: -1, distanceCount: 0, opened: 0 }
  for (let i = 0; i < n && i < steps.length; i++) {
    const s = steps[i]
    if (s.type === 'prune') st.pruned.push(...s.nodes)
    else st.opened++
    if (s.type === 'scan') { st.distanceCount += s.points.length; st.scanned.push(s.node) }
    st.best = s.best
    st.radius = s.radius
    st.now = s
  }
  return st
}

const EDGES2 = [[0, 1], [1, 3], [3, 2], [2, 0]]
const EDGES3 = [...EDGES2, [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]

/* 상자의 모서리 선분들(평면 4개, 입체 12개). 선분은 [한 끝, 다른 끝] */
export function boxEdges(box, dims) {
  const corner = (k) => box.min.map((v, a) => v + (k >> a & 1) * box.size)
  return (dims === 2 ? EDGES2 : EDGES3).map(([a, b]) => [corner(a), corner(b)])
}

/* 상자를 자식으로 가르는 선분들(평면 2개, 입체 15개). 상자의 모서리와 겹치지 않는다 */
export function splitEdges(box, dims) {
  const lo = box.min, hi = lo.map((v) => v + box.size), mid = lo.map((v) => v + box.size / 2)
  if (dims === 2) return [[[mid[0], lo[1]], [mid[0], hi[1]]], [[lo[0], mid[1]], [hi[0], mid[1]]]]
  const out = []
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, d = (a + 2) % 3
    const at = (va, vb, vd) => { const p = []; p[a] = va; p[b] = vb; p[d] = vd; return p }
    const ring = [at(mid[a], lo[b], lo[d]), at(mid[a], hi[b], lo[d]), at(mid[a], hi[b], hi[d]), at(mid[a], lo[b], hi[d])]
    ring.forEach((p, i) => out.push([p, ring[(i + 1) % 4]]))
    out.push([at(lo[a], mid[b], mid[d]), at(hi[a], mid[b], mid[d])])
  }
  return out
}

/* q 를 중심으로 한 반지름 r 의 원들의 꼭짓점. 평면은 원 1개, 입체는 q 를 지나는 세 평면의 원 3개 */
export function ringsOf(q, r, dims, parts = 64) {
  const planes = dims === 2 ? [[0, 1]] : [[0, 1], [0, 2], [1, 2]]
  return planes.map(([a, b]) => Array.from({ length: parts + 1 }, (_, i) => {
    const t = i / parts * Math.PI * 2, p = q.slice(0, dims)
    p[a] += r * Math.cos(t)
    p[b] += r * Math.sin(t)
    return p
  }))
}

/* 상자마다 선분 per 개를 그릴 때, 얕은 깊이부터 더해 limit 을 넘지 않는 가장 큰 깊이. 깊이 0 도 넘으면 -1 */
export function faintDepth(boxes, limit, per = 1) {
  const count = []
  for (const b of boxes) count[b.depth] = (count[b.depth] || 0) + per
  let deep = -1, total = 0
  for (let d = 0; d < count.length; d++) {
    total += count[d] || 0
    if (total > limit) break
    deep = d
  }
  return deep
}

/* 평면에서 화면의 (x, y)를 자료 좌표로. p00, p11 은 자료 (0, 0) 과 (1, 1) 의 화면 자리다. 0~1 로 자르고 소수 셋째 자리로 맞춘다 */
export function planePick(p00, p11, x, y) {
  const at = (v, a, b) => Math.round(clamp01((v - a) / (b - a)) * 1000) / 1000
  return [at(x, p00[0], p11[0]), at(y, p00[1], p11[1])]
}

/*
 * 재생 상태. 구간은 둘이다: build(한 단계가 점 하나)와 find(한 단계가 응답의 steps 하나).
 * view 는 { phase, built, step }. phase 는 idle(자료 없음), build, find, done.
 */
export function createOctreeLab({ onStat } = {}) {
  let nodes = null, count = 0, depth = 0, search = null
  let phase = 'idle', built = 0, step = 0, playing = false, speed = 8, version = 0

  const steps = () => search?.steps || []
  function emit() {
    const k = Math.floor(built), st = searchState(steps(), phase === 'find' || phase === 'done' ? Math.floor(step) : 0)
    onStat?.({
      phase, playing, built: k, count, depth,
      boxes: nodes && phase === 'build' ? nodes.born.filter((b) => b <= k).length : nodes ? nodes.born.length : 0,
      now: phase === 'find' ? st.now : null, radius: st.radius, measured: st.distanceCount, opened: st.opened,
      distance: search ? search.distance : -1, distanceCount: search ? search.distanceCount : 0, truncated: !!search?.truncated,
    })
  }
  function finish() { built = count; step = steps().length; phase = 'done'; playing = false }
  function toFind() { built = count; step = 0; phase = 'find' }
  function advance(dt, one) {
    if (phase === 'build') {
      // 점이 많아도 4초 안에 끝나게 한다
      built = one ? Math.floor(built) + 1 : built + dt * Math.max(speed * 8, count / 4)
      if (built >= count) toFind()
      return
    }
    step = one ? Math.floor(step) + 1 : step + dt * speed
    if (step >= steps().length) finish()
  }

  emit()
  return {
    get version() { return version },
    get view() { return { phase, built, step } },
    get nodes() { return nodes },
    get steps() { return steps() },

    /* build 응답. 탐색 응답(setSearch)이 이어서 와야 재생할 수 있다 */
    setBuild(result) {
      nodes = result.nodes
      count = result.points.length
      depth = result.depth
      search = null
      playing = false
      phase = 'idle'
      built = count
      step = 0
      version++
      emit()
    },

    // preserve 는 같은 트리에서 찾을 위치만 바뀐 경우다. 끝난 상태였으면 새 결과를 바로 보이고,
    // 재생 중이거나 멈춘 상태였으면 처음 단계로 돌아가 재생 상태를 잇는다. 만드는 중이면 그대로 둔다
    setSearch(result, preserve = false) {
      search = result
      version++
      if (!preserve || phase === 'done' || phase === 'idle') finish()
      else if (phase === 'find') step = 0
      emit()
    },

    tick(dt, calm) {
      if (!playing || !search) return
      if (calm) finish()
      else advance(dt, false)
      emit()
    },

    isPlaying: () => playing,
    /* 찾기를 처음부터 재생한다 */
    run() { if (!search) return; toFind(); playing = true; emit() },
    /* 만들기를 처음부터 재생하고 끝나면 찾기로 이어진다 */
    showBuild() { if (!search) return; phase = 'build'; built = 0; step = 0; playing = true; emit() },
    play() { if (!search) return; if (phase === 'done') toFind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!search) return
      if (phase === 'done') toFind()
      advance(0, true)
      emit()
    },
    reset() { playing = false; if (search) toFind(); emit() },
    setSpeed(v) { speed = v },
  }
}
