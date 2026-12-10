// 무대의 카메라: 장면의 깊이 판정과, 줄 상자들의 범위에 맞춘 카메라 방향과 거리.

import { hasDepth, liftOf } from '../../scene/depth.js'

// 처음 보는 방향(라디안): 깊이가 있는 장면과 평면에 가까운 장면
export const VIEW_DEEP = { yaw: -0.4, pitch: 0.26 }
export const VIEW_FLAT = { yaw: -0.14, pitch: 0.08 }
// 바닥에 눕힌 판이 있는 장면: 위에서 내려다본다
export const VIEW_FLOOR = { yaw: -0.5, pitch: 0.74 }
// 카메라가 담는 범위의 하한(화면 크기에 대한 비율). 작은 장면이 지나치게 커지지 않게 한다
const FIT_MAX = 1.5

/*
 * 처음, 가운데, 마지막 프레임의 장면을 보고 판정한다.
 * 반환 { deep: 깊이가 있는 장면, floor: 바닥에 눕힌 판이 있는 장면, maxLift: 가장 큰 높이(px) }
 */
export function probeScene(model, total, W, H, depth) {
  const probes = [0, Math.round(total / 2), total].map((k) => model.sceneAt(k, W, H))
  const deep = depth > 0.05 && probes.some((s) => hasDepth(s))
  const maxLift = Math.max(0, ...probes.map((s) => s.reduce((m, n) => Math.max(m, liftOf(n)), 0)))
  const floor = probes.some((s) => s.some((n) => n.face === 'up'))
  return { deep, floor, maxLift }
}

/*
 * 줄 상자들의 합친 범위에 맞춰 카메라 범위를 정하고(stage.setFrame) 범위의 가운데(장면 px)를 돌려준다.
 * opts: { deep, floor, maxLift, depth, pad(판 여백 px), unit(장면 1px 의 세계 길이) }
 */
export function frameBoxes(stage, boxes, W, H, { deep, floor, maxLift = 0, depth, pad, unit }) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h) }
  if (!boxes.length) { x0 = 0; y0 = 0; x1 = W; y1 = H }
  const origin = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
  const bw = Math.max(x1 - x0 + 2 * pad, W / FIT_MAX), bh = Math.max(y1 - y0 + 2 * pad, H / FIT_MAX)
  const dir = floor ? VIEW_FLOOR : deep ? VIEW_DEEP : VIEW_FLAT
  // 높이 떠오른 노드가 화면 밖으로 나가지 않게 가장 큰 높이만큼 여백을 넓힌다
  const lift = floor ? 0 : Math.min(0.4, (maxLift * depth) / Math.max(bw, bh))
  stage.setFrame({ width: bw * unit, height: bh * unit, depth: deep || floor ? 0.5 : 0.1, yaw: dir.yaw, pitch: dir.pitch, margin: (floor ? 1.24 : deep ? 1.14 : 1.08) + lift })
  return origin
}
