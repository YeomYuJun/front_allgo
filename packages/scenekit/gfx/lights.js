// 빛 묶음: 반구광, 그림자를 만드는 방향광, 그림자만 그리는 바닥면.
// 그림자 맵은 touch() 가 불린 뒤 fit() 으로 범위를 다시 맞출 때만 다시 그린다(카메라만 움직일 때는 다시 그리지 않는다).

import * as THREE from 'three'
import { ShadowNodeMaterial, LightingModel } from 'three/webgpu'
import { float, diffuseColor } from 'three/tsl'

/*
 * 범위에 맞춘 방향광과 바닥면의 자리(순수 함수).
 * bounds: { min: [x, y, z], max: [x, y, z] }, floor: 누운 면이 있는 장면인가, opts: { dirStand, dirFloor([x, y, z], 빛이 오는 쪽), gap(바닥면을 범위 밖으로 미는 거리) }
 * 반환: { center, radius, sun(광원 자리), extent(그림자 카메라 반폭), near, far, ground: { position, rotation, size } }
 * 바닥면은 floor 면 범위 아래에 눕히고, 아니면 범위 뒤(-z)에 세운다
 */
export function shadowFit(bounds, floor, { dirStand, dirFloor, gap }) {
  const [x0, y0, z0] = bounds.min, [x1, y1, z1] = bounds.max
  const center = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
  const radius = Math.max(0.5, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2)
  const d = floor ? dirFloor : dirStand
  const len = Math.hypot(d[0], d[1], d[2]) || 1
  const sun = center.map((c, i) => c + (d[i] / len) * radius * 3)
  const ground = floor
    ? { position: [center[0], y0 - gap, center[2]], rotation: [-Math.PI / 2, 0, 0], size: radius * 8 }
    : { position: [center[0], center[1], z0 - gap], rotation: [0, 0, 0], size: radius * 8 }
  return { center, radius, sun, extent: radius * 1.35, near: radius * 0.5, far: radius * 6, ground }
}

/* 바닥면의 조명 모델: 방향광이 그림자로 가려진 만큼 알파를 올려 검게 덮는다. lightColor 에는 세기와 그림자가 곱해져 온다 */
class GroundModel extends LightingModel {
  constructor(sunIntensity) { super(); this.sunIntensity = sunIntensity; this.lit = float(1).toVar('groundLit') }
  direct({ lightColor }) { this.lit.mulAssign(lightColor.r.div(this.sunIntensity)) }
  finish({ context }) {
    diffuseColor.a.mulAssign(this.lit.clamp(0, 1).oneMinus())
    context.outgoingLight.rgb.assign(diffuseColor.rgb)
  }
}

/* 그림자만 그리는 바닥면 재질(색은 검정, 그림자 진하기 opacity) */
function groundMaterial(opacity, sunIntensity) {
  const m = new ShadowNodeMaterial({ color: 0x000000, opacity, transparent: true, depthWrite: false })
  m.setupLightingModel = () => new GroundModel(sunIntensity)
  return m
}

/*
 * renderer, scene 에 빛 묶음을 붙인다.
 * opts: { sky, groundColor(THREE.Color), hemi, sun(세기), shadowSize, shadowBias, normalBias, groundShadow(바닥면 그림자 진하기), gap, dirStand, dirFloor }
 * 반환: { hemi, sun, ground, touch(), dirty(), fit(bounds, { floor }), setDirection({ stand, floor }), dispose() }
 */
export function createLights(renderer, scene, opts) {
  // 빛 방향은 setDirection 으로 바꿀 수 있어 opts 를 복사해 둔다
  const cfg = { ...opts }
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const hemi = new THREE.HemisphereLight(opts.sky, opts.groundColor, opts.hemi)
  const sun = new THREE.DirectionalLight(0xffffff, opts.sun)
  sun.castShadow = true
  sun.shadow.mapSize.set(opts.shadowSize, opts.shadowSize)
  sun.shadow.bias = opts.shadowBias
  sun.shadow.normalBias = opts.normalBias
  sun.shadow.autoUpdate = false
  sun.shadow.needsUpdate = true
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), groundMaterial(opts.groundShadow, opts.sun))
  ground.receiveShadow = true
  ground.renderOrder = -10
  scene.add(hemi, sun, sun.target, ground)
  let isDirty = true

  return {
    hemi, sun, ground,
    /* 그림자를 드리우는 물체가 바뀌었다: 다음 fit 에서 그림자 맵을 다시 그린다 */
    touch() { isDirty = true },
    dirty() { return isDirty },
    /* bounds(THREE.Box3)에 광원, 그림자 카메라, 바닥면을 맞추고 그림자 맵을 다시 그리게 한다. 빈 범위면 아무것도 하지 않는다 */
    fit(bounds, { floor = false } = {}) {
      isDirty = false
      if (bounds.isEmpty()) return
      const f = shadowFit({ min: bounds.min.toArray(), max: bounds.max.toArray() }, floor, cfg)
      sun.position.fromArray(f.sun)
      sun.target.position.fromArray(f.center)
      sun.target.updateMatrixWorld()
      const cam = sun.shadow.camera
      cam.left = -f.extent; cam.right = f.extent; cam.top = f.extent; cam.bottom = -f.extent
      cam.near = f.near; cam.far = f.far
      cam.updateProjectionMatrix()
      ground.scale.set(f.ground.size, f.ground.size, 1)
      ground.rotation.set(...f.ground.rotation)
      ground.position.fromArray(f.ground.position)
      sun.shadow.needsUpdate = true
    },
    /* 빛이 오는 쪽([x, y, z])을 바꾼다. stand 는 선 면만 있는 장면, floor 는 누운 면이 있는 장면. 다음 fit 에서 반영한다 */
    setDirection({ stand, floor } = {}) {
      if (Array.isArray(stand)) cfg.dirStand = stand.slice()
      if (Array.isArray(floor)) cfg.dirFloor = floor.slice()
      isDirty = true
    },
    dispose() {
      scene.remove(hemi, sun, sun.target, ground)
      ground.geometry.dispose(); ground.material.dispose()
      sun.dispose()
    },
  }
}
