// 장면 전환. 직전에 그린 장면과 새 장면을 key 로 짝지어 수치 필드를 보간한다.
// 새 키는 서서히 나타나고 사라진 키는 서서히 사라진다. text 가 바뀐 노드에는 flash(1 -> 0)를 붙인다.
// 전환은 head 가 바뀐 시각에 시작한다. 같은 head 에서 장면만 바뀌면(크기 변경 등) 목표만 바꾼다.

export const BASE_MS = 300
export const MIN_INTERVAL_MS = 80
export const MAX_STEP = 2

const NUMERIC = ['x', 'y', 'w', 'h', 'radius', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'size']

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
  if (Array.isArray(a.points) && Array.isArray(b.points) && a.points.length === b.points.length) {
    out.points = b.points.map((p, i) => [lerp(a.points[i][0], p[0], t), lerp(a.points[i][1], p[1], t)])
  }
  if (isRamp(a.fill) && isRamp(b.fill)) out.fill = { ramp: lerp(a.fill.ramp, b.fill.ramp, t) }
  out.opacity = lerp(a.opacity ?? 1, b.opacity ?? 1, t)
  out.flash = flashOn && (a.text ?? '') !== (b.text ?? '') ? 1 - t : 0
  return out
}

/* p(0..1, 이미 감속 곡선을 적용한 값) 시점의 장면 */
export function blendScenes(prev, next, p, flashOn = true) {
  const { matched, entered, left } = pairScenes(prev, next)
  const mid = new Map(matched.map(([a, b]) => [b.key, between(a, b, p, flashOn)]))
  const fresh = new Set(entered)
  const out = []
  for (const b of next) {
    if (mid.has(b.key)) out.push(mid.get(b.key))
    else if (fresh.has(b)) out.push({ ...b, opacity: (b.opacity ?? 1) * p, flash: 0 })
  }
  for (const a of left) {
    const o = (a.opacity ?? 1) * (1 - p)
    if (o > 0) out.push({ ...a, opacity: o, flash: 0 })
  }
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
