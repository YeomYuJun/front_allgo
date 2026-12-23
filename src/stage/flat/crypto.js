// Cryptography 의 정면 그림. 좌표평면(모눈, 축, 눈금)을 시점에 맞춰 그리고 그 위에 탭마다의 점과 선을 그린다.
// 시점은 { x, y, k }(가운데의 자료 좌표와 자료 1 의 화면 px)이고 lib/cryptoLab.js 가 정한다.
import { colorsOf } from '../../lib/palette.js'
import { curveValue, pointAt, toData, toScreen } from '../../lib/cryptoLab.js'
import { fgMute, line2, stColor, tokenColor } from '../../lib/theme.js'
import { INK, dot, num, tag } from '../points.js'
import { textRoom } from './cells.js'

const GRID_GAP = 64 // 굵은 모눈 사이의 화면 간격(px)의 하한
const LABEL = '13px Pretendard, sans-serif'

/* raw 이상인 1, 2, 5 × 10ⁿ */
export function niceStep(raw) {
  const e = 10 ** Math.floor(Math.log10(raw)), m = raw / e
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e
}
/* 1, 2, 5 × 10ⁿ 의 바로 아래 값 */
export function stepBelow(step) {
  const e = 10 ** Math.floor(Math.log10(step) + 1e-9), m = Math.round(step / e)
  return m === 1 ? e / 2 : m === 2 ? e : e * 2
}

const nameOf = (multiple) => (multiple === 1 ? 'P' : `${multiple}P`)
const mod = (v, p) => ((v % p) + p) % p

function seg(c, a, b, color, width, dash) {
  c.strokeStyle = color
  c.lineWidth = width
  c.setLineDash(dash || [])
  c.beginPath()
  c.moveTo(a[0], a[1])
  c.lineTo(b[0], b[1])
  c.stroke()
  c.setLineDash([])
}

/*
 * 모눈과 축, 눈금 숫자. 배율이 바뀌면 굵은 모눈의 간격이 1, 2, 5 단위로 바뀌고,
 * 그 아래 단위의 모눈은 간격이 넓어지는 만큼 진해져 단위가 바뀌는 순간에 선이 갑자기 생기지 않는다.
 * whole 이면 정수 자리에만 긋는다. box 는 [x0, y0, x1, y1] 의 테두리
 */
function plane(c, w, h, cam, room, view, { whole = false, box = null } = {}) {
  const at = (p) => toScreen(cam, w, h, room, p), [x0, y0, x1, y1] = view
  let step = niceStep(GRID_GAP / cam.k), sub = stepBelow(step)
  if (whole) { step = Math.max(1, step); sub = Math.max(1, sub) }
  const rule = (s, alpha) => {
    if (alpha <= 0.01) return
    c.globalAlpha = alpha
    c.strokeStyle = tokenColor('--line', 'rgba(160,210,210,.14)')
    c.lineWidth = 1
    c.beginPath()
    for (let v = Math.ceil(x0 / s) * s; v <= x1; v += s) { const x = Math.round(at([v, 0])[0]) + 0.5; c.moveTo(x, 0); c.lineTo(x, h) }
    for (let v = Math.ceil(y0 / s) * s; v <= y1; v += s) { const y = Math.round(at([0, v])[1]) + 0.5; c.moveTo(0, y); c.lineTo(w, y) }
    c.stroke()
    c.globalAlpha = 1
  }
  if (sub < step) rule(sub, Math.min(1, Math.max(0, (sub * cam.k - 12) / (GRID_GAP - 12))) * 0.6)
  rule(step, 1)

  const [ox, oy] = at([0, 0])
  seg(c, [0, Math.round(oy) + 0.5], [w, Math.round(oy) + 0.5], line2(), 1)
  seg(c, [Math.round(ox) + 0.5, 0], [Math.round(ox) + 0.5, h], line2(), 1)
  if (box) {
    const a = at([box[0], box[1]]), b = at([box[2], box[3]])
    c.strokeStyle = line2()
    c.lineWidth = 1
    c.strokeRect(Math.round(a[0]) + 0.5, Math.round(b[1]) + 0.5, Math.round(b[0] - a[0]), Math.round(a[1] - b[1]))
  }

  // 눈금 숫자는 축 옆에 쓰고, 축이 화면 밖이면 글자의 여백 안쪽 가장자리에 붙인다
  const digits = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)))
  const ly = Math.max(room[0] + 10, Math.min(h - room[1] - 10, oy + 12)), lx = Math.max(room[2] + 36, Math.min(w - room[2] - 8, ox - 8))
  c.font = LABEL
  c.fillStyle = fgMute()
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) {
    const x = at([v, 0])[0]
    if (Math.abs(v) > step / 2 && x > room[2] + 16 && x < w - room[2] - 16) c.fillText(num(v, digits), x, ly)
  }
  c.textAlign = 'right'
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
    const y = at([0, v])[1]
    if (Math.abs(v) > step / 2 && y > room[0] + 8 && y < h - room[1] - 8) c.fillText(num(v, digits), lx, y)
  }
}

/* 실수 위 곡선 y² = x³ + ax + b. 화면 2px 마다 값을 구하고, 곡선이 x축과 만나는 자리는 이분법으로 찾아 위아래 가지를 잇는다 */
function realCurve(c, at, a, b, x0, x1, w, color) {
  const n = Math.ceil(w / 2), f = (x) => curveValue(a, b, x)
  const root = (lo, hi) => { for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if ((f(m) >= 0) === (f(lo) >= 0)) lo = m; else hi = m } return (lo + hi) / 2 }
  const runs = []
  let run = null, prev = x0
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, v = f(x)
    if (v >= 0) {
      if (!run) { run = { pts: [], closed: false }; if (i) run.pts.push([root(prev, x), 0]) }
      run.pts.push([x, Math.sqrt(v)])
    } else if (run) {
      run.pts.push([root(prev, x), 0])
      run.closed = true
      runs.push(run)
      run = null
    }
    prev = x
  }
  if (run) runs.push(run)

  c.strokeStyle = color
  c.lineWidth = 2
  c.lineJoin = 'round'
  c.beginPath()
  for (const r of runs) {
    r.pts.forEach((p, i) => { const s = at(p); if (i) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]) })
    // 오른쪽이 화면 끝에서 잘린 가지는 위아래를 잇지 않는다
    for (let i = r.pts.length - 1; i >= 0; i--) {
      const s = at([r.pts[i][0], -r.pts[i][1]])
      if (i === r.pts.length - 1 && !r.closed) c.moveTo(s[0], s[1]); else c.lineTo(s[0], s[1])
    }
  }
  c.stroke()
}

/* 타원곡선: 곡선(실수) 또는 곡선 위의 정수 점들(유한체), 지금 단계의 직선과 대칭, 지나온 배수 */
function curveLayer(c, at, s, view, w, acc) {
  const { data, track } = s, finite = data.field === 'finite', total = track.legs.length
  const n = Math.min(total, Math.floor(s.pos)), part = s.pos - n, [x0, , x1] = view

  if (finite) {
    const r = Math.max(1.5, Math.min(4, s.cam.k * 0.22))
    c.fillStyle = fgMute()
    for (const p of data.points) { const q = at(p); c.beginPath(); c.arc(q[0], q[1], r, 0, Math.PI * 2); c.fill() }
  } else realCurve(c, at, data.a, data.b, x0, x1, w, acc)

  // 지나온 배수
  for (let i = 0; i < n; i++) {
    const leg = track.legs[i]
    if (!leg.sum) continue
    dot(c, at(leg.sum), 4, INK.panel, fgMute())
    if (i >= n - 2) tag(c, nameOf(leg.multiple), at(leg.sum)[0] + 10, at(leg.sum)[1] - 12)
  }

  // 재생 중에는 지금 단계의 작도, 끝난 뒤에는 마지막 단계의 작도
  const leg = s.phase === 'run' ? track.legs[Math.min(total - 1, n)] : s.phase === 'done' ? track.legs[total - 1] : null
  const shown = s.phase === 'done' ? 1 : part
  if (leg && leg.third) {
    if (finite) {
      // 유한체의 직선은 x 마다 한 점이다: y = y₁ + 기울기 × (x − x₁) 을 p 로 나눈 나머지
      c.fillStyle = INK.fg
      for (let x = 0; x < data.p; x++) { const q = at([x, mod(leg.from[1] + leg.slope * (x - leg.from[0]), data.p)]); c.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3) }
    } else {
      const y = (x) => leg.from[1] + leg.slope * (x - leg.from[0])
      seg(c, at([x0, y(x0)]), at([x1, y(x1)]), INK.fg, 1.5)
    }
    dot(c, at(leg.with), 5, null, INK.fg)
    dot(c, at(leg.third), 5, null, stColor('compare'))
    if (shown > 0.5) {
      const f = Math.min(1, (shown - 0.5) * 2), end = [leg.third[0], leg.third[1] + (leg.sum[1] - leg.third[1]) * f]
      // 유한체에서 대칭은 y 를 p − y 로 바꾸는 것이라 세로줄 위의 이동이다
      seg(c, at(leg.third), at(end), INK.fg, 1.5, [4, 4])
    }
    if (shown >= 1) { dot(c, at(leg.sum), 6, acc, INK.panel); tag(c, nameOf(leg.multiple), at(leg.sum)[0] + 10, at(leg.sum)[1] - 12) }
  }
  dot(c, at(data.base), 6, INK.panel, INK.fg)
  tag(c, 'P', at(data.base)[0] + 10, at(data.base)[1] - 12)
}

/* RSA: 평문마다의 암호문 산점도와, x = m 인 세로줄 위에서 중간값을 따라 옮겨 가는 점 */
function rsaLayer(c, at, s, view, w, acc) {
  const { data, track } = s, total = track.legs.length, n = Math.min(total, Math.floor(s.pos)), [x0, , x1] = view
  seg(c, at([0, 0]), at([data.n, data.n]), line2(), 1)
  seg(c, at([data.m, 0]), at([data.m, data.n]), line2(), 1)

  const r = Math.max(1, Math.min(3.5, s.cam.k * 0.3))
  c.fillStyle = fgMute()
  for (let m = Math.max(0, Math.ceil(x0)); m <= Math.min(data.n - 1, Math.floor(x1)); m++) {
    const q = at([m, data.table[m]])
    c.fillRect(q[0] - r, q[1] - r, r * 2, r * 2)
  }

  for (let i = 0; i < n; i++) {
    const leg = track.legs[i], q = at([data.m, leg.value])
    dot(c, q, 4, INK.panel, fgMute())
    // 방금 닿은 중간값에만 이름을 쓴다. 이름은 밑의 몇 제곱인지다
    if (i === n - 1 && s.phase === 'run') tag(c, `${leg.part === 'encrypt' ? 'm' : 'c'}^${leg.exponent}`, q[0] + 10, q[1] - 12)
  }
  if (s.phase === 'run' && n < total) seg(c, at(track.legs[n].path[0]), at(pointAt(track, s.pos)), INK.fg, 1.5)

  const M = at([data.m, data.m]), C = at([data.m, data.c]), reached = n >= data.encrypt.length
  dot(c, M, 6, INK.panel, INK.fg)
  tag(c, `m = ${data.m}`, M[0] + 10, M[1] + 14)
  if (reached) { dot(c, C, 6, acc, INK.panel); tag(c, `c = ${data.c}`, C[0] + 10, C[1] - 12) }
}

/* SHA-256: 라운드마다의 상태를 이은 경로와 해시의 자리 */
function shaLayer(c, at, s, view, w, acc) {
  const { data, track } = s, total = track.legs.length, n = Math.min(total, Math.floor(s.pos)), RECENT = 6
  const trail = (from, to, color, alpha, width) => {
    if (to <= from) return
    c.globalAlpha = alpha
    c.strokeStyle = color
    c.lineWidth = width
    c.lineJoin = 'round'
    c.beginPath()
    const a = at(track.legs[from].path[0])
    c.moveTo(a[0], a[1])
    for (let i = from; i < to; i++) { const b = at(track.legs[i].path[1]); c.lineTo(b[0], b[1]) }
    c.stroke()
    c.globalAlpha = 1
  }
  const old = s.phase === 'done' ? n : Math.max(0, n - RECENT)
  trail(0, old, fgMute(), 0.45, 1)
  trail(old, n, INK.fg, 0.9, 1.5)
  if (s.phase === 'run' && n < total) seg(c, at(track.legs[n].path[0]), at(pointAt(track, s.pos)), INK.fg, 1.5)

  c.fillStyle = fgMute()
  for (let i = 0; i < n && i < total - 1; i++) { const q = at(track.legs[i].path[1]); c.beginPath(); c.arc(q[0], q[1], 2.5, 0, Math.PI * 2); c.fill() }
  const S = at(track.start)
  dot(c, S, 5, INK.panel, fgMute())
  tag(c, '처음 상태', S[0] + 10, S[1] - 12)

  if (s.phase !== 'done') return
  const D = at([data.digest.x, data.digest.y])
  if (data.other && data.other.hex !== data.digest.hex) {
    const O = at([data.other.x, data.other.y])
    seg(c, O, D, INK.fg, 1.5, [4, 4])
    dot(c, O, 6, INK.panel, INK.fg)
    tag(c, '바꾸기 전의 해시', O[0] + 10, O[1] - 12)
  }
  dot(c, D, 6, acc, INK.panel)
  tag(c, '해시', D[0] + 10, D[1] - 12)
}

const LAYER = { curve: curveLayer, rsa: rsaLayer, sha: shaLayer }

/**
 * @param {object} s  { tab, data(응답), track, cam, pos, phase }
 */
export function paintCrypto(c, w, h, s) {
  if (!s.cam || !s.data || !s.track) return
  const room = textRoom(w), at = (p) => toScreen(s.cam, w, h, room, p), acc = colorsOf('crypto').acc
  const [x0, y1] = toData(s.cam, w, h, room, 0, 0), [x1, y0] = toData(s.cam, w, h, room, w, h), view = [x0, y0, x1, y1]
  const size = s.tab === 'rsa' ? s.data.n : s.tab === 'sha' ? 1 : s.data.field === 'finite' ? s.data.p : 0
  plane(c, w, h, s.cam, room, view, { whole: s.tab === 'rsa' || size > 1, box: size ? [0, 0, size, size] : null })
  LAYER[s.tab](c, at, s, view, w, acc)

  // 움직이는 점. 끝난 뒤에는 결과의 표시가 그 자리에 있다
  const p = s.phase === 'run' || s.phase === 'ready' ? pointAt(s.track, s.pos) : null
  if (p) dot(c, at(p), 6, acc, INK.panel)
}
