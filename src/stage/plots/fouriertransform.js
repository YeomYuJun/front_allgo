// 감긴 곡선, 시간에 따른 신호, 주파수 스펙트럼을 한 평면에 놓는다.
// 켜지는 순서(0~1)는 신호의 시각이다. 감긴 곡선과 신호가 같은 시각에 함께 켜진다.
import { DUR, FMAX, FMIN, maxAmp, signalAt } from '../../lib/fourierLab.js'
import { INK, TAU, clamp, dot, fill, tag } from '../points.js'
import { linePitch, polyline } from './polyline.js'

const M = 4096 // 감긴 곡선을 나눈 표의 크기
const Z = 0.25 // 초점이 맞는 깊이
const GROW = 3 // 무게중심까지의 거리를 늘려 그리는 배수

// 감긴 곡선의 중심과 반지름 wind, 신호의 왼쪽과 오른쪽 끝, 높이의 가운데와 절반 sig, 스펙트럼의 왼쪽과 오른쪽 끝, 바닥과 높이 spec
const WIDE = { wide: 2.2, wind: [-1.12, 0.05, 0.74], sig: [-0.12, 1.94, 0.53, 0.17], spec: [-0.12, 1.94, -0.58, 0.74] }
const TALL = { wide: 0.92, wind: [-0.46, 0.44, 0.32], sig: [0.04, 0.76, 0.46, 0.18], spec: [-0.76, 0.76, -0.3, 0.3] }

export function createTransformPlot(N) {
  const nWind = Math.floor(N * 0.27), nSig = Math.floor(N * 0.1), D = nWind + nSig
  let L = WIDE, comps = [], amp = 1, spec = null
  let pitch = 350
  const g = new Float32Array(M + 1), px = new Float32Array(M + 1), py = new Float32Array(M + 1)

  const fx = (f) => L.spec[0] + (f - FMIN) / (FMAX - FMIN) * (L.spec[1] - L.spec[0])
  const high = (mag) => L.spec[2] + clamp(mag / spec.top, 0, 1.05) * L.spec[3]
  function magAt(f) {
    const { bins } = spec, u = clamp((f - bins[0].f) / (bins.at(-1).f - bins[0].f)) * (bins.length - 1), i = Math.min(bins.length - 2, Math.floor(u))
    return bins[i].mag + (bins[i + 1].mag - bins[i].mag) * (u - i)
  }
  const wound = (f, t) => { const a = TAU * f * t, r = signalAt(comps, t) / amp * L.wind[2]; return [L.wind[0] + r * Math.cos(a), L.wind[1] - r * Math.sin(a), Z] }
  const along = (t) => [L.sig[0] + t / DUR * (L.sig[1] - L.sig[0]), L.sig[2] + signalAt(comps, t) / amp * L.sig[3], Z]

  return {
    get wide() { return L.wide },
    /* 무대 크기(px)에 맞는 배치와 선의 점 간격을 고른다. 바뀌었으면 true */
    fit(w, h, dpr) {
      const next = w / h < 1.3 ? TALL : WIDE, p = linePitch(h, dpr), on = next !== L || Math.abs(p - pitch) > 20
      if (on) { L = next; pitch = p }
      return on
    },
    setSignal(list) { comps = list; amp = maxAmp(list); for (let i = 0; i <= M; i++) g[i] = signalAt(list, i / M * DUR) / amp },
    setSpectrum(s) { spec = s },

    /* 감는 주파수 f 로 감은 곡선과 신호. 배열의 앞부분이다 */
    live(f, path = true) {
      const out = new Float32Array(D * 5), [cx, cy, R] = L.wind, [x0, x1, y0, h] = L.sig
      for (let i = 0; i <= M; i++) {
        const a = TAU * f * i / M * DUR, r = g[i] * R
        px[i] = cx + r * Math.cos(a)
        py[i] = cy - r * Math.sin(a)
      }
      polyline(out, 0, nWind, px, py, M, Z, pitch, (u) => (path ? [0.72, u] : [-0.05, -1]))
      for (let i = 0; i <= M; i++) { px[i] = x0 + i / M * (x1 - x0); py[i] = y0 + g[i] * h }
      polyline(out, nWind, nSig, px, py, M, Z, pitch * 1.6, (u) => [0.56, u])
      return out
    },

    build(f, path) {
      const [cx, cy, R] = L.wind, line = (w, a, b, v) => ({ w, f: (j, n) => { const t = (j + 0.5) / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Z, v, -1] } })
      const parts = [1, 2, 3].map((k) => ({ w: k * 0.8, f: (j, n) => { const a = j / n * TAU; return [cx + R * k / 3 * Math.cos(a), cy + R * k / 3 * Math.sin(a), Z, 0.1, -1] } }))
      parts.push(line(1.2, [cx - R, cy], [cx + R, cy], 0.1), line(1.2, [cx, cy - R], [cx, cy + R], 0.1))
      parts.push(line(1.6, [L.sig[0], L.sig[2]], [L.sig[1], L.sig[2]], 0.1), line(1.6, [L.spec[0], L.spec[2]], [L.spec[1], L.spec[2]], 0.3))
      if (spec) {
        const K = 1024, area = new Float32Array(K + 1), F = (u) => FMIN + (FMAX - FMIN) * u
        for (let i = 1; i <= K; i++) {
          const a = high(magAt(F((i - 1) / K))), b = high(magAt(F(i / K)))
          area[i] = area[i - 1] + (a + b) / 2 - L.spec[2] + 1e-5
        }
        // 표 c 에서 값 d 의 자리(0~1)
        const find = (c, d) => { let a = 0, b = K; while (b - a > 1) { const m = (a + b) >> 1; if (c[m] <= d) a = m; else b = m } return (a + (d - c[a]) / (c[a + 1] - c[a])) / K }
        // 봉우리 아래를 채운다. 넓이에 맞는 개수만 켠다
        const dots = area[K] / K * (L.spec[1] - L.spec[0]) * pitch * pitch * 2
        parts.push({ w: 24, f: (j, n) => {
          const on = Math.min(n, Math.round(dots)), u = find(area, ((j % on) + 0.5) / on * area[K]), y = high(magAt(F(u)))
          return [fx(F(u)), L.spec[2] + (j * 0.61803398875 % 1) * (y - L.spec[2]), Z, j < on ? 0.3 : -0.05, -1]
        } })
      }
      const out = new Float32Array(N * 5)
      out.set(this.live(f, path))
      out.set(fill(N - D - nSig, parts), (D + nSig) * 5)
      const bins = spec?.bins || [{ f: FMIN, mag: 0 }]
      polyline(out, D, nSig, bins.map((b) => fx(b.f)), bins.map((b) => (spec ? high(b.mag) : 0)), bins.length - 1, Z, pitch * 2.2, () => [0.5, -1])
      return out
    },

    /* 축 눈금, 감는 주파수의 자리, 무게중심. t 는 지금 켜진 시각(0~1). 무게중심 [x, y] 는 lib/fourierLab.js 의 값 */
    ink(c, pr, { f, t, path, com }) {
      const p = (x, y) => pr([x, y, Z]), [, bottom] = p(0, L.spec[2]), step = L === TALL ? 4 : 2, right = p(L.spec[1], 0)[0]
      for (let k = 2; k <= FMAX; k += step) tag(c, k === FMAX ? `${k} Hz` : String(k), k === FMAX ? right + 4 : p(fx(k), 0)[0], bottom + 14, k === FMAX ? 'right' : 'center')
      const [sx, sy] = p(L.sig[0], L.sig[2] - L.sig[3])
      tag(c, '0초', sx, sy + 14)
      tag(c, `${DUR}초`, p(L.sig[1], 0)[0], sy + 14, 'right')
      if (spec) {
        for (const q of spec.peaks) { const [x, y] = p(fx(q), high(magAt(q))); tag(c, `${q.toFixed(1)} Hz`, x + 12, y + 4) }
        // 한쪽 스펙트럼의 크기는 무게중심 거리의 두 배다
        const [x, y] = p(fx(clamp(f, FMIN, FMAX)), high(2 * Math.hypot(...com))), top = p(0, L.spec[2] + L.spec[3])[1] - 8
        c.strokeStyle = INK.fg
        c.lineWidth = 1
        c.beginPath(); c.moveTo(x, bottom); c.lineTo(x, top); c.stroke()
        dot(c, [x, y], 5, INK.fg, INK.panel)
      }
      if (path && t < 1) dot(c, pr(wound(f, t * DUR)), 4, INK.fg, INK.panel)
      if (t < 1) dot(c, pr(along(t * DUR)), 4, INK.fg, INK.panel)
    },

    /* 무게중심. 거리를 GROW 배로 늘려 그린다 */
    inkCom(c, pr, com) {
      const s = L.wind[2] / amp * GROW, o = pr([L.wind[0], L.wind[1], Z]), q = pr([L.wind[0] + com[0] * s, L.wind[1] + com[1] * s, Z])
      c.strokeStyle = INK.fg
      c.lineWidth = 2
      c.setLineDash([4, 4])
      c.beginPath(); c.moveTo(...o); c.lineTo(...q); c.stroke()
      c.setLineDash([])
      dot(c, q, 7, INK.panel, INK.fg)
      const text = `무게중심 (${GROW}배 확대)`
      if (L === TALL) tag(c, text, o[0], pr([0, L.wind[1] - L.wind[2], Z])[1] + 8, 'center')
      else tag(c, text, q[0] + 14, q[1] + 16)
    },
  }
}
