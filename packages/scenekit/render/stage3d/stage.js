// 무대(stage): gfx 의 엔진과 궤도 카메라를 묶고, 면을 붙인 평면(패널)을 놓는 기능을 더한다.
// 패널의 위치와 불투명도는 목표값으로 주고 무대가 매 프레임 다가가게 한다. 바뀐 것이 있을 때만 그린다.

import * as THREE from 'three'
import { createEngine } from '../../gfx/engine.js'
import { createOrbitCamera } from '../../gfx/camera.js'
import { approach, uvToPx } from './layout3d.js'

const EPS = 1e-3

/*
 * canvas: 그릴 캔버스(호스트 요소의 크기를 따른다). opts: { fov, fitAspect, distance, yaw, pitch, target, maxAzimuth, maxPolar, reducedMotion, backend }
 * 카메라 인자는 gfx/camera.js, backend 는 gfx/engine.js 를 따른다. reducedMotion 이면 패널을 보간 없이 바로 옮긴다.
 */
export function createStage(canvas, opts = {}) {
  const engine = createEngine(canvas, { backend: opts.backend })
  const view = createOrbitCamera(engine, opts)
  const { renderer, scene } = engine
  const { camera, controls } = view
  const panels = []
  const raycaster = new THREE.Raycaster()
  const reduced = !!opts.reducedMotion

  /*
   * 패널을 더한다. texture: 붙일 텍스처, width/height: 장면 단위 크기, flipV: 텍스처의 위아래를 뒤집어 붙일지.
   * 반환 패널: { mesh, width, height, data, setTarget({ position, rotation, opacity }, immediate) }
   */
  function addPanel({ texture, width, height, flipV = false, data = null }) {
    if (texture.anisotropy !== undefined) texture.anisotropy = Math.min(8, engine.maxAnisotropy())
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
        engine.invalidate()
      },
    }
    mesh.userData.panel = panel
    panels.push(panel)
    engine.invalidate()
    return panel
  }

  function removePanel(panel) {
    const i = panels.indexOf(panel)
    if (i < 0) return
    panels.splice(i, 1)
    scene.remove(panel.mesh)
    panel.mesh.geometry.dispose()
    panel.mesh.material.dispose()
    engine.invalidate()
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

  // 카메라 갱신(createOrbitCamera 가 먼저 등록했다) 다음에 패널을 움직인다
  engine.onUpdate((dt) => advance(dt))
  engine.resize()

  return {
    canvas, renderer, scene, camera, controls, panels, engine,
    addPanel, removePanel, pick,
    renderNow: engine.renderNow,
    invalidate: engine.invalidate,
    ready: engine.ready,
    isReady: engine.isReady,
    maxAnisotropy: engine.maxAnisotropy,
    backend: engine.backend,
    setFitAspect: view.setFitAspect,
    lookAt: view.lookAt,
    size: engine.size,
    /* 카메라가 담을 범위를 정한다(gfx/camera.js 의 fit) */
    setFrame: view.fit,
    onAfterRender: engine.onAfterRender,
    setDriver: engine.setDriver,
    setRender: engine.setRender,
    pixelStep: engine.pixelStep,
    dispose() {
      for (const p of panels.slice()) removePanel(p)
      view.dispose()
      engine.dispose()
    },
  }
}
