// 그리기 엔진: 렌더러(WebGPU, 없으면 WebGL2 백엔드), 장면, 프레임 루프, 캔버스 크기, 해상도 단계.
// 바뀐 것이 있을 때만 그린다. 카메라와 움직이는 물체는 onUpdate 로 매 프레임 갱신을 맡기고, 움직였으면 그린다.

import * as THREE from 'three'
import { WebGPURenderer } from 'three/webgpu'

// 한 프레임에 dt 로 쓰는 시간의 상한(초). 탭이 가려졌다 돌아올 때 한 번에 뛰지 않게 한다
const MAX_DT = 0.1
// 해상도 단계(장치 픽셀 비에 곱한다). 연달아 그린 프레임의 간격이 SLOW_MS 를 넘는 일이 SLOW_COUNT 번 이어지면 한 단계 내린다
export const PIXEL_STEPS = [1, 0.82, 0.68, 0.55]
const SLOW_MS = 30
const SLOW_COUNT = 12
// 처음 그린 뒤 이 시간(ms) 동안과, 간격이 HITCH_MS 를 넘는 한 번의 멈춤(셰이더, 파이프라인 컴파일)은 느린 프레임으로 세지 않는다
const WARMUP_MS = 2000
const HITCH_MS = 120
// 이 시간(ms) 동안 그리지 않으면 멈춘 것으로 보고 해상도를 원래대로 올려 한 번 더 그린다
const IDLE_MS = 400

/*
 * 렌더러가 쓰던 GPU 장치를 놓는다. 페이지에서 무대를 여러 번 만들고 지울 때 장치가 쌓이지 않게 한다.
 * WebGPU: device.destroy(). WebGL2 백엔드는 renderer.dispose 가 컨텍스트를 놓는다
 */
export function releaseDevice(renderer) {
  try {
    const backend = renderer.backend
    if (backend && backend.isWebGPUBackend && backend.device) backend.device.destroy()
  } catch (e) {
    console.warn('gfx: releasing the GPU device failed', e)
  }
}

// WebGPU 캔버스 출력 확인 결과: 'ok' | 'blank'(그렸는데 캔버스가 빔) | 'none'(WebGPU 없음 또는 장치를 얻지 못함) | null(확인 전)
let present = null
let presentProbe = null

/*
 * WebGPU 로 캔버스에 한 색을 그리고 같은 태스크 안에서 2차원 캔버스로 옮겨 읽는다.
 * 일부 브라우저·드라이버 조합은 장치와 화면 밖 텍스처는 정상인데 캔버스에는 아무것도 올리지 않고 오류도 내지 않는다(Chrome 159, Intel UHD 750 에서 확인).
 * 그 경우 'blank' 이고 createEngine 이 WebGL2 백엔드로 그린다. 결과는 페이지에서 한 번만 구한다.
 */
export function probeCanvasPresent() {
  if (presentProbe) return presentProbe
  presentProbe = (async () => {
    if (typeof navigator === 'undefined' || !navigator.gpu || typeof document === 'undefined') return 'none'
    let device = null
    try {
      const adapter = await navigator.gpu.requestAdapter()
      device = adapter ? await adapter.requestDevice() : null
      if (!device) return 'none'
      const c = document.createElement('canvas')
      c.width = 4; c.height = 4
      const ctx = c.getContext('webgpu')
      if (!ctx) return 'none'
      ctx.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'premultiplied' })
      const enc = device.createCommandEncoder()
      enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 1, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }] }).end()
      device.queue.submit([enc.finish()])
      const t = document.createElement('canvas')
      t.width = 4; t.height = 4
      const x = t.getContext('2d', { willReadFrequently: true })
      if (!x) return 'ok'
      x.drawImage(c, 0, 0)
      const px = x.getImageData(2, 2, 1, 1).data
      return px[1] > 200 && px[3] > 200 ? 'ok' : 'blank'
    } catch (e) {
      console.warn('gfx: WebGPU canvas check failed', e)
      return 'none'
    } finally {
      if (device) device.destroy()
    }
  })().then((v) => { present = v; if (v === 'blank') console.warn('gfx: WebGPU draws nothing on a canvas here, using the WebGL2 backend'); return v })
  return presentProbe
}

// 모듈을 읽을 때 확인을 시작해 첫 엔진을 만들기 전에 결과가 나와 있게 한다
if (typeof navigator !== 'undefined' && navigator.gpu) probeCanvasPresent()

/*
 * canvas: 그릴 캔버스(크기는 CSS 크기를 따른다). 렌더러는 WebGPURenderer 이고 WebGPU 가 없으면 WebGL2 백엔드로 그린다.
 * WebGPU 캔버스 출력 확인(probeCanvasPresent)이 'ok' 가 아니면(빈 출력, 확인이 아직 안 끝남) WebGL2 백엔드를 쓴다.
 * 초기화가 비동기라 끝나기 전에는 그리지 않는다(ready, isReady).
 */
export function createEngine(canvas) {
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: present !== 'ok' })
  renderer.setClearColor(0x000000, 0)
  let ready = false
  let dirty = true, alive = true, raf = null, last = 0
  const whenReady = renderer.init().then(
    () => {
      // 초기화가 끝나기 전에 지운 엔진이면 초기화로 얻은 장치를 놓는다
      if (!alive) { releaseDevice(renderer); return false }
      ready = true; dirty = true; return true
    },
    (e) => { console.error('gfx: renderer init failed', e); return false },
  )
  const scene = new THREE.Scene()
  let camera = null
  let W = 0, H = 0
  let driver = null, renderFn = null
  let step = 0, slow = 0, lastDrawn = 0, firstDrawn = 0
  const updaters = [], resizers = [], afterRender = []

  /* 텍스처 이방성 필터의 상한. 초기화 전에는 1 */
  function maxAnisotropy() {
    if (!ready) return 1
    return renderer.getMaxAnisotropy()
  }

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

  function resize(force = false) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || (!force && w === W && h === H)) return
    W = w; H = h
    applyPixelRatio()
    for (const fn of resizers) fn(W, H)
    dirty = true
  }

  function renderNow() {
    if (renderFn) renderFn()
    else if (camera) renderer.render(scene, camera)
    for (const fn of afterRender) fn()
  }

  function loop(now) {
    if (!alive) return
    raf = requestAnimationFrame(loop)
    resize()
    const dt = Math.min(MAX_DT, last ? (now - last) / 1000 : 0)
    last = now
    let moving = false
    for (const fn of updaters) if (fn(dt, now)) moving = true
    if (!ready) return
    if (!(dirty || moving)) {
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

  function remover(list, fn) { return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1) } }

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { resize(); dirty = true }) : null
  if (ro) ro.observe(canvas)
  raf = requestAnimationFrame(loop)

  return {
    canvas, renderer, scene, renderNow,
    invalidate() { dirty = true },
    /* 렌더러 초기화가 끝나면 true(실패하면 false)로 풀리는 Promise 와 지금 끝났는지 */
    ready: whenReady,
    isReady() { return ready },
    maxAnisotropy,
    /* 실제로 그리는 백엔드: 'webgpu' | 'webgl2'(WebGPU 가 없어 내려간 경우). 초기화 전에는 null */
    backend() { return !ready ? null : renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2' },
    size() { return { W, H } },
    /* 캔버스 크기를 지금 다시 읽는다(force 면 같아도 resize 함수들을 부른다) */
    resize,
    /* 기본 그리기에 쓸 카메라 */
    setCamera(c) { camera = c; dirty = true },
    camera() { return camera },
    /* 매 프레임 부를 함수 fn(dt 초, now ms). 움직였으면 true 를 돌려준다. 등록한 순서대로 부른다. 반환: 해제 함수 */
    onUpdate(fn) { updaters.push(fn); return remover(updaters, fn) },
    /* 캔버스 크기가 바뀌면 부를 함수 fn(W, H). 반환: 해제 함수 */
    onResize(fn) { resizers.push(fn); return remover(resizers, fn) },
    /* 그린 뒤에 부를 함수(히트 테스트 좌표 맞춤 등). 반환: 해제 함수 */
    onAfterRender(fn) { afterRender.push(fn); return remover(afterRender, fn) },
    /* 그리기를 맡을 함수. null 이면 엔진이 직접 그린다 */
    setDriver(fn) { driver = fn || null; dirty = true },
    /* renderer.render 대신 부를 그리기 함수(후처리 등). null 이면 renderer.render */
    setRender(fn) { renderFn = fn || null; dirty = true },
    /* 지금 해상도 단계(PIXEL_STEPS 의 값) */
    pixelStep() { return PIXEL_STEPS[step] },
    /* 루프를 멈추고 GPU 자원을 놓는다. WebGPU 백엔드는 three 가 장치를 놓지 않으므로 직접 놓는다 */
    dispose() {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      if (ro) ro.disconnect()
      renderer.dispose()
      releaseDevice(renderer)
    },
  }
}
