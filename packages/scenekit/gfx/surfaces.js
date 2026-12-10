// 면: 그림을 붙인 판(그림 면 + 두께 있는 슬래브)과 그 그림의 원천(2차원 캔버스, DOM 요소).
// 판의 자리, 눕힘, 불투명도를 맡는다. 그림을 언제 다시 그릴지(서명 비교)는 부르는 쪽이 정한다.

import * as THREE from 'three'
import { fadeMeshes } from './materials.js'

/*
 * 그림의 해상도(순수 함수). 논리 크기 w x h 에 pixelRatio 를 곱하되 한 변이 max 를 넘지 않게 줄이고 1 아래로는 내리지 않는다.
 * 반환: { pr, width, height }(캔버스 px)
 */
export function pictureScale(w, h, { pixelRatio = 2, max = 4096 } = {}) {
  const pr = Math.max(1, Math.min(pixelRatio, max / Math.max(w, h, 1)))
  return { pr, width: Math.max(1, Math.round(w * pr)), height: Math.max(1, Math.round(h * pr)) }
}

/*
 * 판의 자세(순수 함수). x, y: 판 가운데의 세계 좌표, offset: 판의 법선 방향 벌림.
 * lay(0..1)는 x 축으로 눕힌 비율(1 이면 바닥에 눕는다). lay 가 없으면 up 이면 1, 아니면 0.
 * 반환: { rotationX, position: [x, y, z] }
 */
export function poseOf({ x, y, offset = 0, up = false, lay }) {
  const a = (typeof lay === 'number' ? lay : up ? 1 : 0) * (Math.PI / 2)
  return { rotationX: -a, position: [x, y + offset * Math.sin(a), offset * Math.cos(a)] }
}

/* uv 배열(u, v 반복)의 v 를 뒤집은 새 배열(순수 함수). 위쪽 줄부터 올라오는 그림(DOM 요소)을 붙일 때 쓴다 */
export function flipV(uv) {
  const out = Array.from(uv)
  for (let i = 1; i < out.length; i += 2) out[i] = 1 - out[i]
  return out
}

/* 너비 width, 높이 height 의 평면 도형. flipY 면 v 를 뒤집는다 */
export function faceGeometry(width, height, { flipY = false } = {}) {
  const g = new THREE.PlaneGeometry(width, height)
  if (flipY) {
    const uv = g.attributes.uv
    uv.array.set(flipV(uv.array))
    uv.needsUpdate = true
  }
  return g
}

/* ctx 의 fillText 가 같은 색 외곽선(폭 width px)을 한 번 더 그리게 한다. 화면에서 작게 보이는 글자의 획이 흐려지지 않게 한다 */
function boldText(ctx, width) {
  const fill = ctx.fillText.bind(ctx)
  ctx.fillText = (text, x, y, maxWidth) => {
    fill(text, x, y, maxWidth)
    ctx.save()
    ctx.strokeStyle = ctx.fillStyle
    ctx.lineWidth = width
    ctx.lineJoin = 'round'
    ctx.setLineDash([])
    if (maxWidth === undefined) ctx.strokeText(text, x, y)
    else ctx.strokeText(text, x, y, maxWidth)
    ctx.restore()
  }
  return ctx
}

/*
 * 2차원 캔버스 그림 한 장. 논리 크기 w x h, opts: { pixelRatio, max, anisotropy, bold(글자 외곽선 폭 px, 0 이면 없음) }.
 * 반환: { canvas, ctx, texture, pr, w, h, draw(fn), dispose() }.
 * draw(fn) 은 변환을 논리 px 로 맞추고 지운 뒤 fn(ctx, w, h) 를 부르고 텍스처를 다시 올리게 한다
 */
export function canvasPicture(w, h, { pixelRatio = 2, max = 4096, anisotropy = 1, bold = 0 } = {}) {
  const s = pictureScale(w, h, { pixelRatio, max })
  const canvas = document.createElement('canvas')
  canvas.width = s.width
  canvas.height = s.height
  const raw = canvas.getContext('2d')
  const ctx = bold > 0 ? boldText(raw, bold) : raw
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = anisotropy
  return {
    canvas, ctx, texture, pr: s.pr, w, h,
    draw(fn) {
      ctx.setTransform(s.pr, 0, 0, s.pr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      fn(ctx, w, h)
      texture.needsUpdate = true
    },
    dispose() { texture.dispose() },
  }
}

/*
 * DOM 요소 그림을 올리는 텍스처(HTML-in-Canvas). renderer: WebGPURenderer, kind: 'webgpu' | 'webgl2'(실제로 그리는 백엔드).
 * 'webgpu' 는 GPUQueue.drawElementImageToTexture, 'webgl2' 는 texElementSubImage2D 로 그린다.
 * 반환: { create(w, h) -> rec, upload(rec, el) -> 성공 여부, destroy(rec) }. rec.texture 가 three 텍스처다
 */
export function domPicture(renderer, kind, { anisotropy = 1 } = {}) {
  const backend = renderer.backend
  return {
    create(w, h) {
      const texture = new THREE.DataTexture(null, w, h)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.magFilter = THREE.LinearFilter
      texture.anisotropy = anisotropy
      // 저장 공간만 만들고 자료는 올리지 않는다(자료는 요소 그림으로 채운다)
      texture.source.dataReady = false
      texture.needsUpdate = true
      renderer.initTexture(texture)
      return { texture, w, h }
    },
    upload(rec, el) {
      const data = backend.get(rec.texture)
      try {
        if (kind === 'webgpu') {
          if (!data.texture) return false
          backend.device.queue.drawElementImageToTexture({ source: el }, { texture: data.texture })
        } else {
          if (!data.textureGPU) return false
          const gl = backend.gl
          // three 의 상태 캐시를 거쳐 묶어야 다음 그리기에서 묶인 텍스처를 잘못 알지 않는다
          backend.state.bindTexture(gl.TEXTURE_2D, data.textureGPU)
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
          gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, el)
        }
        backend.generateMipmaps(rec.texture)
        return true
      } catch { return false }
    },
    destroy(rec) { rec.texture.dispose() },
  }
}

/*
 * 판 하나: 그림 면(face, 크기 width x height, 판 좌표의 z = 0)과 그 아래 두께 thickness 의 슬래브(slab).
 * opts: { width, height, thickness, faceMaterial, slabMaterial, flipY, fade({ inkMin, shadowMin }) }.
 * 반환: { group, face, slab, setPose({ x, y, offset, up, lay, opacity }) -> 자세가 바뀌었으면 true, opacity(), dispose() }.
 * face 는 그림자를 받고 userData.ink(흐린 판에서 숨김), slab 은 그림자를 드리우고 받는다. 판에 더 붙일 메시는 group 에 넣는다
 */
export function createSurface({ width, height, thickness, faceMaterial, slabMaterial, flipY = false, fade = {} }) {
  const group = new THREE.Group()
  const face = new THREE.Mesh(faceGeometry(width, height, { flipY }), faceMaterial)
  face.receiveShadow = true
  face.userData.ink = true
  group.add(face)
  const slab = new THREE.Mesh(new THREE.BoxGeometry(width, height, thickness), slabMaterial)
  slab.position.z = -thickness / 2
  slab.castShadow = true
  slab.receiveShadow = true
  slab.userData.caster = true
  group.add(slab)
  let op = 1, poseKey = ''

  return {
    group, face, slab,
    setPose({ x, y, offset = 0, up = false, lay, opacity = 1 }) {
      const p = poseOf({ x, y, offset, up, lay })
      group.rotation.x = p.rotationX
      group.position.fromArray(p.position)
      op = opacity
      fadeMeshes([face, slab], op, fade)
      group.visible = op > 0.01
      const key = `${x},${y},${offset},${op},${up},${lay}`
      if (key === poseKey) return false
      poseKey = key
      return true
    },
    opacity() { return op },
    dispose() {
      if (group.parent) group.parent.remove(group)
      for (const m of [face, slab]) { m.geometry.dispose(); m.material.dispose() }
    },
  }
}
