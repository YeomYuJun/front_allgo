// 무대(stage): 면을 붙인 평면(패널)들을 3차원에 놓고 그리는 three 장면.
// 패널의 위치와 불투명도는 목표값으로 주고 무대가 매 프레임 다가가게 한다. 바뀐 것이 있을 때만 그린다.

import * as THREE from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { approach, uvToPx } from './layout3d.js'

const EPS = 1e-3
// 한 프레임에 dt 로 쓰는 시간의 상한(초). 탭이 가려졌다 돌아올 때 한 번에 뛰지 않게 한다
const MAX_DT = 0.1
// 해상도 단계(장치 픽셀 비에 곱한다). 연달아 그린 프레임의 간격이 SLOW_MS 를 넘는 일이 SLOW_COUNT 번 이어지면 한 단계 내린다
const PIXEL_STEPS = [1, 0.82, 0.68, 0.55]
const SLOW_MS = 30
const SLOW_COUNT = 12
// 처음 그린 뒤 이 시간(ms) 동안과, 간격이 HITCH_MS 를 넘는 한 번의 멈춤(셰이더, 파이프라인 컴파일)은 느린 프레임으로 세지 않는다
const WARMUP_MS = 2000
const HITCH_MS = 120
// 이 시간(ms) 동안 그리지 않으면 멈춘 것으로 보고 해상도를 원래대로 올려 한 번 더 그린다
const IDLE_MS = 400

/*
 * canvas: 그릴 캔버스(호스트 요소의 크기를 따른다). opts: { fov, fitAspect, distance, yaw, pitch, target, maxAzimuth, reducedMotion, backend }
 * yaw, pitch 는 처음 카메라 방향(라디안). reducedMotion 이면 패널을 보간 없이 바로 옮긴다.
 * backend: 'webgpu'(기본, WebGPURenderer. WebGPU 가 없으면 WebGL2 백엔드로 그린다) | 'webgl'(WebGLRenderer. GL 컨텍스트를 직접 쓰는 htmlPanel 용)
 * WebGPURenderer 는 초기화가 비동기라 끝나기 전에는 그리지 않는다(ready, isReady).
 */
export function createStage(canvas, opts = {}) {
  const legacy = opts.backend === 'webgl'
  const renderer = legacy
    ? new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    : new WebGPURenderer({ canvas, antialias: true, alpha: true })
  renderer.setClearColor(0x000000, 0)
  let ready = legacy
  const whenReady = legacy ? Promise.resolve(true) : renderer.init().then(
    () => { ready = true; dirty = true; return true },
    (e) => { console.error('stage: renderer init failed', e); return false },
  )
  const scene = new THREE.Scene()
  const baseFov = opts.fov ?? 32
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
  // 패널의 앞면만 보이게 한다. 뒤로 돌아가면 글자가 좌우로 뒤집혀 읽을 수 없다
  const spin = opts.maxAzimuth ?? 1.2
  controls.minAzimuthAngle = -spin
  controls.maxAzimuthAngle = spin
  controls.minPolarAngle = Math.PI / 2 - (opts.maxPolar ?? 0.75)
  controls.maxPolarAngle = Math.PI / 2 + 0.75

  const panels = []
  const afterRender = []
  const raycaster = new THREE.Raycaster()
  /* 텍스처 이방성 필터의 상한. 초기화 전에는 1 */
  function maxAnisotropy() {
    if (!ready) return 1
    return legacy ? renderer.capabilities.getMaxAnisotropy() : renderer.getMaxAnisotropy()
  }
  let W = 0, H = 0
  let dirty = true, alive = true, raf = null, last = 0
  let driver = null
  // 카메라가 다 담아야 하는 범위({ width, height, depth, yaw, pitch, margin }, 장면 단위). 있으면 화면 비율이 바뀔 때 거리를 다시 잡는다
  let frame = null
  const reduced = !!opts.reducedMotion
  // 그리기 함수(없으면 renderer.render)와 해상도 단계 상태
  let renderFn = null
  let step = 0, slow = 0, lastDrawn = 0, firstDrawn = 0

  function pixelRatio() { return Math.min(window.devicePixelRatio || 1, 2) * PIXEL_STEPS[step] }

  function applyPixelRatio() {
    renderer.setPixelRatio(pixelRatio())
    renderer.setSize(W, H, false)
  }

  /* 연달아 그린 프레임의 간격으로 해상도 단계를 정한다 */
  function trackFrame(now) {
    if (!firstDrawn) firstDrawn = now
    const gap = now - lastDrawn
    if (lastDrawn && now - firstDrawn > WARMUP_MS && gap < HITCH_MS) {
      slow = gap > SLOW_MS ? slow + 1 : 0
      if (slow >= SLOW_COUNT && step < PIXEL_STEPS.length - 1) { step++; slow = 0; if (W && H) applyPixelRatio() }
    } else if (gap >= IDLE_MS) slow = 0
    lastDrawn = now
  }

  /* frame 의 범위가 화면에 다 들어오는 거리로 카메라를 옮긴다. resetDir 이면 방향도 frame 의 yaw, pitch 로 되돌린다 */
  function applyFrame(resetDir) {
    if (!frame || !W || !H) return
    camera.fov = baseFov
    const t = Math.tan((baseFov * Math.PI) / 360)
    const d = Math.max(frame.height / 2 / t, frame.width / 2 / (t * camera.aspect)) * (frame.margin ?? 1.12) + (frame.depth || 0)
    const dir = new THREE.Vector3()
    if (resetDir) {
      const y = frame.yaw ?? 0, p = frame.pitch ?? 0
      dir.set(Math.sin(-y) * Math.cos(p), Math.sin(p), Math.cos(-y) * Math.cos(p))
      controls.target.set(0, 0, 0)
    } else dir.copy(camera.position).sub(controls.target).normalize()
    camera.position.copy(controls.target).addScaledVector(dir, d)
    controls.minDistance = d * 0.3
    controls.maxDistance = d * 2.5
    camera.near = d / 60
    camera.far = d * 30
    camera.updateProjectionMatrix()
    dirty = true
  }

  function resize(force = false) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || (!force && w === W && h === H)) return
    W = w; H = h
    applyPixelRatio()
    camera.aspect = w / h
    if (frame) { applyFrame(false); return }
    // 가로가 좁으면 세로 화각을 넓혀 fitAspect 비율의 화면에서 보이던 가로 범위가 그대로 보이게 한다
    const widen = Math.max(1, fitAspect / camera.aspect)
    camera.fov = (Math.atan(Math.tan((baseFov * Math.PI) / 360) * widen) * 360) / Math.PI
    camera.updateProjectionMatrix()
    dirty = true
  }

  /*
   * 패널을 더한다. texture: 붙일 텍스처, width/height: 장면 단위 크기, flipV: 텍스처의 위아래를 뒤집어 붙일지.
   * 반환 패널: { mesh, width, height, data, setTarget({ position, rotation, opacity }, immediate) }
   */
  function addPanel({ texture, width, height, flipV = false, data = null }) {
    if (texture.anisotropy !== undefined) texture.anisotropy = Math.min(8, maxAnisotropy())
    const geometry = new THREE.PlaneGeometry(width, height)
    if (flipV) {
      const uv = geometry.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    }
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false })
    const mesh = new THREE.Mesh(geometry, material)
    scene.add(mesh)
    const panel = {
      mesh, width, height, data,
      target: { position: [0, 0, 0], rotation: [0, 0, 0], opacity: 1 },
      setTarget(t, immediate = false) {
        if (t.position) panel.target.position = t.position.slice()
        if (t.rotation) panel.target.rotation = t.rotation.slice()
        if (typeof t.opacity === 'number') panel.target.opacity = t.opacity
        if (immediate || reduced) settle(panel)
        dirty = true
      },
    }
    mesh.userData.panel = panel
    panels.push(panel)
    dirty = true
    return panel
  }

  function removePanel(panel) {
    const i = panels.indexOf(panel)
    if (i < 0) return
    panels.splice(i, 1)
    scene.remove(panel.mesh)
    panel.mesh.geometry.dispose()
    panel.mesh.material.dispose()
    dirty = true
  }

  function settle(panel) {
    panel.mesh.position.fromArray(panel.target.position)
    panel.mesh.rotation.fromArray(panel.target.rotation)
    panel.mesh.material.opacity = panel.target.opacity
  }

  /* 패널들을 목표에 다가가게 한다. 아직 움직이는 패널이 있으면 true */
  function advance(dt) {
    let moving = false
    for (const p of panels) {
      const m = p.mesh
      const pos = [m.position.x, m.position.y, m.position.z]
      const rot = [m.rotation.x, m.rotation.y, m.rotation.z]
      let far = Math.abs(m.material.opacity - p.target.opacity) > EPS
      for (let k = 0; k < 3; k++) {
        if (Math.abs(pos[k] - p.target.position[k]) > EPS || Math.abs(rot[k] - p.target.rotation[k]) > EPS) far = true
      }
      if (!far) { settle(p); continue }
      moving = true
      m.position.set(...pos.map((v, k) => approach(v, p.target.position[k], dt)))
      m.rotation.set(...rot.map((v, k) => approach(v, p.target.rotation[k], dt)))
      m.material.opacity = approach(m.material.opacity, p.target.opacity, dt)
    }
    return moving
  }

  function renderNow() {
    if (renderFn) renderFn()
    else renderer.render(scene, camera)
    for (const fn of afterRender) fn()
  }

  function loop(now) {
    if (!alive) return
    raf = requestAnimationFrame(loop)
    resize()
    const dt = Math.min(MAX_DT, last ? (now - last) / 1000 : 0)
    last = now
    const moved = controls.update()
    const moving = advance(dt)
    if (!ready) return
    if (!(dirty || moved || moving)) {
      // 멈추면 해상도를 원래 단계로 올리고 한 번 더 그린다
      if (step > 0 && now - lastDrawn > IDLE_MS) { step = 0; slow = 0; applyPixelRatio(); dirty = true }
      return
    }
    dirty = false
    trackFrame(now)
    // 그리기를 대신 맡은 쪽(HTML-in-Canvas 의 paint 이벤트)이 있으면 요청만 하고, 없으면 바로 그린다
    if (driver) driver()
    else renderNow()
  }

  /*
   * 화면 좌표(clientX, clientY)에 놓인 가장 앞의 패널. 흐리게 그린 패널(불투명도 minOpacity 미만)은 건너뛴다.
   * 반환: { panel, uv: [u, v], x, y } (x, y 는 패널의 pxWidth x pxHeight 그림 좌표). 없으면 null
   */
  function pick(clientX, clientY, { minOpacity = 0.5 } = {}) {
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height) return null
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1))
    raycaster.setFromCamera(ndc, camera)
    const hits = raycaster.intersectObjects(panels.map((p) => p.mesh), false)
    for (const h of hits) {
      const panel = h.object.userData.panel
      if (!panel || !h.uv || panel.mesh.material.opacity < minOpacity) continue
      const pw = panel.data && panel.data.pxWidth ? panel.data.pxWidth : 1
      const ph = panel.data && panel.data.pxHeight ? panel.data.pxHeight : 1
      const [x, y] = uvToPx(h.uv.x, h.uv.y, pw, ph)
      return { panel, uv: [h.uv.x, h.uv.y], x, y }
    }
    return null
  }

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { resize(); dirty = true }) : null
  if (ro) ro.observe(canvas)
  resize()
  raf = requestAnimationFrame(loop)

  return {
    canvas, renderer, scene, camera, controls, panels,
    addPanel, removePanel, pick, renderNow,
    invalidate() { dirty = true },
    /* 렌더러 초기화가 끝나면 true(실패하면 false)로 풀리는 Promise 와 지금 끝났는지 */
    ready: whenReady,
    isReady() { return ready },
    maxAnisotropy,
    /* 실제로 그리는 백엔드: 'webgpu' | 'webgl2'(WebGPURenderer 가 내려간 경우) | 'webgl'(WebGLRenderer) */
    backend() { return legacy ? 'webgl' : !ready ? null : renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2' },
    /* 장면의 가로 범위가 다 보이는 화면 비율을 바꾼다(내용의 가로세로 비에 맞춘다) */
    setFitAspect(v) { if (v > 0 && v !== fitAspect) { fitAspect = v; resize(true) } },
    /* 카메라가 바라보는 점을 옮긴다. 카메라도 같은 만큼 옮겨 보는 방향과 거리는 그대로 둔다 */
    lookAt(target) {
      const next = new THREE.Vector3().fromArray(target)
      camera.position.add(next.clone().sub(controls.target))
      controls.target.copy(next)
      dirty = true
    },
    size() { return { W, H } },
    /* 카메라가 담을 범위를 정한다. reset 이면 보는 방향도 처음 값으로 되돌린다 */
    setFrame(spec, { reset = true } = {}) { frame = spec; applyFrame(reset) },
    /* 그린 뒤에 부를 함수(히트 테스트 좌표 맞춤 등) */
    onAfterRender(fn) { afterRender.push(fn); return () => { const i = afterRender.indexOf(fn); if (i >= 0) afterRender.splice(i, 1) } },
    /* 그리기를 맡을 함수. null 이면 무대가 직접 그린다 */
    setDriver(fn) { driver = fn || null; dirty = true },
    /* renderer.render 대신 부를 그리기 함수(후처리 등). null 이면 renderer.render */
    setRender(fn) { renderFn = fn || null; dirty = true },
    /* 지금 해상도 단계(PIXEL_STEPS 의 값) */
    pixelStep() { return PIXEL_STEPS[step] },
    dispose() {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      if (ro) ro.disconnect()
      controls.dispose()
      for (const p of panels.slice()) removePanel(p)
      renderer.dispose()
    },
  }
}
