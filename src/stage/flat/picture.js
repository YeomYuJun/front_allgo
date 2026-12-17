// 정면에서 보는 2D 그림을 점 배열로 바꾼다. 다른 화면에서 들어오고 나갈 때 점이 이 자리로 모이거나 흩어진다.
import { FACE } from '../plots/plane.js'

const HIDDEN = -0.06
const FIRST = 480 // 칠해진 화소를 세려고 처음 그려 보는 폭(px)

function read(paint, w, h, scale) {
  const el = document.createElement('canvas')
  el.width = Math.max(1, Math.round(w * scale))
  el.height = Math.max(1, Math.round(h * scale))
  const c = el.getContext('2d', { willReadFrequently: true })
  if (!c) return null
  c.scale(scale, scale)
  paint(c, w, h)
  const { data } = c.getImageData(0, 0, el.width, el.height), lit = []
  // 왼쪽 위 화소를 바탕으로 보고 그와 다른 화소만 모은다
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 12) lit.push(i / 4, Math.max(data[i], data[i + 1], data[i + 2]) / 255)
  }
  return { lit, cols: el.width, rows: el.height }
}

/*
 * paint(ctx, w, h) 로 그린 그림을 점 N개로 바꾼다. 칠해진 화소의 수가 점의 수와 비슷해지는 크기로 다시 그려 읽는다.
 * share 는 무대에서 칠해진 넓이의 비율이다
 */
export function pointsFrom(N, w, h, paint) {
  const out = new Float32Array(N * 5), first = read(paint, w, h, FIRST / w)
  const got = first?.lit.length ? read(paint, w, h, FIRST / w * Math.min(4, Math.sqrt(N * 2 / first.lit.length))) : null
  const n = got ? got.lit.length / 2 : 0, asp = w / h
  for (let i = 0, o = 0; i < N; i++, o += 5) {
    const j = n ? Math.floor(i * n / N) * 2 : 0, at = n ? got.lit[j] : 0
    out[o] = n ? ((at % got.cols + 0.5) / got.cols * 2 - 1) * asp / FACE.scale : 0
    out[o + 1] = n ? (1 - (Math.floor(at / got.cols) + 0.5) / got.rows * 2) / FACE.scale : 0
    out[o + 2] = FACE.z
    out[o + 3] = n ? got.lit[j + 1] : HIDDEN
    out[o + 4] = -1
  }
  return { data: out, share: got ? n / (got.cols * got.rows) : 0 }
}
