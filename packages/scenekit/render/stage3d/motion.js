// 무대의 카메라: 장면의 깊이 판정, 줄 상자들의 범위에 맞춘 카메라 방향과 거리, 평면과 입체 사이의 사상과 카메라 연출.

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

const smooth = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x) }

/* 높이 배수 e 에서 칸 높이에 곱하는 값. 0.4 까지 높이가 다 생기고 1 을 넘으면 e 에 비례한다 */
export function liftScale(e) { return e >= 1 ? e : smooth(e / 0.4) }

/* 높이 배수 e 에서 층 틈에 곱하는 값. 0.4 뒤에 열리고 u(층 순번 0..1)가 클수록 먼저 열린다. e = 1 에서 모든 층이 1 이다 */
export function gapScale(e, u = 1) { return e >= 1 ? e : smooth(1.6 * ((e - 0.4) / 0.6) - 0.6 * (1 - u)) }

/* 높이 배수 e 에서 카메라가 입체 자세로 간 정도(0 은 정면, 1 은 입체 자세) */
export function tiltOf(e) { return smooth(e / 0.5) }

/*
 * 평면 자세: 2차원 렌더러의 맞춤 변환(fit { s, tx, ty })과 같은 화면이 되는 정면 카메라.
 * 장면 1px 이 화면 fit.s px 이 되는 거리에 두고 화면 가운데 아래의 장면 점을 바라본다.
 * 반환 { target: [x, y, z], dir: [0, 0, 1], dist }
 */
export function flatPose(fov, fit, W, H, origin, unit) {
  const dist = ((H / 2) / Math.tan((fov * Math.PI) / 360)) * unit / fit.s
  const sx = (W / 2 - fit.tx) / fit.s, sy = (H / 2 - fit.ty) / fit.s
  return { target: [(sx - origin.x) * unit, (origin.y - sy) * unit, 0], dir: [0, 0, 1], dist }
}

/*
 * 평면과 입체 사이의 카메라 연출. 입체 자세는 사용자가 돌린 지금 카메라에서 읽는다.
 * capture(): 지금 카메라를 입체 자세로 기억한다. drive(flat, p): 두 자세를 p 로 섞어 카메라를 놓는다.
 * dolly(f): 입체 자세의 거리를 f 배로 바꾼다(controls 의 거리 범위 안).
 */
export function createCameraMotion(stage) {
  let pose = null

  function capture() {
    const cam = stage.camera, t = stage.controls.target
    const d = [cam.position.x - t.x, cam.position.y - t.y, cam.position.z - t.z]
    const dist = Math.hypot(...d) || 1
    pose = { target: [t.x, t.y, t.z], dir: d.map((v) => v / dist), dist }
  }

  function place(target, dir, dist) {
    const cam = stage.camera
    stage.controls.target.set(...target)
    cam.position.set(target[0] + dir[0] * dist, target[1] + dir[1] * dist, target[2] + dir[2] * dist)
    cam.lookAt(stage.controls.target)
    cam.near = dist / 60
    cam.far = dist * 30
    cam.updateProjectionMatrix()
    stage.invalidate()
  }

  function drive(flat, p) {
    if (!pose) capture()
    const lerp = (a, b) => a + (b - a) * p
    const target = flat.target.map((v, i) => lerp(v, pose.target[i]))
    const dir = flat.dir.map((v, i) => lerp(v, pose.dir[i]))
    const n = Math.hypot(...dir) || 1
    place(target, dir.map((v) => v / n), lerp(flat.dist, pose.dist))
  }

  function dolly(f) {
    if (!pose) capture()
    const c = stage.controls
    pose.dist = Math.max(c.minDistance, Math.min(c.maxDistance, pose.dist * f))
    place(pose.target, pose.dir, pose.dist)
  }

  return { capture, drive, dolly, pose: () => pose }
}
