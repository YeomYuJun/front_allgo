// Cryptography 의 재생 상태와, 응답(타원곡선, RSA, SHA-256)을 좌표평면 위 점의 경로로 바꾸는 순수 함수.
// 계산은 백엔드가 한다. 그리기는 stage/flat/crypto.js.
//
// 경로(track)는 세 탭이 같은 모양이다: { legs, start, home, end, min, pace, views }.
//   legs[i] 는 한 단계. path 는 그 단계에서 점이 지나는 자리들, frame 은 시점이 담아야 하는 자리들이다.
//   start 는 처음 자리, home 은 전체를 담는 범위, end 는 끝난 뒤의 범위, min 은 시점이 담는 가장 좁은 폭,
//   pace 는 속도 1 에서 초당 단계 수에 곱하는 값이다.
//   views 는 재생 중에 시점이 서 있을 구간들(planViews). 비어 있으면 재생 내내 home 을 담는다.

export const CURVE_PRIMES = [11, 17, 23, 31, 43, 61, 97]
export const RSA_PRIMES = [5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67]
const EXPONENTS = [3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43]

const gcd = (a, b) => (b ? gcd(b, a % b) : a)
const smooth = (t) => t * t * (3 - 2 * t)

/* y² = x³ + ax + b 의 오른쪽 */
export const curveValue = (a, b, x) => x * x * x + a * x + b

/* 4a³ + 27b² 이 0(유한체에서는 p 의 배수)이면 덧셈을 정의할 수 없다 */
export function singular(a, b, p = 0) {
  const d = 4 * a * a * a + 27 * b * b
  return p ? ((d % p) + p) % p === 0 : d === 0
}

/* 곡선에 점이 있는 x 중 주어진 x 에 가장 가까운 값. 0.01 간격으로 ±12 까지 본다 */
export function nearestOnCurve(a, b, x) {
  for (let i = 0; i <= 1200; i++) {
    for (const s of [1, -1]) {
      const v = Math.round((x + s * i * 0.01) * 100) / 100
      if (curveValue(a, b, v) >= 0) return v
    }
  }
  return x
}

/* RSA 의 공개 지수로 쓸 수 있는 값들: (p−1)(q−1) 과 서로소 */
export function exponentsFor(p, q) {
  const phi = (p - 1) * (q - 1)
  return EXPONENTS.filter((e) => e < phi && gcd(e, phi) === 1)
}

/* UTF-8 로 max 바이트를 넘지 않게 뒤 글자를 자른다 */
export function clipBytes(text, max = 55) {
  const enc = new TextEncoder()
  let out = ''
  for (const ch of text) {
    if (enc.encode(out + ch).length > max) break
    out += ch
  }
  return out
}

/* 글자 하나를 다음 글자로 바꾼 문자열. 비어 있으면 'a' */
export function nudgeText(text) {
  const list = [...text]
  if (!list.length) return 'a'
  const last = list[list.length - 1], code = last.codePointAt(0)
  // 글자 수와 바이트 수가 바뀌지 않게 같은 범위 안에서 옮긴다
  const next = last === 'z' ? 'a' : last === 'Z' ? 'A' : last === '9' ? '0' : last === '힣' ? '가' : String.fromCodePoint(code + 1)
  return list.slice(0, -1).join('') + next
}

/* 점들을 담는 범위 { x, y, w, h }. x, y 는 가운데이고 w, h 는 min 보다 좁아지지 않는다 */
export function frameOf(points, min = 0) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const p of points) {
    if (!p) continue
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0])
    y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1])
  }
  if (x0 > x1) return { x: 0, y: 0, w: Math.max(min, 1), h: Math.max(min, 1) }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: Math.max(x1 - x0, min), h: Math.max(y1 - y0, min) }
}

/* 무대 w x h 에서 글자의 여백(room: 위, 아래, 옆)을 뺀 자리의 가운데 */
const middle = (w, h, room) => [w / 2, room[0] + (h - room[0] - room[1]) / 2]

/* 범위가 여백을 뺀 자리에 pad 배의 여유를 두고 들어가는 시점 { x, y, k }. k 는 자료 1 의 화면 px */
export function camOf(frame, w, h, room, pad = 1.4) {
  const k = Math.min((w - room[2] * 2) / (frame.w * pad), (h - room[0] - room[1]) / (frame.h * pad))
  return { x: frame.x, y: frame.y, k: Math.max(1e-9, k) }
}

/* 시점 cam 에서 to 쪽으로 f(0~1)만큼. 배율은 비율로 옮겨 넓히는 속도와 좁히는 속도가 같다 */
export function easeCam(cam, to, f) {
  return { x: cam.x + (to.x - cam.x) * f, y: cam.y + (to.y - cam.y) * f, k: cam.k * (to.k / cam.k) ** f }
}

/* 점들이 범위 frame 을 가로세로 slack 배로 넓힌 자리 안에 모두 있는가 */
export function holds(frame, points, slack = 1) {
  const hw = frame.w * slack / 2 + 1e-9, hh = frame.h * slack / 2 + 1e-9
  return points.every((p) => !p || (Math.abs(p[0] - frame.x) <= hw && Math.abs(p[1] - frame.y) <= hh))
}

/* 범위 a 가 범위 b 보다 가로나 세로로 몇 배 큰가(둘 중 큰 쪽) */
const times = (a, b) => Math.max(a.w / b.w, a.h / b.h)

/*
 * 재생 중에 시점이 서 있을 구간들 [{ from, to, frame }]. 단계 from 부터 to 까지는 frame 하나를 담는다.
 * frame 은 첫 단계에서 시작해 뒤로 ahead 단계까지의 자리를 합친 범위다. 그 뒤 단계들도 자리가 frame 을
 * slack 배로 넓힌 안에 있는 동안은 같은 구간에 넣고, 벗어나는 단계에서 다음 구간을 시작한다.
 * grow 는 한 구간 안에서 허용하는 크기 차이다. 합친 범위가 첫 단계의 grow 배를 넘거나, 어느 단계가
 * 범위의 1/grow 보다 작게 보이게 되면 거기서 구간을 끊는다. 범위가 단계마다 수백 배 달라지는 경로(실수 위의 곡선)에서
 * 좁은 단계가 넓은 범위 안에서 점처럼 작아지는 것을 막는다.
 */
export function planViews(legs, min, ahead, grow = Infinity, slack = 1.15) {
  const views = [], last = legs.length - 1, own = (i) => frameOf(legs[i].frame, min)
  const span = (a, b) => frameOf(legs.slice(a, b + 1).flatMap((l) => l.frame), min)
  for (let from = 0; from <= last;) {
    const base = own(from)
    let to = from, frame = base
    while (to < last) {
      const near = to - from < ahead, wide = near ? span(from, to + 1) : frame
      if (near ? times(wide, base) > grow : !holds(frame, legs[to + 1].frame, slack)) break
      if (times(wide, own(to + 1)) > grow) break
      to++
      frame = wide
    }
    // 한 단계만 남으면 그 단계 하나 때문에 시점을 옮기지 않도록 이 구간에 넣어 범위를 넓힌다
    if (last - to === 1) {
      const wide = span(from, last)
      if (times(wide, base) <= grow && times(wide, own(last)) <= grow) { to = last; frame = wide }
    }
    views.push({ from, to, frame })
    from = to + 1
  }
  return views
}

/* 시점 cam 에서 점들이 모두 무대의 글자 여백 안쪽에 보이는가 */
export function sees(cam, w, h, room, points) {
  return points.every((p) => {
    if (!p) return true
    const [x, y] = toScreen(cam, w, h, room, p)
    return x >= room[2] && x <= w - room[2] && y >= room[0] && y <= h - room[1]
  })
}

/*
 * 시점 cam 을 목표 to 쪽으로 dt 초만큼 옮긴다. size 는 무대의 짧은 변(px).
 * 차이를 1초에 e^-rate 로 줄이되, 배율은 1초에 zoom 배까지, 가운데는 1초에 화면의 size × pan px 까지만 움직인다.
 * 가운데가 떨어져 있는 동안은 지금 가운데에서 목표 범위가 다 보이는 배율까지만 좁힌다. 그래서 먼 곳으로 옮길 때는
 * 먼저 넓어지고, 가운데가 가까워지면서 좁아진다.
 */
export const CAM_MOVE = { rate: 3.2, zoom: 5, pan: 0.6 }
export function stepCam(cam, to, dt, size, move = CAM_MOVE) {
  const f = 1 - Math.exp(-dt * move.rate), far = Math.hypot(to.x - cam.x, to.y - cam.y)
  const wide = size / (size / to.k + far * 2), most = move.zoom ** dt
  const k = cam.k * Math.min(most, Math.max(1 / most, (wide / cam.k) ** f))
  const go = far ? Math.min(far * f, move.pan * size * dt / k) / far : 0
  return { x: cam.x + (to.x - cam.x) * go, y: cam.y + (to.y - cam.y) * go, k }
}

export function toScreen(cam, w, h, room, p) {
  const [cx, cy] = middle(w, h, room)
  return [cx + (p[0] - cam.x) * cam.k, cy - (p[1] - cam.y) * cam.k]
}

export function toData(cam, w, h, room, sx, sy) {
  const [cx, cy] = middle(w, h, room)
  return [cam.x + (sx - cx) / cam.k, cam.y - (sy - cy) / cam.k]
}

/* 타원곡선 응답의 경로. 단계마다 점은 from 에서 직선을 따라 third 로 간 뒤 x축 대칭인 sum 으로 간다 */
export function curveTrack(r) {
  const finite = r.field === 'finite', all = [r.base]
  const legs = r.steps.map((s) => {
    const frame = [s.from, s.with, s.third, s.sum].filter(Boolean)
    all.push(...frame)
    // 무한원점은 평면에 자리가 없다. 무한원점에서 오거나 무한원점으로 가는 단계는 점이 그 자리에 머문다
    const stay = s.from || s.sum || r.base
    const path = s.third ? [s.from, s.third, s.sum] : [stay, s.sum || stay]
    return { ...s, path, frame: frame.length ? frame : [stay] }
  })
  const home = finite ? frameOf([[0, 0], [r.p, r.p]]) : frameOf([...all, [-2.5, -2.5], [2.5, 2.5]])
  const min = finite ? r.p * 0.6 : 4
  return { legs, start: r.base, home, end: frameOf([r.base, r.result], min), min, pace: 1, views: planViews(legs, min, 2, 3) }
}

/* RSA 응답의 경로. 점은 x = m 인 세로줄 위에서 중간값의 높이로 옮겨 간다. 암호화는 m 에서 c 로, 복호화는 c 에서 m 으로 */
export function rsaTrack(r) {
  const legs = []
  for (const [part, steps, from] of [['encrypt', r.encrypt, r.m], ['decrypt', r.decrypt, r.c]]) {
    let prev = from
    for (const s of steps) {
      const path = [[r.m, prev], [r.m, s.value]]
      legs.push({ ...s, part, prev, path, frame: path })
      prev = s.value
    }
  }
  const min = r.n / 16
  return { legs, start: [r.m, r.m], home: frameOf([[0, 0], [r.n, r.n]]), end: frameOf([[r.m, r.m], [r.m, r.c]], min), min, pace: 1.5, views: planViews(legs, min, 4) }
}

/*
 * SHA-256 응답의 경로. 라운드 64개의 상태를 차례로 잇고 마지막에 해시의 자리로 간다.
 * 상태의 자리는 라운드마다 정사각형 전체에 흩어지므로 구간을 두지 않고 전체를 담은 채 재생한다
 */
export function shaTrack(r) {
  const at = (p) => [p.x, p.y], legs = []
  for (let i = 1; i < r.rounds.length; i++) {
    const path = [at(r.rounds[i - 1]), at(r.rounds[i])]
    legs.push({ round: i, hex: r.rounds[i].hex, path, frame: path })
  }
  const last = [at(r.rounds[r.rounds.length - 1]), at(r.digest)]
  legs.push({ round: r.rounds.length, final: true, hex: r.digest.hex, path: last, frame: last })
  const home = frameOf([[0, 0], [1, 1]])
  return { legs, start: at(r.rounds[0]), home, end: home, min: 0.16, pace: 6, views: [] }
}

/* 재생 위치 pos(단계 수, 소수 부분은 그 단계 안의 진행)에서 점의 자리. 단계 안에서는 천천히 떠나 천천히 닿는다 */
export function pointAt(track, pos) {
  if (!track) return null
  const total = track.legs.length, n = Math.floor(pos)
  if (!total || pos <= 0) return track.start
  if (n >= total) { const p = track.legs[total - 1].path; return p[p.length - 1] }
  const path = track.legs[n].path, u = smooth(pos - n) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(u)), f = u - i
  return [path[i][0] + (path[i + 1][0] - path[i][0]) * f, path[i][1] + (path[i + 1][1] - path[i][1]) * f]
}

/* 단계 n 이 속한 구간. 구간이 없는 경로에서는 null */
export function viewOf(track, n) {
  return (track.views || []).find((v) => n <= v.to) || null
}

/*
 * 시점이 담을 범위. 따라가지 않거나 시작 전이거나 재생 첫머리(view.opening)면 전체, 끝났으면 결과,
 * 재생 중이면 지금 단계가 속한 구간의 범위다. pos 가 정수면 곧 시작할 단계의 구간이다.
 */
export function targetFrame(track, view, follow) {
  if (!follow || view.phase === 'ready' || view.opening || !track.legs.length) return track.home
  if (view.phase === 'done') return track.end
  return viewOf(track, Math.min(track.legs.length - 1, Math.floor(view.pos)))?.frame || track.home
}

/*
 * 재생 상태. view 는 { pos, phase }. phase 는 idle(경로 없음), ready(처음 자리), run, done.
 * 속도 v 에서 초당 v × 0.25 × pace 단계를 간다.
 * tick 의 wait 가 참이면 다음 단계로 넘어가지 않는다: 지금 단계는 끝까지 가고 그 끝(pos 가 정수인 자리)에서 멈춘다.
 * 시점이 다음 구간에 닿기를 기다리는 데 쓴다.
 */
export function createCryptoLab({ onStat } = {}) {
  let track = null, pos = 0, phase = 'idle', playing = false, speed = 4, version = 0

  const total = () => (track ? track.legs.length : 0)
  function emit() {
    const n = Math.min(total(), Math.floor(pos))
    onStat?.({
      phase, playing, step: n, total: total(),
      now: track && phase === 'run' && n < total() ? track.legs[n] : null,
      last: track && n > 0 ? track.legs[n - 1] : null,
    })
  }
  function finish() { pos = total(); phase = track ? 'done' : 'idle'; playing = false }
  function start() { pos = 0; phase = total() ? 'run' : 'done' }

  emit()
  return {
    get version() { return version },
    get view() { return { pos, phase } },
    get track() { return track },

    /* 새 응답의 경로. play 면 처음부터 재생하고 아니면 끝난 결과를 보인다 */
    setTrack(next, play = false) {
      track = next
      version++
      if (play) { start(); playing = phase === 'run' } else finish()
      emit()
    },

    tick(dt, calm, wait = false) {
      if (!playing || !track) return
      const before = Math.floor(pos)
      if (calm) finish()
      else {
        const edge = Math.floor(pos) + 1
        if (wait && Number.isInteger(pos) && pos < total()) return
        pos += dt * speed * 0.25 * track.pace
        if (wait && pos > edge && edge < total()) pos = edge
        if (pos >= total()) finish()
      }
      if (!playing || Math.floor(pos) !== before) emit()
    },

    isPlaying: () => playing,
    run() { if (!track) return; start(); playing = phase === 'run'; emit() },
    play() { if (!track) return; if (phase !== 'run') start(); playing = phase === 'run'; emit() },
    pause() { playing = false; emit() },
    /* 지금 단계를 끝까지 보내고 멈춘다 */
    step() {
      playing = false
      if (!track) return
      if (phase !== 'run') start()
      pos = Math.floor(pos) + 1
      if (pos >= total()) finish()
      emit()
    },
    reset() { playing = false; if (track) { pos = 0; phase = 'ready' } emit() },
    setSpeed(v) { speed = v },
  }
}
