// 장면 전환. 직전에 그린 장면과 새 장면을 key 로 짝지어 수치 필드를 보간한다.
// 새 키는 서서히 나타나고 사라진 키는 서서히 사라진다. text 가 바뀐 노드에는 flash(1 -> 0)를 붙인다.
// 전환은 head 가 바뀐 시각에 시작한다. 같은 head 에서 장면만 바뀌면(크기 변경 등) 목표만 바꾼다.

export const BASE_MS = 300
export const MIN_INTERVAL_MS = 80
export const MAX_STEP = 2

const NUMERIC = ['x', 'y', 'w', 'h', 'radius', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'size']
// 깊이 필드. 한쪽에만 있으면 없는 쪽을 0 으로 보고 보간한다
const DEPTH = ['lift', 'lift1', 'lift2']

/* 전환 길이(ms). step 은 head 변화량. 0 이면 보간하지 않는다 */
export function durationFor({ playing, speed, step, reduced }) {
  if (reduced || !step || Math.abs(step) > MAX_STEP) return 0
  if (!playing) return BASE_MS
  const interval = 1000 / Math.max(speed || 1, 1e-6)
  if (interval < MIN_INTERVAL_MS) return 0
  return Math.min(BASE_MS, interval * 0.8)
}

/* key 로 짝을 맞춘다. kind 가 다르면 사라진 노드와 새 노드로 본다 */
export function pairScenes(prev, next) {
  const before = new Map(prev.map((n) => [n.key, n]))
  const matched = [], entered = []
  const used = new Set()
  for (const b of next) {
    const a = before.get(b.key)
    if (a && a.kind === b.kind) { matched.push([a, b]); used.add(b.key) } else entered.push(b)
  }
  const left = prev.filter((a) => !used.has(a.key))
  return { matched, entered, left }
}

const lerp = (a, b, t) => a + (b - a) * t
export function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }

function isRamp(c) { return c && typeof c === 'object' && 'ramp' in c }

function between(a, b, t, flashOn) {
  const out = { ...b }
  for (const f of NUMERIC) {
    if (typeof a[f] === 'number' && typeof b[f] === 'number') out[f] = lerp(a[f], b[f], t)
  }
  for (const f of DEPTH) {
    if (typeof a[f] === 'number' || typeof b[f] === 'number') out[f] = lerp(a[f] || 0, b[f] || 0, t)
  }
  if (Array.isArray(a.points) && Array.isArray(b.points) && a.points.length === b.points.length) {
    out.points = b.points.map((p, i) => [lerp(a.points[i][0], p[0], t), lerp(a.points[i][1], p[1], t)])
    if (Array.isArray(a.lifts) || Array.isArray(b.lifts)) out.lifts = b.points.map((_, i) => lerp((a.lifts && a.lifts[i]) || 0, (b.lifts && b.lifts[i]) || 0, t))
  }
  if (isRamp(a.fill) && isRamp(b.fill)) out.fill = { ramp: lerp(a.fill.ramp, b.fill.ramp, t) }
  out.opacity = lerp(a.opacity ?? 1, b.opacity ?? 1, t)
  out.flash = flashOn && (a.text ?? '') !== (b.text ?? '') ? 1 - t : 0
  return out
}

/* key '<줄>:<역할>:<색인>' 의 앞 두 토막(묶음)과 색인 */
function groupOf(key) {
  const i = typeof key === 'string' ? key.lastIndexOf(':') : -1
  return i < 0 ? null : { group: key.slice(0, i), idx: key.slice(i + 1) }
}

/*
 * 값이 자리를 옮긴 칸 찾기. 반환 { from: Map<새 노드 key, 직전 노드>, gone: 직전 노드 배열, moved: 직전 key 집합 }.
 * from 의 노드는 직전 노드의 자리에서 제자리로 움직여 그린다. gone 은 제자리에서 사라지고, moved 의 직전 노드는 따로 그리지 않는다.
 * 맞바꿈: 같은 묶음의 rect 두 칸만 글자가 바뀌었고 서로의 글자를 가졌을 때.
 * 한 칸 밀림: flow 가 'shift' 인 묶음(큐)에서 새 글자열이 직전 글자열의 1번부터와 같을 때(맨 앞이 빠짐).
 */
export function findMoves(prev, next) {
  const from = new Map(), gone = [], moved = new Set()
  const before = new Map(prev.map((n) => [n.key, n]))
  const groups = new Map()
  for (const b of next) {
    if (b.kind !== 'rect' && b.kind !== 'circle') continue
    const g = groupOf(b.key)
    if (!g) continue
    if (!groups.has(g.group)) groups.set(g.group, [])
    groups.get(g.group).push(b)
  }
  for (const [group, cells] of groups) {
    if (cells.some((b) => b.flow === 'shift')) {
      const old = prev.filter((a) => a.kind === 'rect' && a.flow === 'shift' && groupOf(a.key)?.group === group)
      const byIdx = (n) => Number(groupOf(n.key).idx)
      const A = old.slice().sort((x, y) => byIdx(x) - byIdx(y)), B = cells.slice().sort((x, y) => byIdx(x) - byIdx(y))
      const same = A.length === B.length && A.every((a, i) => (a.text ?? '') === (B[i].text ?? ''))
      const shifted = A.length >= 2 && B.length >= A.length - 1 && A.slice(1).every((a, i) => (a.text ?? '') === (B[i].text ?? ''))
      if (!same && shifted) {
        for (let i = 0; i < A.length - 1; i++) from.set(B[i].key, A[i + 1])
        gone.push(A[0])
        for (const a of A) moved.add(a.key)
      }
      continue
    }
    const changed = cells.filter((b) => { const a = before.get(b.key); return a && a.kind === b.kind && (a.text ?? '') !== (b.text ?? '') })
    if (changed.length !== 2) continue
    const [b1, b2] = changed
    const a1 = before.get(b1.key), a2 = before.get(b2.key)
    if ((a1.text ?? '') === (b2.text ?? '') && (a2.text ?? '') === (b1.text ?? '')) { from.set(b1.key, a2); from.set(b2.key, a1) }
  }
  return { from, gone, moved }
}

/* 노드가 놓인 자리의 필드(rect 는 x, y. circle 은 cx, cy) */
function placeOf(n) { return n.kind === 'circle' ? { cx: n.cx, cy: n.cy } : { x: n.x, y: n.y } }

/* p(0..1, 이미 감속 곡선을 적용한 값) 시점의 장면 */
export function blendScenes(prev, next, p, flashOn = true) {
  const { matched, entered, left } = pairScenes(prev, next)
  const { from, gone, moved } = findMoves(prev, next)
  const mid = new Map(matched.map(([a, b]) => {
    const src = from.get(b.key)
    // 자리를 옮긴 값: 직전 노드의 자리에서 출발하고, 글자가 같으므로 flash 는 붙지 않는다. 움직이는 동안 다른 칸 위에 그린다
    if (src) return [b.key, { ...between({ ...a, ...placeOf(src), text: b.text }, b, p, flashOn), z: (b.z || 0) + 1 }]
    return [b.key, between(a, b, p, flashOn)]
  }))
  const fresh = new Set(entered)
  const out = []
  for (const b of next) {
    if (mid.has(b.key)) out.push(mid.get(b.key))
    else if (fresh.has(b)) {
      const src = from.get(b.key)
      out.push(src ? { ...between({ ...b, ...placeOf(src) }, b, p, false), z: (b.z || 0) + 1 } : { ...b, opacity: (b.opacity ?? 1) * p, flash: 0 })
    }
  }
  const fade = (a, key) => {
    const o = (a.opacity ?? 1) * (1 - p)
    if (o > 0) out.push({ ...a, key, opacity: o, flash: 0 })
  }
  // 안내 글과 빈 틀(flow 'hint')은 흐려지는 동안 그리지 않는다
  for (const a of left) if (!moved.has(a.key) && a.flow !== 'hint') fade(a, a.key)
  for (const a of gone) fade(a, `${a.key}:gone`)
  return out
}

/*
 * 렌더러가 매 그리기마다 부르는 전환 상태.
 * frame({ id, head, scene, now, playing, speed, reduced }) 은 그릴 노드 배열을 돌려준다.
 * id 는 기록의 동일성(frames 배열 등)이고 바뀌면 보간 없이 처음부터 시작한다.
 */
export function createTransition() {
  let from = [], to = [], start = 0, dur = 0, lastHead = null, lastId
  let started = false

  function current(now) {
    if (dur <= 0 || now - start >= dur) return to
    return blendScenes(from, to, ease(Math.max(0, (now - start) / dur)))
  }

  return {
    frame({ id, head, scene, now, playing = false, speed = 1, reduced = false }) {
      if (!started || id !== lastId) {
        started = true; lastId = id; lastHead = head
        from = []; to = scene; dur = 0
        return to
      }
      if (head !== lastHead) {
        const shown = current(now)
        dur = durationFor({ playing, speed, step: head - lastHead, reduced })
        from = shown; to = scene; start = now; lastHead = head
      } else {
        to = scene
      }
      return current(now)
    },
    /* 진행 중인 전환이 있는지 */
    active(now) { return dur > 0 && now - start < dur },
  }
}
