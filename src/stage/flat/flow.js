// 흐르는 입자의 자취를 이어진 선으로 그린다. 받은 걸음을 쌓아 두고 조금 늦게 따라가, 다음 묶음을 기다리는 동안에도 끊기지 않는다.
import { colorsOf } from '../../lib/palette.js'
import { TAU } from '../points.js'
import { SEEN, seenTone } from './cells.js'
import { STRIDE, createLines } from './lines.js'

const KEEP = 64 // 입자마다 기억하는 걸음 수
const TAIL = 36 // 자취의 길이(걸음)
const SHORT = 6 // 자취를 끄면 그리는 길이(걸음)
const FADE = 1.1 // 바람을 맞은 표시가 1/e 로 줄어드는 시간(초)

// WebGL2 가 없을 때 2D 로 그리는 자취. 자취를 머리 쪽부터의 자리(0~1), seenTone 의 값, 불투명도, 굵기(px)로 나눈 조각. 꼬리일수록 어둡고 가늘다
const TRAIL = [[0, 0.3, 0, 0.5, 1], [0.3, 0.6, 1.4, 0.75, 1.2], [0.6, 0.85, 3, 0.95, 1.5], [0.85, 1, 5.3, 1, 1.9]]
const STUB = [[0, 0.55, 1.6, 0.9, 1.6], [0.55, 1, 5.3, 1, 2.4]]

export function createFlow() {
  let hist = new Float32Array(0), broken = new Uint8Array(0), gust = new Float32Array(0)
  let n = 0, last = -1, shown = 0, version = 0
  let lines = null, seg = new Float32Array(0) // lines 가 false 면 WebGL2 가 없어 2D 로 그린다

  /* 입자 i 의 걸음 from 에서 to 까지를 경로에 더한다. 새로 시작한 걸음에서는 끊는다 */
  function trace(c, i, from, to, k) {
    const at = (t) => {
      const a = Math.floor(t), g = t - a, A = (a % KEEP * n + i) * 2, B = ((a + 1) % KEEP * n + i) * 2
      if (!g || a >= last || broken[(a + 1) % KEEP * n + i]) return [hist[A] * k, hist[A + 1] * k]
      return [(hist[A] + (hist[B] - hist[A]) * g) * k, (hist[A + 1] + (hist[B + 1] - hist[A + 1]) * g) * k]
    }
    c.moveTo(...at(from))
    for (let s = Math.floor(from) + 1; s < to; s++) {
      const o = s % KEEP * n + i
      if (broken[o]) c.moveTo(hist[o * 2] * k, hist[o * 2 + 1] * k); else c.lineTo(hist[o * 2] * k, hist[o * 2 + 1] * k)
    }
    c.lineTo(...at(to))
  }

  /* 모든 자취의 선분을 seg 에 모으고 개수를 돌려준다. 값의 순서는 lines.js 의 STRIDE */
  function collect(from, span, k) {
    const size = n * (Math.ceil(span) + 2) * STRIDE
    if (seg.length < size) seg = new Float32Array(size)
    const first = Math.floor(from), to = from + span
    let o = 0
    for (let i = 0; i < n; i++) {
      for (let s = first; s < to && s < last; s++) {
        const A = s % KEEP * n + i, B = (s + 1) % KEEP * n + i
        if (broken[B]) continue
        // 양 끝의 걸음은 보이는 만큼만 잘라 쓴다
        const a = Math.max(0, from - s), b = Math.min(1, to - s), x = hist[A * 2], y = hist[A * 2 + 1], dx = hist[B * 2] - x, dy = hist[B * 2 + 1] - y
        seg[o] = (x + dx * a) * k; seg[o + 1] = (y + dy * a) * k; seg[o + 2] = (x + dx * b) * k; seg[o + 3] = (y + dy * b) * k
        seg[o + 4] = (s + a - from) / span; seg[o + 5] = (s + b - from) / span; seg[o + 6] = gust[i]
        o += STRIDE
      }
    }
    return o / STRIDE
  }

  return {
    dispose() { if (lines) lines.dispose() },
    get version() { return version },
    touch() { version++ },

    /* 입자 수가 바뀌거나 다시 뿌렸을 때 */
    reset(particles) {
      n = particles.length
      hist = new Float32Array(n * KEEP * 2)
      broken = new Uint8Array(n * KEEP)
      gust = new Float32Array(n)
      last = -1
      shown = 0
      this.push(particles)
    },

    /* 한 걸음을 더한다. fresh 는 다른 자리에서 새로 시작한 입자의 번호 */
    push(particles, fresh) {
      last++
      const o = last % KEEP * n
      broken.fill(0, o, o + n)
      for (let i = 0; i < n; i++) { hist[(o + i) * 2] = particles[i][0]; hist[(o + i) * 2 + 1] = particles[i][1] }
      if (fresh) for (const i of fresh) { broken[o + i] = 1; gust[i] = 0 }
    },

    /* 입자 i 가 바람을 세기 v(0~1)로 맞았다 */
    hit(i, v) { gust[i] = Math.max(gust[i], Math.min(1, v)) },

    /* 보이는 걸음을 dt 초만큼 앞으로 옮긴다. 받은 걸음보다 0.08초쯤 뒤를 따른다 */
    advance(dt, speed) {
      const lag = last - shown, hold = Math.min(6, speed * 0.08), keep = Math.exp(-dt / FADE)
      let alive = false
      for (let i = 0; i < n; i++) if (gust[i]) { gust[i] = gust[i] * keep < 0.02 ? 0 : gust[i] * keep; alive = true }
      if (lag > 0) shown = Math.min(last, Math.max(last - KEEP + TAIL + 2, shown + dt * speed * (1 + (lag - hold) * 0.12)))
      if (lag > 0 || alive) version++
    },
    finish() { shown = last; version++ },

    /* 세로 100 인 들판을 w x h 에 그린다. wind 는 끄는 동안의 바람 { x, y, dx, dy, reach } */
    paint(c, w, h, { trails, wind }) {
      const { acc, hot } = colorsOf('flowfield'), k = h / 100, from = Math.max(0, shown - (trails ? TAIL : SHORT)), span = shown - from
      const stroke = (color, alpha, width) => { c.strokeStyle = color; c.globalAlpha = alpha; c.lineWidth = width; c.stroke() }
      c.save()
      c.beginPath()
      c.rect(2, 2, w - 4, h - 4)
      c.clip()
      c.lineCap = c.lineJoin = 'round'
      if (span > 0) {
        lines ??= createLines() || false
        if (lines) {
          const unit = c.getTransform().a, W = Math.round(w * unit), H = Math.round(h * unit), count = collect(from, span, k * unit)
          c.drawImage(lines.draw(seg, count, W, H, { unit: Math.max(0.8, unit), heavy: trails ? 0.95 : 1.2, dark: SEEN, acc, hot }), 0, 0, w, h)
        } else for (const [a, b, tone, alpha, width] of trails ? TRAIL : STUB) {
          c.beginPath()
          for (let i = 0; i < n; i++) trace(c, i, from + span * a, from + span * b, k)
          stroke(seenTone(acc, tone), alpha, width)
        }
      }
      if (wind) {
        const x = wind.x * k, y = wind.y * k, l = Math.hypot(wind.dx, wind.dy), r = wind.reach * k
        c.beginPath()
        c.arc(x, y, r, 0, TAU)
        stroke(hot, 0.35, 1)
        if (l > 0.1) {
          // 화살표의 길이가 바람의 세기다
          const long = Math.min(r, l * k * 4), a = Math.atan2(wind.dy, wind.dx), ex = x + Math.cos(a) * long, ey = y + Math.sin(a) * long, head = Math.min(12, long * 0.5)
          c.beginPath()
          c.moveTo(x, y)
          c.lineTo(ex, ey)
          for (const s of [-1, 1]) { c.moveTo(ex, ey); c.lineTo(ex - Math.cos(a + s * 0.5) * head, ey - Math.sin(a + s * 0.5) * head) }
          stroke(hot, 1, 2.5)
        }
      }
      c.restore()
    },
  }
}
