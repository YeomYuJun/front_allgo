// HTML-in-Canvas 강화 계층: DOM 요소를 무대의 패널 텍스처로 그리고, 그려진 자리와 히트 테스트를 맞춘다.
// Chrome 157 에서 정식 출시된 API 모양(content="drawable", texElementSubImage2D, updateElementGeometry)만 쓴다.
// 그 이전 실험판(layoutsubtree, texElementImage2D)과 다른 브라우저는 supportsHtmlInCanvas 가 false 이고,
// 그때 요소는 캔버스 밖 원래 자리에 보통 DOM 으로 남는다.

import * as THREE from 'three'
import { elementToCanvasMatrix, isProjectable } from './layout3d.js'

export function supportsHtmlInCanvas() {
  if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') return false
  const c = document.createElement('canvas')
  c.setAttribute('content', 'drawable')
  return c.content === 'drawable'
    && 'texElementSubImage2D' in WebGL2RenderingContext.prototype
    && typeof c.updateElementGeometry === 'function'
    && typeof c.getElementImageDefaultSize === 'function'
    && typeof c.requestPaint === 'function'
}

/*
 * el 을 무대 캔버스의 자식으로 옮겨 패널로 그린다.
 * worldWidth: 패널의 가로 길이(장면 단위). 세로는 요소의 가로세로 비를 따른다.
 * 반환: { panel, refresh(), dispose() }. dispose 는 요소를 원래 부모의 원래 자리로 돌려놓는다.
 * 지원하지 않는 브라우저에서는 부르지 않는다(supportsHtmlInCanvas 로 먼저 확인).
 */
export function createHtmlPanel(stage, el, { worldWidth = 2 } = {}) {
  const { canvas, renderer, camera } = stage
  const gl = renderer.getContext()
  const home = { parent: el.parentNode, next: el.nextSibling }

  canvas.setAttribute('content', 'drawable')
  el.setAttribute('drawable', '')
  canvas.appendChild(el)

  // three 가 올리지 않고 우리가 직접 채우는 텍스처. three 에는 이미 만들어진 텍스처라고 알려 둔다
  const glTexture = gl.createTexture()
  const texture = new THREE.Texture()
  texture.colorSpace = THREE.SRGBColorSpace
  const props = renderer.properties.get(texture)
  props.__webglTexture = glTexture
  props.__webglInit = true

  let texW = 0, texH = 0, panel = null, alive = true
  const stats = { paints: 0, uploads: 0 }

  function elementSize() {
    return { w: el.offsetWidth || 1, h: el.offsetHeight || 1 }
  }

  /* 요소의 지금 그림을 텍스처에 올린다. 크기가 바뀌면 저장 공간을 다시 잡는다. 올렸으면 true */
  function upload() {
    let size
    try { size = canvas.getElementImageDefaultSize(el) } catch { return false }
    const w = Math.ceil(size.width), h = Math.ceil(size.height)
    if (!(w > 0 && h > 0)) return false
    gl.bindTexture(gl.TEXTURE_2D, glTexture)
    // three 가 다른 텍스처를 올리며 켜 둔 뒤집기 설정이 남아 있을 수 있어 올릴 때마다 끈다
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    if (w !== texW || h !== texH) {
      // sRGB 로 저장해 읽을 때 GPU 가 선형으로 바꾸게 한다(three 의 색 관리가 이 텍스처를 sRGB 로 다룬다)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      texW = w; texH = h
    }
    let ok = true
    try {
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, el)
      gl.generateMipmap(gl.TEXTURE_2D)
    } catch { ok = false }
    // three 가 기억하는 GL 상태(묶인 텍스처 등)를 버리게 한다
    renderer.resetState()
    return ok
  }

  function ensurePanel() {
    const { w, h } = elementSize()
    const height = worldWidth * (h / w)
    if (panel && Math.abs(panel.height - height) < 1e-6) return
    const prev = panel
    // 요소 그림은 위쪽 줄부터 올라가므로 평면의 v 를 뒤집어 붙인다
    panel = stage.addPanel({ texture, width: worldWidth, height, flipV: true, data: { html: el } })
    if (prev) {
      panel.setTarget(prev.target, true)
      panel.mesh.position.copy(prev.mesh.position)
      panel.mesh.rotation.copy(prev.mesh.rotation)
      stage.removePanel(prev)
    }
  }

  /* 그려진 자리를 브라우저에 알려 클릭, 선택, 초점이 그 자리에서 되게 한다 */
  function syncGeometry() {
    if (!alive || !panel) return
    const { W, H } = stage.size()
    const { w, h } = elementSize()
    panel.mesh.updateWorldMatrix(true, false)
    const mvp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(panel.mesh.matrixWorld)
    const m = elementToCanvasMatrix({ mvp: mvp.elements, planeW: panel.width, planeH: panel.height, elW: w, elH: h, canvasW: W, canvasH: H })
    try {
      if (isProjectable(m, w, h) && panel.mesh.material.opacity > 0.05) canvas.updateElementGeometry(el, { canvasTransform: new DOMMatrix(m) })
      else if (typeof canvas.clearElementGeometry === 'function') canvas.clearElementGeometry(el)
    } catch { /* 좌표를 맞추지 못해도 그림은 그대로 둔다 */ }
  }

  /* paint 이벤트: 요소의 그림이 바뀌었을 때만 다시 올리고(카메라만 움직인 프레임은 건너뛴다) 장면을 그린다 */
  function onPaint(e) {
    if (!alive) return
    ensurePanel()
    const list = e && e.changedElements ? Array.from(e.changedElements) : null
    if (!texW || !list || list.includes(el)) { if (upload()) stats.uploads++ }
    stats.paints++
    stage.renderNow()
  }

  // 패널 위에서 시작한 끌기는 글자 선택이다. 캔버스의 카메라 조작으로 넘어가지 않게 막는다
  const stop = (e) => e.stopPropagation()
  el.addEventListener('pointerdown', stop)

  canvas.addEventListener('paint', onPaint)
  const offAfter = stage.onAfterRender(syncGeometry)
  // 무대가 그릴 일이 생기면 paint 를 요청하고, 실제 그리기는 onPaint 가 한다(요소 그림과 장면이 같은 프레임에 맞는다)
  stage.setDriver(() => canvas.requestPaint())
  ensurePanel()
  canvas.requestPaint()

  return {
    get panel() { return panel },
    /* 확인용 횟수: paint 이벤트와 그중 요소 그림을 다시 올린 횟수 */
    stats,
    refresh() { if (alive) canvas.requestPaint() },
    dispose() {
      if (!alive) return
      alive = false
      canvas.removeEventListener('paint', onPaint)
      el.removeEventListener('pointerdown', stop)
      offAfter()
      stage.setDriver(null)
      try { if (typeof canvas.clearElementGeometry === 'function') canvas.clearElementGeometry(el) } catch { /* 이미 떼어 낸 요소 */ }
      if (panel) stage.removePanel(panel)
      el.removeAttribute('drawable')
      if (home.parent) home.parent.insertBefore(el, home.next && home.next.parentNode === home.parent ? home.next : null)
      canvas.removeAttribute('content')
      gl.deleteTexture(glTexture)
      renderer.resetState()
      texture.dispose()
    },
  }
}
