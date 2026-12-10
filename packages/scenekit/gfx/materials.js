// 역할별 재질: 글자 면, 슬래브, 상자 윗면과 옆면, 유리, 선, 발광. 색과 세기는 인자로 받는다.
// 글자 면은 밝기의 대부분을 발광(붙인 그림 자체)으로 내고 조명은 일부만 더한다. 그림자는 조명 몫만 어둡게 한다.
// 블룸 원천은 장면 패스의 GLOW 출력이다. 발광시키려는 재질만 이 출력에 쓴다(post.js 가 읽는다).

import * as THREE from 'three'
import { Line2NodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu'
import { attribute, texture, vec3, vec4, color, mrt, output, vertexColor } from 'three/tsl'

// 블룸 원천 MRT 출력의 이름
export const GLOW = 'glow'
// 같은 평면에 놓인 면의 깊이 당김 단계: 판 그림 < 상자 윗면 < 글자 사각형 순으로 앞에 그린다
export const OFFSET = { plate: -1, cap: -2, label: -3 }

/* 정점 속성 flash 만큼 color 발광을 더하는 노드. flash 가 없으면 null */
function flashNode(flash) {
  if (!flash) return null
  return color(flash.color).mul(attribute('flash', 'float').mul(flash.gain))
}

function offsetOf(level) {
  return level ? { polygonOffset: true, polygonOffsetFactor: level, polygonOffsetUnits: level } : {}
}

/*
 * 재질이 GLOW 출력에 node 를 쓰게 한다. 그리는 패스에 MRT 가 있을 때(post.js 의 장면 패스)만 붙이고,
 * MRT 가 없는 패스(renderer.render)에서는 붙이지 않는다. 붙이면 three 가 재질의 MRT 만으로 출력 구조를 만들어 색 출력이 빠지고 셰이더가 깨진다
 */
export function withGlow(m, node) {
  const glow = mrt({ [GLOW]: node })
  const setup = m.setup.bind(m)
  m.setup = (builder) => {
    m.mrtNode = builder.renderer && builder.renderer.getMRT() ? glow : null
    return setup(builder)
  }
  return m
}

/* 재질의 기본 불투명도(alpha)와 늘 투명하게 그릴지(glass)를 적는다 */
export function tagged(m, alpha = 1, glass = false) {
  m.userData.alpha = alpha
  m.userData.glass = glass
  if (glass || alpha < 1) { m.transparent = true; m.opacity = alpha }
  return m
}

/*
 * 글자 면: 그림 map 을 발광(emit 배)과 조명 몫(회색 lit)으로 같이 쓴다.
 * opts: { emit, lit, roughness = 0.62, offset(OFFSET 값), transparent, double, depthWrite, alpha = 1, glass = false, flash({ color, gain }) }
 * flash 가 있으면 정점 속성 flash 만큼 발광을 더한다
 */
export function textSurfaceMaterial(map, opts) {
  const { emit, lit, roughness = 0.62, offset, transparent = false, double = false, depthWrite = true, alpha = 1, glass = false, flash } = opts
  const m = new MeshStandardNodeMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: emit,
    color: new THREE.Color(lit, lit, lit), roughness, metalness: 0,
    transparent, depthWrite, side: double ? THREE.DoubleSide : THREE.FrontSide, ...offsetOf(offset),
  })
  const f = flashNode(flash)
  if (f) m.emissiveNode = texture(map).rgb.mul(emit).add(f)
  return tagged(m, alpha, glass)
}

/* 무광 입체(슬래브 등). color: THREE.Color */
export function matteMaterial({ color: c, roughness = 0.8 }) {
  return tagged(new MeshStandardNodeMaterial({ color: c, roughness, metalness: 0 }))
}

/*
 * 상자 옆면: 색은 정점 색. glow({ color, intensity, share })는 늘 내는 발광이고 그중 share(기본 1) 몫만 GLOW 출력에 써서 블룸으로 번진다.
 * flash 는 값이 바뀐 칸의 발광이고 전부 GLOW 출력에 쓴다. glass 면 alpha 의 반투명이다(깊이는 쓴다).
 * tint 가 0 보다 크면 정점 색 x tint 만큼 발광해 어두운 채움 색의 옆면도 그 색으로 보인다(GLOW 출력에는 쓰지 않는다)
 */
export function wallMaterial({ roughness = 0.55, glow = null, flash = null, alpha = 1, glass = false, tint = 0 }) {
  const m = new MeshStandardNodeMaterial({ vertexColors: true, roughness, metalness: 0 })
  const base = glow ? glow.color.clone().multiplyScalar(glow.intensity) : new THREE.Color(0, 0, 0)
  const share = glow && glow.share !== undefined ? glow.share : 1
  let e = vec3(base.r, base.g, base.b)
  let g = vec3(base.r * share, base.g * share, base.b * share)
  const f = flashNode(flash)
  if (f) { e = e.add(f); g = g.add(f) }
  m.emissiveNode = tint > 0 ? e.add(vertexColor().rgb.mul(tint)) : e
  withGlow(m, vec4(g, 1))
  return tagged(m, alpha, glass)
}

/* 굵은 선(굵기 px, 정점 색). 1 을 넘는 정점 색의 몫만 GLOW 출력에 써서 블룸으로 번진다 */
export function lineMaterial({ width = 2 } = {}) {
  const m = new Line2NodeMaterial({ vertexColors: true, linewidth: width, transparent: true, depthWrite: false })
  withGlow(m, vec4(output.rgb.sub(1).max(0), output.a))
  return tagged(m, 1, true)
}

/*
 * 재질 하나를 불투명도 op 로 그릴 때의 상태(순수 함수).
 * alpha: 재질의 기본 불투명도, glass: 늘 투명, depthWrite: 재질이 원래 깊이를 쓰는지.
 * 불투명도가 1 보다 낮으면 투명하게 그린다. 깊이는 재질이 원래 쓰고 판이 흐려지지 않았을 때(op 가 1)만 쓴다.
 * 흐려진 판의 면이 뒤의 판을 가리지 않게 하고, 유리(반투명이 기본인 재질)는 깊이를 써서 뒤의 상자 윗면이 그 위에 겹쳐 그려지지 않게 한다
 */
export function fadeState({ alpha = 1, glass = false, depthWrite = true }, op) {
  const opacity = alpha * op
  return { opacity, transparent: glass || opacity < 0.999, depthWrite: depthWrite && op >= 0.999 }
}

/*
 * 메시들의 불투명도를 op 로 맞춘다. userData.caster 인 메시는 op >= shadowMin 일 때만 그림자를 드리우고,
 * userData.ink 인 메시(글자를 싣는 면)는 op >= inkMin 일 때만 보인다
 */
export function fadeMeshes(meshes, op, { shadowMin = 0.9, inkMin = 0.1 } = {}) {
  for (const mesh of meshes) {
    if (!mesh) continue
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m.userData.depthWrite === undefined) m.userData.depthWrite = m.depthWrite
      const s = fadeState({ alpha: m.userData.alpha ?? 1, glass: !!m.userData.glass, depthWrite: m.userData.depthWrite }, op)
      m.opacity = s.opacity
      if (m.transparent !== s.transparent || m.depthWrite !== s.depthWrite) { m.transparent = s.transparent; m.depthWrite = s.depthWrite; m.needsUpdate = true }
    }
    if (mesh.userData.caster) mesh.castShadow = op >= shadowMin
    if (mesh.userData.ink) mesh.visible = op >= inkMin
  }
}
