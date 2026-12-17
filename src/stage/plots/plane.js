// 평평한 그림(격자판, 영역, 들판)을 무대에 맞추고, 화면에서 누른 자리를 평면 위의 자리로 바꾼다.
import { stage } from '../stage.js'

/* 정면에서 보는 그림의 시점, 점이 흐려지지 않는 깊이, 그 깊이에서 커 보이는 배율 */
export const FACE = { view: [0, 0.001, 1, 0, 0, 3.4], z: 0.25, scale: 3.4 / (3.4 - 0.25) }

/* 점 N개가 무대의 share 만큼을 빈틈없이 채우는 시점. 점의 크기를 점 사이의 간격에 맞춘다 */
export function fillView(share, N) {
  const [w, h] = stage.size(), d = Math.min(window.devicePixelRatio || 1, 1.75), apart = Math.sqrt(share * w * h * d * d / N)
  return [...FACE.view.slice(0, 5), 2.5, Math.max(1, apart / Math.max(1, h * d / 900))]
}

/* 무대의 가로세로 비. 1.3 보다 좁으면 아래쪽 글자가 두 줄로 쌓인다 */
export const stageAspect = () => { const [w, h] = stage.size(); return w / h }
export const isNarrow = (asp) => asp < 1.3

/* 가로 w, 세로 h(무대 단위)인 그림이 글자를 피해 들어가는 크기와 위로 옮길 거리 */
export function fitPlane(w, h, asp) {
  const thin = isNarrow(asp), room = thin ? 1.22 : 1.7
  return { scale: Math.min(room / h, 2 * asp * 0.93 / w), up: thin ? 0.14 : 0.03 }
}

/*
 * 화면 px 를 평면 위의 자리 [u, v](0~1) 로 바꾸는 함수를 만든다.
 * at(u, v) 는 평면 위의 자리를 무대 좌표로, pr 은 무대 좌표를 화면 px 로 바꾼다. 평면 밖이면 0~1 을 벗어난 값이 나온다.
 */
export function planeFromScreen(pr, at) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => pr(at(u, v)))
  const p = x1 - x2, q = x3 - x2, r = x0 - x1 + x2 - x3, s = y1 - y2, t = y3 - y2, w = y0 - y1 + y2 - y3
  const det = p * t - q * s, g = (r * t - q * w) / det, h = (p * w - r * s) / det
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3
  const A = e - y0 * h, B = x0 * h - b, C = b * y0 - x0 * e, D = y0 * g - d, E = a - x0 * g, F = x0 * d - a * y0
  const G = d * h - e * g, H = b * g - a * h, I = a * e - b * d
  return (x, y) => { const k = G * x + H * y + I; return [(A * x + B * y + C) / k, (D * x + E * y + F) / k] }
}

/* 번호마다 늘 같은 0~1 값 */
export const hash01 = (i) => { const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v) }
