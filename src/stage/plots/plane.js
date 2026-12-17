// 정면에서 보는 점 그림의 시점과, 번호로 정하는 고정된 값
import { stage } from '../stage.js'

/* 정면에서 보는 그림의 시점, 점이 흐려지지 않는 깊이, 그 깊이에서 커 보이는 배율 */
export const FACE = { view: [0, 0.001, 1, 0, 0, 3.4], z: 0.25, scale: 3.4 / (3.4 - 0.25) }

/* 점 N개가 무대의 share 만큼을 빈틈없이 채우는 시점. 점의 크기를 점 사이의 간격에 맞춘다 */
export function fillView(share, N) {
  const [w, h] = stage.size(), d = Math.min(window.devicePixelRatio || 1, 1.75), apart = Math.sqrt(share * w * h * d * d / N)
  return [...FACE.view.slice(0, 5), 2.5, Math.max(1, apart / Math.max(1, h * d / 900))]
}

/* 점 N개로 만든 w x h 그림(pointsFrom)을 화면 전체 무대의 box 자리에 맞추는 시점 */
export function boxView(share, N, box) {
  const [W, H] = stage.size(), d = Math.min(window.devicePixelRatio || 1, 1.75), want = box.height / H * FACE.scale
  let s = want
  for (let i = 0; i < 4; i++) s = want * (3.4 - FACE.z * s) / 3.4
  const apart = Math.sqrt(share * box.width * box.height * d * d / N)
  return [0, 0.001, s, 2 * (box.left + box.width / 2) / W - 1, 1 - 2 * (box.top + box.height / 2) / H, 2.5, Math.max(1, apart / Math.max(1, H * d / 900))]
}

/* 무대의 가로세로 비 */
export const stageAspect = () => { const [w, h] = stage.size(); return w / h }

/* 번호마다 늘 같은 0~1 값 */
export const hash01 = (i) => { const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v) }
