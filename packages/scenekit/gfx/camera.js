// 카메라: 원근 카메라, 궤도 조작, 화각, 범위 맞춤(fit). 엔진의 크기 변화와 매 프레임 갱신에 붙는다.

import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

// 카메라 범위에 담을 꼭짓점(fit 의 points)이 화면 가장자리에서 떨어지는 여백 배율
const FIT_MARGIN = 1.04
// 높이 때문에 범위를 다시 잡는 장면(fit 의 reframe)의 여백 배율
const REFRAME_MARGIN = 1.12

/* 세계 좌표 꼭짓점들의 경계 상자 가운데 */
export function centerOfPoints(points) {
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
  const p = new THREE.Vector3()
  for (const q of points) { p.fromArray(q); lo.min(p); hi.max(p) }
  return lo.add(hi).multiplyScalar(0.5)
}

/* target 에서 dir 쪽으로 d 만큼 떨어진 카메라가 points 를 모두 담는 가장 작은 d. t 는 tan(세로 화각/2), up 은 카메라의 위 방향 */
export function fitDistance(points, dir, target, t, aspect, margin, up = new THREE.Vector3(0, 1, 0)) {
  const f = dir.clone().negate()
  const r = new THREE.Vector3().crossVectors(f, up).normalize()
  const u = new THREE.Vector3().crossVectors(r, f)
  const p = new THREE.Vector3()
  let d = 0
  for (const q of points) {
    p.fromArray(q).sub(target)
    const along = p.dot(dir)
    d = Math.max(d, along + (margin * Math.abs(p.dot(r))) / (t * aspect), along + (margin * Math.abs(p.dot(u))) / t)
  }
  return d
}

/*
 * engine: createEngine 결과. opts: { fov, fitAspect, distance, yaw, pitch, target, maxAzimuth, maxPolar }
 * yaw, pitch 는 처음 방향(라디안), target 은 바라보는 점. maxAzimuth, maxPolar 는 궤도 조작이 돌 수 있는 범위(라디안).
 * 반환 { camera, controls, fit(spec, { reset }), setFov(v), fov(), setFitAspect(v), lookAt(target), dispose() }
 */
export function createOrbitCamera(engine, opts = {}) {
  const canvas = engine.canvas
  let baseFov = opts.fov ?? 32
  let fitAspect = opts.fitAspect ?? 1.5
  const camera = new THREE.PerspectiveCamera(baseFov, 1, 0.1, 100)
  const distance = opts.distance ?? 6
  const yaw = opts.yaw ?? -0.62, pitch = opts.pitch ?? 0.3
  camera.position.set(
    distance * Math.sin(-yaw) * Math.cos(pitch),
    distance * Math.sin(pitch),
    distance * Math.cos(-yaw) * Math.cos(pitch),
  )
  const controls = new OrbitControls(camera, canvas)
  // 카메라가 바라보는 점. 처음 카메라 자리도 이 점을 기준으로 잡는다
  if (Array.isArray(opts.target)) {
    controls.target.fromArray(opts.target)
    camera.position.add(controls.target)
  }
  controls.enableDamping = true
  controls.dampingFactor = 0.12
  controls.minDistance = distance * 0.35
  controls.maxDistance = distance * 2.5
  controls.enablePan = false
  // 면의 앞쪽만 보이게 한다. 뒤로 돌아가면 글자가 좌우로 뒤집혀 읽을 수 없다
  const spin = opts.maxAzimuth ?? 1.2
  controls.minAzimuthAngle = -spin
  controls.maxAzimuthAngle = spin
  controls.minPolarAngle = Math.PI / 2 - (opts.maxPolar ?? 0.75)
  controls.maxPolarAngle = Math.PI / 2 + 0.75

  // 카메라가 다 담아야 하는 범위({ width, height, depth, yaw, pitch, margin }, 세계 단위). 있으면 화면 비율이 바뀔 때 거리를 다시 잡는다
  let frame = null
  // 캔버스 크기가 정해지기 전에 fit 이 reset 으로 불렸는지. 첫 크기에서 방향을 되돌린다
  let pendingReset = false

  /*
   * frame 의 범위가 화면에 다 들어오는 거리로 카메라를 옮긴다. resetDir 이면 방향도 frame 의 yaw, pitch 로 되돌린다.
   * frame.target 이 있으면 그 점을 바라본다. frame.points(세계 좌표 꼭짓점)가 있으면 모두 화면에 드는 거리를 하한으로 쓴다
   */
  function applyFrame(resetDir) {
    const { W, H } = engine.size()
    if (!frame || !W || !H) return
    camera.fov = baseFov
    const t = Math.tan((baseFov * Math.PI) / 360)
    let d = Math.max(frame.height / 2 / t, frame.width / 2 / (t * camera.aspect)) * (frame.margin ?? 1.12) + (frame.depth || 0)
    const dir = new THREE.Vector3()
    if (resetDir) {
      const y = frame.yaw ?? 0, p = frame.pitch ?? 0
      dir.set(Math.sin(-y) * Math.cos(p), Math.sin(p), Math.cos(-y) * Math.cos(p))
      if (Array.isArray(frame.target)) controls.target.fromArray(frame.target)
      else controls.target.set(0, 0, 0)
    } else dir.copy(camera.position).sub(controls.target).normalize()
    // 처음 방향을 잡을 때 꼭짓점이 다 들지 않거나 frame.reframe 이면 바라보는 점을 꼭짓점들의 가운데로 옮기고
    // 좌우로 뒤집은 방향도 견주어 가장 가까운 쪽을 고른다. reframe 이면 거리도 꼭짓점으로만 정한다
    if (Array.isArray(frame.points) && frame.points.length) {
      const m = frame.reframe ? REFRAME_MARGIN : FIT_MARGIN
      let fit = fitDistance(frame.points, dir, controls.target, t, camera.aspect, m, camera.up)
      if (resetDir && frame.reframe) fit = Infinity
      if (fit > d && resetDir && !Array.isArray(frame.target)) {
        const mid = centerOfPoints(frame.points)
        const flip = new THREE.Vector3(-dir.x, dir.y, dir.z)
        for (const [cand, at] of [[dir, mid], [flip, mid], [flip, controls.target.clone()]]) {
          const f2 = fitDistance(frame.points, cand, at, t, camera.aspect, m, camera.up)
          if (f2 < fit) { fit = f2; controls.target.copy(at); dir.copy(cand) }
        }
      }
      d = resetDir && frame.reframe ? fit + (frame.depth || 0) : Math.max(d, fit)
    }
    camera.position.copy(controls.target).addScaledVector(dir, d)
    controls.minDistance = d * 0.3
    controls.maxDistance = d * 2.5
    camera.near = d / 60
    camera.far = d * 30
    camera.updateProjectionMatrix()
    engine.invalidate()
  }

  function onResize(W, H) {
    camera.aspect = W / H
    if (frame) { applyFrame(pendingReset); pendingReset = false; return }
    // 가로가 좁으면 세로 화각을 넓혀 fitAspect 비율의 화면에서 보이던 가로 범위가 그대로 보이게 한다
    const widen = Math.max(1, fitAspect / camera.aspect)
    camera.fov = (Math.atan(Math.tan((baseFov * Math.PI) / 360) * widen) * 360) / Math.PI
    camera.updateProjectionMatrix()
  }

  const offResize = engine.onResize(onResize)
  const offUpdate = engine.onUpdate(() => controls.update())
  // 휠 확대처럼 이벤트 안에서 조작이 카메라를 옮긴 경우에도 다시 그린다
  const onChange = () => engine.invalidate()
  controls.addEventListener('change', onChange)
  engine.setCamera(camera)

  return {
    camera, controls,
    /* 카메라가 담을 범위를 정한다. reset 이면 보는 방향도 처음 값으로 되돌린다 */
    fit(spec, { reset = true } = {}) {
      frame = spec
      const { W, H } = engine.size()
      if (!W || !H) { pendingReset = pendingReset || reset; return }
      applyFrame(reset)
    },
    /* 세로 화각(도)을 바꾼다. 범위가 있으면 그 범위가 다 드는 거리로 다시 맞춘다 */
    setFov(v) {
      if (!(v > 1 && v < 179) || v === baseFov) return
      baseFov = v
      if (frame) applyFrame(false)
      else engine.resize(true)
    },
    fov() { return baseFov },
    /* 장면의 가로 범위가 다 보이는 화면 비율을 바꾼다(내용의 가로세로 비에 맞춘다) */
    setFitAspect(v) { if (v > 0 && v !== fitAspect) { fitAspect = v; engine.resize(true) } },
    /* 바라보는 점을 옮긴다. 카메라도 같은 만큼 옮겨 보는 방향과 거리는 그대로 둔다 */
    lookAt(target) {
      const next = new THREE.Vector3().fromArray(target)
      camera.position.add(next.clone().sub(controls.target))
      controls.target.copy(next)
      engine.invalidate()
    },
    dispose() { offResize(); offUpdate(); controls.removeEventListener('change', onChange); controls.dispose() },
  }
}
