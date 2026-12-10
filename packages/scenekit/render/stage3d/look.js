// 무대를 그리는 방식: 광원, 그림자, 톤 매핑, 블룸, 바닥면과 판, 떠오른 면, 옆면, 선의 재질, 판 바탕 칠하기.
// 판 보기(plateView.js)는 재질을 여기서 받아 쓰고, 무대(stage.js)에는 attach 로 붙인다.
// 글자가 있는 면(판 윗면, 떠오른 윗면)은 밝기의 대부분을 발광(판 그림 자체)으로 내고 조명은 일부만 더한다. 그림자는 조명 몫만 어둡게 한다.

import * as THREE from 'three'
import { Line2NodeMaterial, MeshStandardNodeMaterial, ShadowNodeMaterial, LightingModel, PostProcessing } from 'three/webgpu'
import { pass, float, diffuseColor, attribute, texture, vec3, vec4, color, mrt, output } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { bg, fg, line2, stColor, accent } from '../theme.js'
import { cssRgba } from '../color.js'
import { LOOK_KEYS } from './plateGeometry.js'

// 판 바탕: 바탕색에 글자색을 섞는 비율(그림자가 보이게 바탕보다 조금 밝다), 층 판의 불투명도
const PLATE_TINT = 0.075
const BACKDROP_SHEET = 0.92
// 판 슬래브의 두께(px)
export const SLAB_PX = 7
// 글자가 있는 면: 발광 세기(판 그림 x 이 값)와 조명을 받는 몫(판 그림 x 이 회색)
const TEXT_EMIT = 0.72, TEXT_LIT = 0.36
const PLATE_EMIT = 0.5, PLATE_LIT = 0.62
// 광원 세기
const HEMI = 1.1, SUN = 2.3
// 광원 방향(빛이 오는 쪽): 선 판만 있는 장면과 누운 판이 있는 장면
const SUN_STAND = new THREE.Vector3(-0.45, 0.65, 1).normalize()
const SUN_FLOOR = new THREE.Vector3(-0.42, 1, 0.5).normalize()
// 그림자 맵 한 변, 바닥면 그림자의 진하기, 바닥면을 판 뒤(아래)로 미는 거리(px)
const SHADOW_SIZE = 2048
const GROUND_SHADOW = 0.42
const GROUND_GAP_PX = 46
// 블룸: 세기와 반경. 원천은 장면 패스의 glow 출력이다(발광시키려는 면만 쓴다). 글자가 있는 면은 쓰지 않아 번짐이 글자를 덮지 않는다
const BLOOM = { strength: 0.9, radius: 0.12 }
// 이 불투명도보다 흐린 판은 판 그림, 떠오른 면, 선을 숨기고 슬래브만 남긴다(앞에 놓인 층의 글자가 겹쳐 비치지 않게)
const INK_MIN = 0.1
// tag 별 옆면 발광: 색 이름과 세기
const WALL_GLOW = { active: ['active', 1.25], path: ['path', 1.6] }
// active 윗면의 발광 배수. 흰 칸이 블룸 문턱을 넘지 않게 낮춰 글자가 번지지 않게 한다
const ACTIVE_TOP = 0.9
// 값이 바뀐 칸(노드의 flash, 1 에서 줄어든다)의 발광: 옆면과 윗면에 강조색 x flash x 이 값을 더한다
const FLASH_WALL = 1.8, FLASH_TOP = 0.35
// candidate, compare 의 투명도: 윗면과 옆면
const GLASS_TOP = 0.86, GLASS_WALL = 0.42

const TO_LINEAR = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))

function colorOf(css, fallback = '#ffffff') {
  const c = cssRgba(css) || cssRgba(fallback)
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace)
}

function mixCss(a, b, t) {
  const x = cssRgba(a) || [0.06, 0.08, 0.11, 1], y = cssRgba(b) || [0.86, 0.89, 0.92, 1]
  return [0, 1, 2].map((i) => x[i] * (1 - t) + y[i] * t)
}

/* three 의 ACESFilmicToneMapping(노출 1)과 같은 계산. 선형 rgb -> 선형 rgb */
function aces(c) {
  const IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]]
  const OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]]
  const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
  const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081)
  return mul(OUT, mul(IN, c.map((x) => x / 0.6)).map(fit)).map((x) => Math.max(0, Math.min(1, x)))
}

/* 톤 매핑을 거친 뒤 css 색이 되는 선형 색 */
function preToneMapped(css) {
  const c = cssRgba(css) || [0.063, 0.082, 0.114, 1]
  const want = c.slice(0, 3).map(TO_LINEAR)
  let v = want.slice()
  for (let k = 0; k < 24; k++) {
    const got = aces(v)
    v = v.map((x, i) => (got[i] > 1e-6 ? x * Math.min(4, Math.max(0.25, want[i] / got[i])) : x + 1e-3))
  }
  return new THREE.Color(v[0], v[1], v[2])
}

/* 판 그림을 발광과 조명 몫으로 같이 쓰는 재질 */
function textSurface(map, emit, lit, extra = {}) {
  return new MeshStandardNodeMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: emit,
    color: new THREE.Color(lit, lit, lit), roughness: 0.62, metalness: 0, ...extra,
  })
}

/* 정점 속성 flash 만큼 강조색 발광을 더하는 노드 */
function flashGlow(gain) {
  return color(colorOf(accent())).mul(attribute('flash', 'float').mul(gain))
}

/* 바닥면의 조명 모델: 방향광이 그림자로 가려진 만큼 알파를 올려 검게 덮는다. 빛의 세기는 lightColor 에 그림자가 곱해져 온다 */
class GroundModel extends LightingModel {
  constructor() { super(); this.lit = float(1).toVar('groundLit') }
  direct({ lightColor }) { this.lit.mulAssign(lightColor.r.div(SUN)) }
  finish({ context }) {
    diffuseColor.a.mulAssign(this.lit.clamp(0, 1).oneMinus())
    context.outgoingLight.rgb.assign(diffuseColor.rgb)
  }
}

/* 그림자만 그리는 바닥면 재질(색은 검정, 그림자 진하기 opacity) */
function groundMaterial(opacity) {
  const m = new ShadowNodeMaterial({ color: 0x000000, opacity, transparent: true, depthWrite: false })
  m.setupLightingModel = () => new GroundModel()
  return m
}

/* 재질의 기본 불투명도(alpha)와 늘 투명하게 그릴지(glass)를 적는다 */
function tagged(m, alpha = 1, glass = false) {
  m.userData.alpha = alpha
  m.userData.glass = glass
  if (glass || alpha < 1) { m.transparent = true; m.opacity = alpha }
  return m
}

/* 반환: 재질 생성 함수, 판 바탕 칠하기, 지우는 색, 무대에 붙이기(attach) */
export function createLook() {
  let stage = null, post = null, sun = null, hemi = null, ground = null
  let shadowDirty = true
  const bounds = new THREE.Box3()
  const sphere = new THREE.Sphere()

  /* 그리기 직전: 그림자가 더러우면 판들의 범위에 광원, 그림자 카메라, 바닥면을 맞추고 그림자 맵을 다시 그리게 한다 */
  function prepare() {
    if (!shadowDirty) return
    shadowDirty = false
    bounds.makeEmpty()
    let floor = false
    for (const o of stage.scene.children) {
      if (!o.userData.plate || !o.visible) continue
      bounds.expandByObject(o)
      if (o.rotation.x < -Math.PI / 4) floor = true
    }
    if (bounds.isEmpty()) return
    bounds.getBoundingSphere(sphere)
    const r = Math.max(0.5, sphere.radius)
    const c = sphere.center
    const dir = floor ? SUN_FLOOR : SUN_STAND
    sun.position.copy(c).addScaledVector(dir, r * 3)
    sun.target.position.copy(c)
    sun.target.updateMatrixWorld()
    const cam = sun.shadow.camera
    const ext = r * 1.35
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext
    cam.near = r * 0.5; cam.far = r * 6
    cam.updateProjectionMatrix()
    // 바닥면: 선 판이면 가장 뒤의 판 뒤에, 누운 판이 있으면 가장 아래 판 아래에 둔다
    const gap = GROUND_GAP_PX * 0.01
    const size = r * 8
    ground.scale.set(size, size, 1)
    if (floor) { ground.rotation.set(-Math.PI / 2, 0, 0); ground.position.set(c.x, bounds.min.y - gap, c.z) }
    else { ground.rotation.set(0, 0, 0); ground.position.set(c.x, c.y, bounds.min.z - gap) }
    sun.shadow.needsUpdate = true
  }

  return {
    /* 판 그림을 붙인 판 윗면의 재질. 판 슬래브의 윗면과 같은 자리에 놓여 깊이를 당긴다 */
    plateMaterial(texture) {
      return tagged(textSurface(texture, PLATE_EMIT, PLATE_LIT, {
        transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      }), 1, true)
    },

    /* 판 슬래브(두께)의 재질 */
    slabMaterial() {
      const [r, g, b] = mixCss(bg(), fg(), PLATE_TINT * 1.6)
      return tagged(new MeshStandardNodeMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), roughness: 0.8, metalness: 0 }))
    },

    /* 상자 윗면의 재질 배열(LOOK_KEYS 순서) */
    capMaterials(map) {
      return LOOK_KEYS.map((key) => {
        const emit = TEXT_EMIT * (key === 'done' ? 0.92 : key === 'active' ? ACTIVE_TOP : 1)
        const m = key === 'done' ? textSurface(map, emit, TEXT_LIT * 0.8, { roughness: 1 })
          : key === 'active' ? textSurface(map, emit, TEXT_LIT * ACTIVE_TOP)
            : key === 'glass' ? textSurface(map, emit, TEXT_LIT, { depthWrite: false })
              : textSurface(map, emit, TEXT_LIT)
        m.emissiveNode = texture(map).rgb.mul(emit).add(flashGlow(FLASH_TOP))
        return key === 'glass' ? tagged(m, GLASS_TOP, true) : tagged(m)
      })
    },

    /* 글자와 원을 붙인 평면 사각형의 재질. 같은 높이의 윗면보다 앞에 그려지게 깊이를 당긴다 */
    labelMaterial(texture) {
      return tagged(textSurface(texture, TEXT_EMIT, TEXT_LIT, {
        transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }), 1, true)
    },

    /* 옆면의 재질 배열(LOOK_KEYS 순서). 색은 정점 색으로 받는다 */
    wallMaterials() {
      return LOOK_KEYS.map((key) => {
        const m = new MeshStandardNodeMaterial({ vertexColors: true, roughness: key === 'done' ? 1 : 0.55, metalness: 0 })
        const glow = WALL_GLOW[key]
        const base = glow ? colorOf(stColor(glow[0])).multiplyScalar(glow[1]) : new THREE.Color(0, 0, 0)
        m.emissiveNode = vec3(base.r, base.g, base.b).add(flashGlow(FLASH_WALL))
        m.mrtNode = mrt({ glow: vec4(m.emissiveNode, 1) })
        if (key === 'glass') { m.depthWrite = false; return tagged(m, GLASS_WALL, true) }
        return tagged(m)
      })
    },

    /* 선의 재질(굵기 px). 화면 해상도는 렌더러의 viewport 에서 읽는다. 1 을 넘는 정점 색은 블룸으로 번진다 */
    lineMaterial() {
      const m = new Line2NodeMaterial({ vertexColors: true, linewidth: 2, transparent: true, depthWrite: false })
      // 1 을 넘는 몫(테두리 선의 밝기 배수)만 블룸 원천으로 쓴다
      m.mrtNode = mrt({ glow: vec4(output.rgb.sub(1).max(0), output.a) })
      return tagged(m, 1, true)
    },

    /*
     * 메시들의 불투명도를 op 로 맞춘다. 재질의 기본 불투명도에 곱하고, 1 보다 낮으면 투명하게, 깊이를 쓰지 않고 그린다.
     * 흐린 판(op < 0.9)은 그림자를 드리우지 않고, op < INK_MIN 이면 글자를 싣는 메시(userData.ink)를 숨긴다
     */
    fade(meshes, op) {
      for (const mesh of meshes) {
        if (!mesh) continue
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const a = (m.userData.alpha ?? 1) * op
          m.opacity = a
          const tr = !!m.userData.glass || a < 0.999
          // 흐려진 면은 깊이를 쓰지 않는다. 쓰면 거의 보이지 않는 면이 뒤에 그려지는 판을 가린다
          if (m.userData.depthWrite === undefined) m.userData.depthWrite = m.depthWrite
          const dw = m.userData.depthWrite && a >= 0.999
          if (m.transparent !== tr || m.depthWrite !== dw) { m.transparent = tr; m.depthWrite = dw; m.needsUpdate = true }
        }
        if (mesh.userData.caster) mesh.castShadow = op >= 0.9
        if (mesh.userData.ink) mesh.visible = op >= INK_MIN
      }
    },

    /* 도형이나 판의 자리가 바뀌었다: 다음 그리기에서 그림자 맵을 다시 그린다 */
    touch() { shadowDirty = true },

    /*
     * 무대를 불투명하게 지울 색: el 에서 위로 올라가며 처음 만나는 불투명 배경색(없으면 테마의 --bg)이 톤 매핑 뒤 그대로 나오는 선형 색.
     * 반투명 판은 이 색 위에 섞인다(WebGPURenderer 는 선형 공간에서 섞은 뒤 sRGB 로 바꾸므로 투명한 캔버스에서는 반투명 면이 밝아진다)
     */
    clearColor(el) {
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/.exec(getComputedStyle(e).backgroundColor || '')
        if (!m) continue
        const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
        if (a >= 0.99) return preToneMapped(`rgb(${m[1]}, ${m[2]}, ${m[3]})`)
      }
      return preToneMapped(bg())
    },

    /* 판 그림의 바탕과 테두리를 칠한다. sheet 이면 층 판이다 */
    paintBackdrop(ctx, w, h, sheet) {
      const [r, g, b] = mixCss(bg(), fg(), PLATE_TINT).map((v) => Math.round(v * 255))
      ctx.fillStyle = `rgba(${r},${g},${b},${sheet ? BACKDROP_SHEET : 1})`
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = line2()
      ctx.lineWidth = 1
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1)
    },

    /*
     * 무대에 광원, 바닥면, 그림자, 톤 매핑(ACES), 블룸을 붙인다. 블룸은 장면 패스의 glow 출력(옆면 발광, 테두리 선의 1 을 넘는 몫)에서만 번진다.
     * WebGPURenderer 일 때만 후처리를 붙인다. WebGLRenderer(backend 'webgl')이면 광원과 그림자만 붙인다
     */
    attach(s) {
      stage = s
      const { renderer, scene, camera } = stage
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1

      hemi = new THREE.HemisphereLight(colorOf('#f2f5ff'), colorOf('#5d6a80'), HEMI)
      sun = new THREE.DirectionalLight(0xffffff, SUN)
      sun.castShadow = true
      sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE)
      sun.shadow.bias = -0.0004
      sun.shadow.normalBias = 0.012
      sun.shadow.autoUpdate = false
      sun.shadow.needsUpdate = true
      ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), groundMaterial(GROUND_SHADOW))
      ground.receiveShadow = true
      ground.renderOrder = -10
      scene.add(hemi, sun, sun.target, ground)

      if (renderer.isWebGPURenderer) {
        post = new PostProcessing(renderer)
        const scenePass = pass(scene, camera)
        scenePass.setMRT(mrt({ output, glow: vec4(0, 0, 0, 0) }))
        post.outputNode = scenePass.getTextureNode('output').add(bloom(scenePass.getTextureNode('glow'), BLOOM.strength, BLOOM.radius, 0))
        stage.setRender(() => { prepare(); post.render() })
      } else stage.setRender(() => { prepare(); renderer.render(scene, camera) })
      shadowDirty = true
    },

    /* 무대에서 뗀다 */
    detach() {
      if (!stage) return
      stage.setRender(null)
      stage.scene.remove(hemi, sun, sun.target, ground)
      ground.geometry.dispose(); ground.material.dispose()
      sun.dispose()
      if (post) post.dispose()
      stage = null; post = null
    },
  }
}
