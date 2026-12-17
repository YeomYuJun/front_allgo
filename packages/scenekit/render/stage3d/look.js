// 무대를 그리는 방식: 테마 색과 세기를 읽어 gfx 의 빛(lights.js), 후처리(post.js), 재질(materials.js)에 넘긴다.
// 판 보기(plateView.js)는 재질을 여기서 받아 쓰고, 무대(stage.js)에는 attach 로 붙인다. 판 바탕 칠하기와 지우는 색도 여기서 정한다.

import * as THREE from 'three'
import { createLights } from '../../gfx/lights.js'
import { createPost, preToneMapped } from '../../gfx/post.js'
import { OFFSET, textSurfaceMaterial, matteMaterial, wallMaterial, lineMaterial as gfxLineMaterial, fadeMeshes } from '../../gfx/materials.js'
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
// 빛: 세기, 방향(빛이 오는 쪽. 선 판만 있는 장면과 누운 판이 있는 장면), 그림자 맵, 바닥면
const LIGHTS = {
  hemi: 1.1, sun: 2.3,
  dirStand: [-0.45, 0.65, 1], dirFloor: [-0.42, 1, 0.5],
  shadowSize: 2048, shadowBias: -0.0004, normalBias: 0.012,
  groundShadow: 0.42, gap: 0.46,
}
const SKY = '#f2f5ff', GROUND = '#5d6a80'
// 블룸: 세기와 반경. 원천은 발광시키려는 면만 쓰는 glow 출력이라 글자가 있는 면은 번지지 않는다
const BLOOM = { strength: 0.9, radius: 0.12 }
// 이 불투명도보다 흐린 판은 판 그림, 떠오른 면, 선을 숨기고 슬래브만 남긴다(앞에 놓인 층의 글자가 겹쳐 비치지 않게)
const INK_MIN = 0.1
// tag 별 옆면 발광: 색 이름과 세기
const WALL_GLOW = { active: ['active', 1.25], path: ['path', 1.6] }
// 옆면이 늘 내는 발광 중 블룸 원천으로 쓰는 몫. 상자가 화면에 크게 잡혀도 번짐이 옆 칸 글자를 덮지 않게 낮춘다
const GLOW_SHARE = 0.3
// active 윗면의 발광 배수
const ACTIVE_TOP = 0.9
// 값이 바뀐 칸(노드의 flash, 1 에서 줄어든다)의 발광: 옆면과 윗면에 강조색 x flash x 이 값을 더한다
const FLASH_WALL = 1.8, FLASH_TOP = 0.35
// candidate, compare 의 투명도: 윗면과 옆면. 옆면이 보여야 떠오른 윗면이 어느 칸의 것인지 읽힌다
const GLASS_TOP = 0.92, GLASS_WALL = 0.72
// candidate, compare 옆면의 발광(채움 색 x 이 값). 채움이 어두워도 옆면이 tag 색 유리로 보여 윗면이 어느 칸에 서 있는지 읽힌다
const GLASS_TINT = 6

const TO_LINEAR = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))

function colorOf(css, fallback = '#ffffff') {
  const c = cssRgba(css) || cssRgba(fallback)
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace)
}

function mixCss(a, b, t) {
  const x = cssRgba(a) || [0.06, 0.08, 0.11, 1], y = cssRgba(b) || [0.86, 0.89, 0.92, 1]
  return [0, 1, 2].map((i) => x[i] * (1 - t) + y[i] * t)
}

/* 반환: 재질 생성 함수, 판 바탕 칠하기, 지우는 색, 무대에 붙이기(attach) */
export function createLook() {
  let stage = null, lights = null, post = null
  const bounds = new THREE.Box3()

  /* 그리기 직전: 그림자가 더러우면 판 그룹(userData.plate)의 범위에 빛을 맞춘다. 45도 넘게 누운 판이 있으면 누운 장면이다 */
  function prepare() {
    if (!lights.dirty()) return
    bounds.makeEmpty()
    let floor = false
    for (const o of stage.scene.children) {
      if (!o.userData.plate || !o.visible) continue
      bounds.expandByObject(o)
      if (o.rotation.x < -Math.PI / 4) floor = true
    }
    lights.fit(bounds, { floor })
  }

  const flash = () => ({ color: colorOf(accent()), gain: 0 })

  return {
    /* 판 그림을 붙인 판 윗면의 재질. 판 슬래브의 윗면과 같은 자리에 놓여 깊이를 당긴다 */
    plateMaterial(texture) {
      return textSurfaceMaterial(texture, { emit: PLATE_EMIT, lit: PLATE_LIT, offset: OFFSET.plate, transparent: true, double: true, depthWrite: false, glass: true })
    },

    /* 판 슬래브(두께)의 재질 */
    slabMaterial() {
      const [r, g, b] = mixCss(bg(), fg(), PLATE_TINT * 1.6)
      return matteMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace) })
    },

    /* 상자 윗면의 재질 배열(LOOK_KEYS 순서). 판 그림보다 깊이를 더 당겨 높이 0 에서도 판 그림 앞에 그린다 */
    capMaterials(map) {
      return LOOK_KEYS.map((key) => {
        const emit = TEXT_EMIT * (key === 'done' ? 0.92 : key === 'active' ? ACTIVE_TOP : 1)
        const lit = TEXT_LIT * (key === 'done' ? 0.8 : key === 'active' ? ACTIVE_TOP : 1)
        const f = { ...flash(), gain: FLASH_TOP }
        if (key === 'glass') return textSurfaceMaterial(map, { emit, lit, offset: OFFSET.cap, alpha: GLASS_TOP, glass: true, flash: f })
        return textSurfaceMaterial(map, { emit, lit, roughness: key === 'done' ? 1 : 0.62, offset: OFFSET.cap, flash: f })
      })
    },

    /* 글자와 원을 붙인 평면 사각형의 재질. 같은 높이의 윗면보다 앞에 그려지게 깊이를 당긴다 */
    labelMaterial(texture) {
      return textSurfaceMaterial(texture, { emit: TEXT_EMIT, lit: TEXT_LIT, offset: OFFSET.label, transparent: true, double: true, depthWrite: false, glass: true })
    },

    /* 옆면의 재질 배열(LOOK_KEYS 순서). 색은 정점 색으로 받는다 */
    wallMaterials() {
      return LOOK_KEYS.map((key) => {
        const glow = WALL_GLOW[key] ? { color: colorOf(stColor(WALL_GLOW[key][0])), intensity: WALL_GLOW[key][1], share: GLOW_SHARE } : null
        const f = { ...flash(), gain: FLASH_WALL }
        if (key === 'glass') return wallMaterial({ glow, flash: f, alpha: GLASS_WALL, glass: true, tint: GLASS_TINT })
        return wallMaterial({ roughness: key === 'done' ? 1 : 0.55, glow, flash: f })
      })
    },

    /* 선의 재질(굵기 2px). 1 을 넘는 정점 색은 블룸으로 번진다 */
    lineMaterial() { return gfxLineMaterial({ width: 2 }) },

    /* 메시들의 불투명도를 op 로 맞춘다(gfx/materials.js 의 fadeMeshes). op < INK_MIN 이면 글자를 싣는 메시를 숨긴다 */
    fade(meshes, op) { fadeMeshes(meshes, op, { inkMin: INK_MIN }) },

    /* fade 와 같은 기준을 gfx 모듈(surfaces.js 의 createSurface)에 넘길 때 쓰는 값 */
    fadeOptions() { return { inkMin: INK_MIN } },

    /* 도형이나 판의 자리가 바뀌었다: 다음 그리기에서 그림자 맵을 다시 그린다 */
    touch() { if (lights) lights.touch() },

    /*
     * 무대를 불투명하게 지울 색: el 에서 위로 올라가며 처음 만나는 불투명 배경색(없으면 테마의 --panel)이 톤 매핑 뒤 그대로 나오는 선형 색.
     * 반투명 판은 이 색 위에 섞인다(WebGPURenderer 는 선형 공간에서 섞은 뒤 sRGB 로 바꾸므로 투명한 캔버스에서는 반투명 면이 밝아진다)
     */
    clearColor(el) {
      let css = bg()
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/.exec(getComputedStyle(e).backgroundColor || '')
        if (!m) continue
        const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
        if (a >= 0.99) { css = `rgb(${m[1]}, ${m[2]}, ${m[3]})`; break }
      }
      const c = cssRgba(css) || [0.047, 0.086, 0.094, 1]
      const v = preToneMapped(c.slice(0, 3).map(TO_LINEAR))
      return new THREE.Color(v[0], v[1], v[2])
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

    /* 무대에 빛, 바닥면, 그림자, 톤 매핑(ACES), 블룸을 붙인다 */
    attach(s) {
      stage = s
      const { renderer, scene, camera } = stage
      lights = createLights(renderer, scene, { ...LIGHTS, sky: colorOf(SKY), groundColor: colorOf(GROUND) })
      post = createPost(renderer, scene, camera, { exposure: 1, ...BLOOM })
      stage.setRender(() => { prepare(); post.render() })
    },

    /* 무대에서 뗀다 */
    detach() {
      if (!stage) return
      stage.setRender(null)
      lights.dispose()
      post.dispose()
      stage = null; lights = null; post = null
    },
  }
}
