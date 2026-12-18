// 무대의 카메라: 장면의 깊이 판정, 줄 상자들의 범위에 맞춘 카메라 방향과 거리, 평면과 입체 사이의 사상과 카메라 연출.

import { hasDepth, hasSpace, liftOf, lineOfKey } from '../../scene/depth.js'

// 처음 보는 방향(라디안): 값이 공간 축을 가진 장면(hasSpace)은 비스듬히, 그 밖의 장면은 정면에서 본다
export const VIEW_DEEP = { yaw: -0.4, pitch: 0.26 }
export const VIEW_FLAT = { yaw: 0, pitch: 0 }
// 바닥에 눕힌 판이 있는 장면: 위에서 내려다본다
export const VIEW_FLOOR = { yaw: -0.5, pitch: 0.74 }
// 카메라가 담는 범위의 하한(화면 크기에 대한 비율). 작은 장면이 지나치게 커지지 않게 한다
const FIT_MAX = 2.4
// 떠오른 높이 때문에 넓히는 여백(범위에 대한 비율)의 상한
const LIFT_MARGIN_MAX = 0.4

/*
 * 처음, 가운데, 마지막 프레임의 장면을 보고 판정한다.
 * 반환 { deep: 깊이가 있는 장면, space: 깊이가 값의 공간 축인 장면(처음 방향을 비스듬히), floor: 바닥에 눕힌 판이 있는 장면, maxLift: 가장 큰 높이(px) }
 */
export function probeScene(model, total, W, H, depth) {
  const probes = [0, Math.round(total / 2), total].map((k) => model.sceneAt(k, W, H))
  const deep = depth > 0.05 && probes.some((s) => hasDepth(s))
  const space = deep && probes.some((s) => hasSpace(s))
  const maxLift = Math.max(0, ...probes.map((s) => s.reduce((m, n) => Math.max(m, liftOf(n)), 0)))
  const floor = probes.some((s) => s.some((n) => n.face === 'up'))
  // 줄 단위: 눕는 줄(노드 하나라도 face 'up'), 줄마다 가장 큰 높이(px), 떠오른 노드의 자리와 높이 [x, y, lift] 목록
  const upLines = new Set(), lineLift = new Map(), lifted = new Map()
  for (const s of probes) for (const n of s) {
    const line = lineOfKey(n.key)
    if (n.face === 'up') upLines.add(line)
    lineLift.set(line, Math.max(lineLift.get(line) || 0, liftOf(n)))
    const pts = liftedPoints(n)
    if (pts.length) { if (!lifted.has(line)) lifted.set(line, []); lifted.get(line).push(...pts) }
  }
  return { deep, space, floor, maxLift, upLines, lineLift, lifted }
}

/* 떠오른 노드가 차지하는 자리 [x, y, lift](장면 px). 떠오르지 않았으면 빈 배열 */
function liftedPoints(n) {
  if (liftOf(n) <= 0) return []
  if (n.kind === 'line' || n.kind === 'arrow') return [[n.x1, n.y1, n.lift1 ?? n.lift ?? 0], [n.x2, n.y2, n.lift2 ?? n.lift ?? 0]]
  if (n.kind === 'path') return n.points.map(([x, y], i) => [x, y, (n.lifts && n.lifts[i]) || 0])
  if (n.kind === 'circle' || n.kind === 'ball') return [[n.cx - n.r, n.cy - n.r, n.lift], [n.cx + n.r, n.cy + n.r, n.lift]]
  if (typeof n.w === 'number') return [[n.x, n.y, n.lift], [n.x + n.w, n.y + (n.h || 0), n.lift]]
  return [[n.x, n.y, n.lift]]
}

// 누운 판 뒤에 세우는 선 판과 누운 판 뒤 모서리 사이 간격(px)
const BACK_GAP = 40

/*
 * 누운 줄과 선 줄이 섞인 장면에서 선 줄을 옮길 자리. x 범위가 누운 줄과 겹치는 선 줄은 누운 판의 뒤 모서리 너머에
 * 누운 판에서 가장 높이 떠오른 높이부터 선다(서로의 2차원 위아래 배치는 유지). boxes: 줄 번호로 고른 줄 상자(장면 px, 없으면 null).
 * 반환 Map<줄, { y, z }>: 입체 자세에서 판 가운데의 세계 y 와 z. lift(line) 은 그 줄이 보는 쪽으로 떠오르는 세계 길이
 */
export function arrangePlates(boxes, upLines, origin, unit, lift = () => 0) {
  const out = new Map()
  const lying = [], standing = []
  boxes.forEach((b, line) => { if (b) (upLines.has(line) ? lying : standing).push({ line, b }) })
  if (!lying.length || !standing.length) return out
  let x0 = Infinity, x1 = -Infinity, back = 0, floorY = Infinity, rise = 0
  for (const { line, b } of lying) {
    x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w)
    back = Math.min(back, (-b.h / 2) * unit)
    floorY = Math.min(floorY, (origin.y - b.y - b.h / 2) * unit)
    rise = Math.max(rise, lift(line))
  }
  // 누운 판 위로 떠오른 노드가 선 판을 가리지 않게 선 판의 아래 끝을 그 높이까지 올린다
  floorY += rise
  const moved = standing.filter(({ b }) => b.x < x1 && b.x + b.w > x0)
  if (!moved.length) return out
  const bottom = Math.max(...moved.map(({ b }) => b.y + b.h))
  const far = Math.max(...moved.map(({ line }) => lift(line)))
  for (const { line, b } of moved) {
    out.set(line, { y: floorY + (bottom - b.y - b.h / 2) * unit, z: back - BACK_GAP * unit - far })
  }
  return out
}

// 위아래로 놓인 선 판 사이에 남기는 최소 간격(px)
const STACK_GAP = 4

/*
 * 위아래로 놓인 선 줄이 입체 자세에서 겹치지 않게 아래 줄을 내릴 자리.
 * 아래 줄의 위 끝은 x 범위가 겹치는 위 줄의 아래 끝(이미 내린 만큼 포함)에서 그 줄의 높이 x tan(pitch) 와 STACK_GAP 만큼 떨어져야 한다.
 * 떠오른 칸은 위에서 내려다보면 그만큼 아래로 내려와 보이기 때문이다. 이미 떨어져 있는 줄은 그대로 둔다.
 * boxes: 줄 번호로 고른 판 상자(장면 px, 없으면 null). moves: 이미 옮긴 줄(건너뛴다). liftPx(line): 그 줄의 가장 큰 높이(px).
 * 반환 Map<줄, { y, z }>: 입체 자세에서 판 가운데의 세계 y 와 z
 */
export function stackPlates(boxes, upLines, moves, origin, unit, liftPx = () => 0, pitch = 0) {
  const out = new Map()
  const items = []
  boxes.forEach((b, line) => { if (b && !upLines.has(line) && !moves.has(line)) items.push({ line, b, push: 0 }) })
  items.sort((a, b) => a.b.y - b.b.y || a.line - b.line)
  const k = Math.tan(Math.max(0, pitch))
  for (let i = 0; i < items.length; i++) {
    const cur = items[i]
    for (let j = 0; j < i; j++) {
      const up = items[j]
      if (!(up.b.x < cur.b.x + cur.b.w && cur.b.x < up.b.x + up.b.w)) continue
      if (up.b.y + up.b.h / 2 >= cur.b.y + cur.b.h / 2) continue
      const need = up.b.y + up.b.h + up.push + liftPx(up.line) * k + STACK_GAP - cur.b.y
      if (need > cur.push) cur.push = need
    }
    if (cur.push > 0.5) out.set(cur.line, { y: (origin.y - cur.b.y - cur.b.h / 2 - cur.push) * unit, z: 0 })
  }
  return out
}

/*
 * 입체 자세(높이 배수 depth)에서 판들이 차지하는 꼭짓점(세계 좌표). 카메라 거리를 맞출 때 하한으로 쓴다.
 * 판마다 줄 상자의 네 꼭짓점과, 그 줄에서 떠오른 노드의 자리(lifted, 장면 px [x, y, lift])를 판 법선 방향으로 민 점
 */
export function framePoints(boxes, upLines, moves, origin, unit, lifted, depth) {
  const pts = []
  boxes.forEach((b, line) => {
    if (!b) return
    const cy2 = b.y + b.h / 2
    const m = moves.get(line)
    const up = upLines.has(line)
    const y = m ? m.y : (origin.y - cy2) * unit, z = m ? m.z : 0
    // 판 좌표(장면 px 와 높이)를 세계 좌표로. 누운 판은 2차원의 위쪽이 뒤(-z)로 간다
    const P = up
      ? (x, yy, h) => [(x - origin.x) * unit, y + h * unit * depth, (yy - cy2) * unit]
      : (x, yy, h) => [(x - origin.x) * unit, y + (cy2 - yy) * unit, z + h * unit * depth]
    for (const x of [b.x, b.x + b.w]) for (const yy of [b.y, b.y + b.h]) pts.push(P(x, yy, 0))
    for (const [x, yy, h] of lifted.get(line) || []) pts.push(P(x, yy, h))
  })
  return pts
}

/*
 * 줄 상자들의 합친 범위에 맞춰 카메라 범위를 정하고(stage.setFrame) 범위의 가운데(장면 px)를 돌려준다.
 * opts: { deep, floor, maxLift, depth, pad(판 여백 px), unit(장면 1px 의 세계 길이), points(다 담을 세계 좌표 꼭짓점), target(바라볼 세계 점) }
 */
export function frameBoxes(stage, boxes, W, H, { deep, space = deep, floor, maxLift = 0, depth, pad, unit, points = null, target = null }) {
  const { x0, y0, x1, y1 } = unionOf(boxes, W, H)
  const origin = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
  const bw = Math.max(x1 - x0 + 2 * pad, W / FIT_MAX), bh = Math.max(y1 - y0 + 2 * pad, H / FIT_MAX)
  const dir = viewOf({ floor, space })
  // 높이 떠오른 노드가 화면 밖으로 나가지 않게 가장 큰 높이만큼 여백을 넓힌다
  const rise = (maxLift * depth) / Math.max(bw, bh)
  const lift = floor ? 0 : Math.min(LIFT_MARGIN_MAX, rise)
  // 높이가 여백 상한을 넘는 장면은 떠오른 꼭짓점으로 바라볼 점, 방향, 거리를 다시 잡는다
  const reframe = !floor && rise > LIFT_MARGIN_MAX && !!points
  // 꼭짓점 하한은 판을 옮긴 장면(target 이 있음)과 범위를 다시 잡는 장면에만 쓴다. 그 밖의 장면은 줄 상자 범위로만 맞춘다
  const use = reframe || !!target
  stage.setFrame({ width: bw * unit, height: bh * unit, depth: deep || floor ? 0.5 : 0.1, yaw: dir.yaw, pitch: dir.pitch, margin: (floor ? 1.24 : deep ? 1.14 : 1.08) + lift, points: use ? points : null, target, reframe })
  return origin
}

/* 처음 보는 방향. 눕힌 판이 있으면 내려다보고, 공간 축이 있으면 비스듬히, 아니면 정면 */
export function viewOf({ floor, space }) {
  return floor ? VIEW_FLOOR : space ? VIEW_DEEP : VIEW_FLAT
}

/* 상자들의 합친 범위(장면 px). 상자가 없으면 화면 전체 */
function unionOf(boxes, W, H) {
  if (!boxes.length) return { x0: 0, y0: 0, x1: W, y1: H }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h) }
  return { x0, y0, x1, y1 }
}

/* frameBoxes 가 돌려줄 범위의 가운데(장면 px) */
export function centerOf(boxes, W, H) {
  const { x0, y0, x1, y1 } = unionOf(boxes, W, H)
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
}

/* 세계 좌표 꼭짓점들의 경계 상자 가운데 [x, y, z] */
export function boundsCenter(points) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const p of points) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]) }
  return lo.map((v, k) => (v + hi[k]) / 2)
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

  /* 입체 자세의 방향을 궤도 각으로 돌린다(dTheta 는 방위각, dPhi 는 극각, 라디안). 각은 limits 안으로 묶는다 */
  function turn(dTheta, dPhi, limits) {
    if (!pose) capture()
    const [theta, phi] = orbitOf(pose.dir)
    pose.dir = dirOf(clampOrbit(theta + dTheta, phi + dPhi, limits))
  }

  /* 지금 카메라의 궤도 각 [방위각, 극각] */
  function orbit() {
    const cam = stage.camera, t = stage.controls.target
    return orbitOf([cam.position.x - t.x, cam.position.y - t.y, cam.position.z - t.z])
  }

  /* 바라보는 점과 거리는 두고 카메라를 궤도 각 [theta, phi] 자리로 옮긴다 */
  function setOrbit(theta, phi) {
    const cam = stage.camera, t = stage.controls.target
    const dist = cam.position.distanceTo(t)
    place([t.x, t.y, t.z], dirOf([theta, phi]), dist)
  }

  /* 입체 자세 그대로 카메라를 놓는다 */
  function placePose() { if (pose) place(pose.target, pose.dir, pose.dist) }

  /* 입체 자세의 방향을 정면(+z)으로 되돌린다. 바라보는 점과 거리는 둔다 */
  function faceFront() { if (!pose) capture(); pose.dir = [0, 0, 1] }

  return { capture, drive, dolly, turn, orbit, setOrbit, placePose, faceFront, pose: () => pose }
}

/* 방향(바라보는 점에서 카메라 쪽) [x, y, z] 의 궤도 각 [방위각, 극각]. three 의 Spherical 과 같다: 방위각은 +z 에서 +x 쪽, 극각은 +y 에서 잰다 */
export function orbitOf(d) {
  const r = Math.hypot(d[0], d[1], d[2]) || 1
  return [Math.atan2(d[0], d[2]), Math.acos(Math.max(-1, Math.min(1, d[1] / r)))]
}

/* 궤도 각 [방위각, 극각] 의 단위 방향 */
export function dirOf([theta, phi]) {
  return [Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)]
}

/* limits { minTheta, maxTheta, minPhi, maxPhi } 안으로 묶은 [방위각, 극각] */
export function clampOrbit(theta, phi, limits = {}) {
  const c = (v, lo, hi) => Math.max(lo ?? -Infinity, Math.min(hi ?? Infinity, v))
  return [c(theta, limits.minTheta, limits.maxTheta), c(phi, limits.minPhi, limits.maxPhi)]
}

/* 판 법선들(단위 [x, y, z])과 궤도 각 [theta, phi] 의 시선이 이루는 각(라디안) */
export function viewAngles(normals, theta, phi) {
  const v = dirOf([theta, phi])
  return normals.map((n) => Math.acos(Math.max(-1, Math.min(1, Math.abs(n[0] * v[0] + n[1] * v[1] + n[2] * v[2])))))
}

// 글자가 읽히는 판의 기울기 상한과 맞출 때 겨누는 기울기(라디안)
export const READ_LIMIT = (60 * Math.PI) / 180, READ_AIM = (58 * Math.PI) / 180

/*
 * 판 대부분(과반)이 시선과 READ_LIMIT 을 넘게 기울어 있으면, 과반이 READ_AIM 안에 드는 궤도 각 중 지금 각에서 가장 가까운 것.
 * 이미 과반이 READ_LIMIT 안이면 null. 찾지 못해도 null. limits 는 clampOrbit 의 것, step 은 찾는 간격(라디안)
 */
export function readableOrbit(normals, theta, phi, limits = {}, step = 0.01) {
  if (!normals.length) return null
  const half = normals.length / 2
  // 같은 법선은 한 번만 재고 그 수를 곱한다
  const groups = new Map()
  for (const n of normals) { const k = n.map((v) => v.toFixed(3)).join(','); const g = groups.get(k); if (g) g.w++; else groups.set(k, { n, w: 1 }) }
  const uniq = [...groups.values()]
  const okCount = (t, p, lim) => { const a = viewAngles(uniq.map((g) => g.n), t, p); let s = 0; a.forEach((x, i) => { if (x <= lim) s += uniq[i].w }); return s }
  if (okCount(theta, phi, READ_LIMIT) > half) return null
  const [t0, t1] = [limits.minTheta ?? theta - Math.PI, limits.maxTheta ?? theta + Math.PI]
  const [p0, p1] = [limits.minPhi ?? 0.01, limits.maxPhi ?? Math.PI - 0.01]
  let best = null, cost = Infinity
  for (let t = t0; t <= t1 + 1e-9; t += step) {
    for (let p = p0; p <= p1 + 1e-9; p += step) {
      const c = Math.abs(t - theta) + Math.abs(p - phi)
      if (c >= cost) continue
      if (okCount(t, p, READ_AIM) > half) { best = [t, p]; cost = c }
    }
  }
  return best
}
