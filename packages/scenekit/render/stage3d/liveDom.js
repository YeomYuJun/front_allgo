// 살아 있는 DOM: DOM 요소를 무대 캔버스의 자식으로 옮겨 판 텍스처로 그리고(HTML-in-Canvas),
// 포인터 아래 판 하나에만 그려진 자리를 알려 클릭, 글자 선택, 초점이 그 자리에서 되게 한다.
// API 가 없는 브라우저에서는 supportsLiveDom 이 false 이고 요소는 원래 자리에 보통 DOM 으로 남는다.

import * as THREE from 'three'
import { elementToCanvasMatrix, isProjectable } from './layout3d.js'

// 판을 가린다고 보는 다른 메시의 불투명도 하한과, 바인딩할 판의 불투명도 하한
const OCCLUDE_OPACITY = 0.35
const BIND_OPACITY = 0.05
// 반영 여부 시험에 쓰는 이동량(CSS px)
const PROBE = [37, 53]
const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'
const CONTROL = 'button, input, textarea, select, a[href], label, summary, [tabindex]'

/*
 * 이 브라우저가 DOM 요소를 캔버스 텍스처로 올릴 수 있는지. backend 는 stage.backend() 값이다.
 * 'webgpu' 는 GPUQueue.drawElementImageToTexture, 'webgl2' 와 'webgl' 은 texElementSubImage2D 가 있어야 한다. 없으면 둘 중 하나.
 */
export function supportsLiveDom(backend = null) {
  if (typeof document === 'undefined') return false
  const c = document.createElement('canvas')
  c.setAttribute('content', 'drawable')
  const base = c.content === 'drawable'
    && typeof c.updateElementGeometry === 'function'
    && typeof c.getElementImageDefaultSize === 'function'
    && typeof c.requestPaint === 'function'
  const gpu = typeof GPUQueue !== 'undefined' && typeof GPUQueue.prototype.drawElementImageToTexture === 'function'
  const gl = typeof WebGL2RenderingContext !== 'undefined' && 'texElementSubImage2D' in WebGL2RenderingContext.prototype
  if (!base) return false
  if (backend === 'webgpu') return gpu
  if (backend === 'webgl2' || backend === 'webgl') return gl
  return gpu || gl
}

/*
 * 백엔드별 텍스처 만들기와 요소 그림 올리기.
 * 'webgl'(WebGLRenderer): GL 텍스처를 직접 만들어 three 의 텍스처 속성에 넣는다.
 * 'webgpu', 'webgl2'(WebGPURenderer): 빈 DataTexture 를 three 가 만들게 하고(initTexture), 그 GPU 텍스처에 그린다.
 * 반환: { create(w, h) -> rec, upload(rec, el) -> 성공 여부, destroy(rec) }. rec.texture 가 three 텍스처다.
 */
function textureLink(stage) {
  const { renderer } = stage
  const kind = stage.backend()
  const aniso = Math.min(8, stage.maxAnisotropy ? stage.maxAnisotropy() : 1)

  if (kind === 'webgl') {
    const gl = renderer.getContext()
    return {
      create(w, h) {
        const glTexture = gl.createTexture()
        const texture = new THREE.Texture()
        texture.colorSpace = THREE.SRGBColorSpace
        const props = renderer.properties.get(texture)
        props.__webglTexture = glTexture
        props.__webglInit = true
        gl.bindTexture(gl.TEXTURE_2D, glTexture)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        const ext = gl.getExtension('EXT_texture_filter_anisotropic')
        if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
        renderer.resetState()
        return { texture, glTexture, w, h }
      },
      upload(rec, el) {
        gl.bindTexture(gl.TEXTURE_2D, rec.glTexture)
        // three 가 다른 텍스처를 올리며 켜 둔 뒤집기 설정이 남아 있을 수 있어 올릴 때마다 끈다
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        let ok = true
        try { gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, el); gl.generateMipmap(gl.TEXTURE_2D) } catch { ok = false }
        renderer.resetState()
        return ok
      },
      destroy(rec) { gl.deleteTexture(rec.glTexture); renderer.resetState(); rec.texture.dispose() },
    }
  }

  const backend = renderer.backend
  return {
    create(w, h) {
      const texture = new THREE.DataTexture(null, w, h)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.magFilter = THREE.LinearFilter
      texture.anisotropy = aniso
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
 * stage: createStage 결과(초기화가 끝난 것). 무대 하나에 하나만 만든다(그리기를 paint 이벤트에 맡기는 driver 가 한 칸이다).
 * 반환: { attach(el, opts), stats, bound(), dispose() }.
 * attach 의 opts: { onSize({ w, h, texture }) -> { mesh, width, height }, onRemove(mesh) }.
 *   onSize 는 요소 크기(CSS px)나 텍스처가 처음 정해지거나 바뀔 때 불린다. 그 텍스처를 붙인 평면 메시와 평면 크기(메시 좌표)를 돌려준다.
 *   평면은 요소의 왼쪽 위가 평면의 왼쪽 위에 오게 v 를 뒤집어 붙인다.
 */
export function createLiveDom(stage) {
  const { canvas, camera, scene } = stage
  const link = textureLink(stage)
  const items = []
  const raycaster = new THREE.Raycaster()
  const stats = { paints: 0, uploads: 0, binds: 0, mode: null, backend: stage.backend() }
  // 지금 바인딩한 항목, 누르는 동안 고정한 항목, 마지막 포인터 자리(client 좌표)
  let bound = null, pressed = null, pointer = null
  let down = null
  let flushN = 0
  let probing = false
  let alive = true

  /* 브라우저가 들고 있는 히트 테스트 결과를 버리게 한다 */
  function flushHitCache() {
    document.documentElement.setAttribute('data-sk-live', String(++flushN % 1000))
  }

  /* 요소 그림의 크기(텍스처 px). 아직 모르면 CSS 크기 */
  function imageSize(el) {
    try {
      const s = canvas.getElementImageDefaultSize(el)
      const w = Math.ceil(s.width), h = Math.ceil(s.height)
      if (w > 0 && h > 0) return [w, h]
    } catch { /* paint 전 */ }
    return [Math.max(1, el.offsetWidth), Math.max(1, el.offsetHeight)]
  }

  /* 그림 크기가 바뀌었으면 텍스처를 새로 만들고 평면도 다시 받는다 */
  function ensureTexture(it) {
    const [w, h] = imageSize(it.el)
    if (it.tex && it.tex.w === w && it.tex.h === h) return
    const old = it.tex
    it.tex = link.create(w, h)
    it.uploaded = false
    it.elW = 0
    ensureMesh(it)
    if (old) link.destroy(old)
  }

  function upload(it) {
    ensureTexture(it)
    return link.upload(it.tex, it.el)
  }

  /* 요소 크기가 바뀌었으면 onSize 로 평면을 다시 받는다 */
  function ensureMesh(it) {
    const w = it.el.offsetWidth || 1, h = it.el.offsetHeight || 1
    if (it.mesh && w === it.elW && h === it.elH) return
    it.elW = w; it.elH = h
    const r = it.onSize({ w, h, texture: it.tex.texture })
    it.mesh = r.mesh; it.planeW = r.width; it.planeH = r.height
    it.mesh.userData.liveDom = it
  }

  /* 요소 px 를 캔버스 CSS px 로 보내는 행렬(평면의 호모그래피를 4x4 로 쓴 것). 쓸 수 없으면 null */
  function matrixOf(it) {
    const { W, H } = stage.size()
    if (!it.mesh || !W || !H || !it.mesh.visible) return null
    if (it.mesh.material && it.mesh.material.opacity < BIND_OPACITY) return null
    it.mesh.updateWorldMatrix(true, false)
    const mvp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(it.mesh.matrixWorld)
    const m = elementToCanvasMatrix({ mvp: mvp.elements, planeW: it.planeW, planeH: it.planeH, elW: it.elW, elH: it.elH, canvasW: W, canvasH: H })
    return isProjectable(m, it.elW, it.elH) ? m : null
  }

  function applyMatrix(it, m) {
    if (stats.mode === 'css') {
      it.el.style.transformOrigin = '0 0'
      it.el.style.transform = `matrix3d(${m.join(',')})`
    } else canvas.updateElementGeometry(it.el, { canvasTransform: new DOMMatrix(m) })
  }

  function release(it) {
    it.el.style.pointerEvents = 'none'
    try { if (typeof canvas.clearElementGeometry === 'function') canvas.clearElementGeometry(it.el) } catch { /* 이미 떼어 낸 요소 */ }
  }

  /* 항목 하나에 그려진 자리를 알린다. 나머지 항목은 포인터를 받지 않게 한다 */
  function bind(it) {
    const m = it ? matrixOf(it) : null
    let changed = false
    for (const o of items) if ((o !== it || !m) && (o === bound || o.el.style.pointerEvents !== 'none')) { release(o); changed = true }
    bound = m ? it : null
    if (m) {
      try { applyMatrix(it, m); it.el.style.pointerEvents = 'auto'; stats.binds++ } catch { release(it); bound = null }
      changed = true
      if (stats.mode === null && !probing) probe(it)
    }
    if (changed) flushHitCache()
  }

  /* 지오메트리가 히트 테스트에 반영되는지 (37, 53) 이동으로 시험한다. 안 되면 CSS matrix3d 로 바꾼다 */
  function probe(it) {
    const r = canvas.getBoundingClientRect()
    const x = r.left + PROBE[0] + 2, y = r.top + PROBE[1] + 2
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return
    probing = true
    try { canvas.updateElementGeometry(it.el, { canvasTransform: new DOMMatrix([1, 0, 0, 1, PROBE[0], PROBE[1]]) }) } catch { probing = false; return }
    it.el.style.pointerEvents = 'auto'
    flushHitCache()
    requestAnimationFrame(() => {
      probing = false
      if (!alive) return
      const hit = document.elementFromPoint(x, y)
      stats.mode = hit && it.el.contains(hit) ? 'geometry' : 'css'
      bind(pressed || bound || it)
    })
  }

  /* 포인터 아래 맨 앞 물체가 살아 있는 판이면 그 항목에 바인딩한다 */
  function pickAt(clientX, clientY) {
    if (probing) return
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height) return bind(null)
    raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1)), camera)
    const list = []
    scene.traverseVisible((o) => {
      if (!o.isMesh || o.isLineSegments2) return
      if (o.userData.liveDom || !o.material || (o.material.opacity ?? 1) >= OCCLUDE_OPACITY) list.push(o)
    })
    const hit = raycaster.intersectObjects(list, false)[0]
    bind(hit && hit.object.userData.liveDom ? hit.object.userData.liveDom : null)
  }

  /* paint 이벤트: 그림이 바뀐 요소만 다시 올리고 장면을 그린다 */
  function onPaint(e) {
    if (!alive) return
    const list = e && e.changedElements ? Array.from(e.changedElements) : null
    for (const it of items) {
      ensureTexture(it)
      ensureMesh(it)
      if (!it.uploaded || !list || list.some((x) => x === it.el || it.el.contains(x))) {
        if (upload(it)) { it.uploaded = true; stats.uploads++ }
      }
    }
    stats.paints++
    stage.renderNow()
  }

  /* 렌더 뒤 다시 바인딩한다(카메라나 판이 움직였을 수 있다) */
  function afterRender() {
    if (probing) return
    if (pressed) bind(pressed)
    else if (pointer) pickAt(pointer[0], pointer[1])
    else if (bound) bind(bound)
  }

  function onMove(e) {
    pointer = [e.clientX, e.clientY]
    if (!pressed) pickAt(e.clientX, e.clientY)
  }
  function onLeave() { pointer = null; if (!pressed) bind(null) }
  // 판 밖을 눌러도 판 안의 편집 요소가 초점을 잃지 않게 한다
  function onCanvasDown(e) {
    const a = document.activeElement
    if (e.target === canvas && a && a.matches && a.matches(EDITABLE) && items.some((it) => it.el.contains(a))) e.preventDefault()
  }
  // 누른 채 놓으면 바인딩을 다시 고른다. 눌린 컨트롤이 놓는 자리와 어긋났으면 그 컨트롤에 초점과 클릭을 직접 준다
  function onUp(e) {
    if (!pressed) return
    const d = down
    pressed = null; down = null
    if (d && d.control && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) {
      const at = document.elementFromPoint(e.clientX, e.clientY)
      if (!at || !d.control.contains(at)) { d.control.focus(); d.control.click() }
    }
    if (pointer) pickAt(pointer[0], pointer[1])
  }

  canvas.addEventListener('paint', onPaint)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerleave', onLeave)
  canvas.addEventListener('mousedown', onCanvasDown)
  window.addEventListener('pointerup', onUp)
  const offAfter = stage.onAfterRender(afterRender)

  function attach(el, { onSize, onRemove } = {}) {
    if (!alive || typeof onSize !== 'function') return null
    const home = { parent: el.parentNode, next: el.nextSibling }
    const style = { width: el.style.width, position: el.style.position, left: el.style.left, top: el.style.top, pointerEvents: el.style.pointerEvents, transform: el.style.transform, transformOrigin: el.style.transformOrigin }
    // 옮기기 전의 가로 폭을 고정해 무대 안에서도 같은 줄바꿈으로 그린다
    const w0 = el.getBoundingClientRect().width
    if (w0 > 0) el.style.width = `${Math.ceil(w0)}px`
    Object.assign(el.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none' })
    canvas.setAttribute('content', 'drawable')
    el.setAttribute('drawable', '')
    el.setAttribute('data-live', '')
    canvas.appendChild(el)

    const it = { el, tex: null, uploaded: false, elW: 0, elH: 0, mesh: null, planeW: 1, planeH: 1, onSize }
    // 판 안에서 시작한 누르기, 클릭, 휠은 무대(카메라 조작, 클릭 재전송, 두 번 눌러 처음 방향)로 넘기지 않는다
    const stop = (e) => e.stopPropagation()
    const onDown = (e) => {
      e.stopPropagation()
      pressed = it
      down = { x: e.clientX, y: e.clientY, control: e.target && e.target.closest ? e.target.closest(CONTROL) : null }
      if (down.control && !el.contains(down.control)) down.control = null
    }
    el.addEventListener('pointerdown', onDown)
    for (const t of ['click', 'dblclick', 'wheel', 'contextmenu']) el.addEventListener(t, stop)
    items.push(it)
    ensureTexture(it)
    if (items.length === 1) stage.setDriver(() => canvas.requestPaint())
    canvas.requestPaint()

    it.detach = () => {
      const i = items.indexOf(it)
      if (i < 0) return
      items.splice(i, 1)
      if (bound === it) bound = null
      if (pressed === it) { pressed = null; down = null }
      el.removeEventListener('pointerdown', onDown)
      for (const t of ['click', 'dblclick', 'wheel', 'contextmenu']) el.removeEventListener(t, stop)
      release(it)
      el.removeAttribute('drawable')
      el.removeAttribute('data-live')
      Object.assign(el.style, style)
      if (home.parent) home.parent.insertBefore(el, home.next && home.next.parentNode === home.parent ? home.next : null)
      else if (el.parentNode === canvas) canvas.removeChild(el)
      if (typeof onRemove === 'function' && it.mesh) onRemove(it.mesh)
      if (it.tex) link.destroy(it.tex)
      it.tex = null
      if (!items.length) {
        // 붙은 요소가 없으면 paint 가 오지 않을 수 있어 무대가 직접 그리게 되돌린다
        stage.setDriver(null)
        canvas.removeAttribute('content')
      }
      stage.invalidate()
    }

    return {
      el,
      get mesh() { return it.mesh },
      /* 요소의 그림을 다시 올리게 요청한다 */
      refresh() { if (alive && items.includes(it)) canvas.requestPaint() },
      /* 요소를 원래 부모의 원래 자리로 돌려놓는다 */
      detach: it.detach,
    }
  }

  return {
    attach,
    stats,
    /* 지금 포인터를 받는 요소. 없으면 null */
    bound() { return bound ? bound.el : null },
    dispose() {
      if (!alive) return
      for (const it of items.slice()) it.detach()
      alive = false
      canvas.removeEventListener('paint', onPaint)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('mousedown', onCanvasDown)
      window.removeEventListener('pointerup', onUp)
      offAfter()
    },
  }
}
