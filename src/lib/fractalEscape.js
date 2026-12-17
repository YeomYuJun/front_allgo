/* ============================================================
   AllgoMath - Fractal lab v2. Escape-time explorer.
   Ported from Allgomath-publish/fractal-lab.js.
   Mandelbrot / Julia / Burning Ship. Deep zoom (wheel /
   double-click), drag to pan, shift+click to zoom out.
   Iteration depth, render resolution, colour schemes,
   smooth shading, axes, auto-quality.

   createFractalLab(canvas, opts) - factory export.
   viewRanges / escapeIter - pure helper exports for testing.

   NOTE: escapeIter and viewRanges are also inlined inside the
   factory's per-pixel render loop for performance (avoids the
   function-call overhead in the tight inner loop). This is an
   intentional, spec-justified duplication.
   ============================================================ */

import { colorsOf, rgb01 } from './palette.js'

function clamp(v, a, b) { return v < a ? a : v > b ? b : v }

/* ---- palette LUTs (256 stops) ----------------------------------- */
function stops(list) {
  // list: [ [pos0..1, r,g,b], ... ]  -> Uint8 LUT 256*3
  const lut = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let a = list[0], b = list[list.length - 1]
    for (let k = 0; k < list.length - 1; k++) {
      if (t >= list[k][0] && t <= list[k + 1][0]) { a = list[k]; b = list[k + 1]; break }
    }
    const sp = (b[0] - a[0]) || 1, f = (t - a[0]) / sp
    lut[i * 3] = a[1] + (b[1] - a[1]) * f
    lut[i * 3 + 1] = a[2] + (b[2] - a[2]) * f
    lut[i * 3 + 2] = a[3] + (b[3] - a[3]) * f
  }
  return lut
}

// 점 무대와 같은 색(무대의 면, 어두운 청록, 강조색, 가장 밝은 점). 값은 palette.js 에서 읽는다
const SITE = colorsOf('fractal'), site = (hex, k = 1) => rgb01(hex).map((v) => v * 255 * k)

const SCHEMES = {
  classic: stops([[0, 8, 12, 40], [0.16, 14, 40, 120], [0.42, 30, 130, 200], [0.62, 220, 235, 245], [0.78, 250, 170, 40], [0.9, 150, 60, 10], [1, 30, 8, 5]]),
  lime:    stops([[0, 12, 22, 24], [0.2, 20, 52, 56], [0.42, ...site(SITE.acc, 0.45)], [0.7, ...site(SITE.acc)], [1, ...site(SITE.hot)]]),
  fire:    stops([[0, 5, 2, 2], [0.3, 110, 14, 6], [0.55, 220, 60, 8], [0.78, 250, 180, 30], [1, 255, 248, 210]]),
  ice:     stops([[0, 4, 8, 18], [0.32, 12, 50, 95], [0.58, 30, 130, 190], [0.8, 120, 215, 240], [1, 240, 252, 255]]),
  mono:    stops([[0, 8, 8, 9], [0.5, 120, 122, 126], [0.82, 220, 222, 226], [1, 255, 255, 255]]),
  ultra:   stops([[0, 18, 4, 30], [0.25, 90, 10, 120], [0.5, 220, 30, 140], [0.7, 255, 120, 40], [0.86, 255, 220, 90], [1, 255, 255, 240]]),
}
const SCHEME_NAMES = { classic: 'classic', lime: 'neon lime', fire: 'fire', ice: 'ice', mono: 'grayscale', ultra: 'ultraviolet' }

/* ---- Pure exported helpers (used by spec + inlined in render for perf) ---- */

/**
 * Compute the view rectangle in complex-plane units.
 * @param {number} cx  centre real
 * @param {number} cy  centre imag
 * @param {number} span  vertical span in complex units
 * @param {number} W  canvas pixel width
 * @param {number} H  canvas pixel height
 * @returns {{ x0: number, x1: number, y0: number, y1: number }}
 */
export function viewRanges(cx, cy, span, W, H) {
  const upp = span / H
  const hx = upp * W / 2, hy = upp * H / 2
  return { x0: cx - hx, x1: cx + hx, y0: cy - hy, y1: cy + hy }
}

/**
 * Escape-time iteration count for a single pixel.
 * Bailout when zx²+zy² > 4. Returns maxIter if point is inside the set.
 * @param {'mandelbrot'|'julia'|'burningship'} type
 * @param {number} x0  real component of the point
 * @param {number} y0  imag component of the point
 * @param {number} maxIter
 * @param {number} [jRe=-0.745]  Julia constant real part
 * @param {number} [jIm=0.113]   Julia constant imag part
 * @returns {number}  integer in [0, maxIter]
 */
export function escapeIter(type, x0, y0, maxIter, jRe = -0.745, jIm = 0.113) {
  let zx, zy, cx, cy
  const isJulia = type === 'julia'
  if (isJulia) { zx = x0; zy = y0; cx = jRe; cy = jIm }
  else { zx = 0; zy = 0; cx = x0; cy = y0 }
  const isShip = type === 'burningship'
  let it = 0, zx2 = zx * zx, zy2 = zy * zy
  while (it < maxIter && zx2 + zy2 <= 4) {
    if (isShip) { zx = Math.abs(zx); zy = Math.abs(zy) }
    zy = 2 * zx * zy + cy
    zx = zx2 - zy2 + cx
    zx2 = zx * zx; zy2 = zy * zy
    it++
  }
  return it
}

/**
 * Mandelbrot 의 가장 큰 두 덩어리(심장 모양과 왼쪽 원) 안의 점인가. 안이면 몇 번을 반복해도 벗어나지 않는다.
 */
export function inMainBody(x, y) {
  const y2 = y * y, u = x - 0.25, q = u * u + y2
  return q * (q + u) <= 0.25 * y2 || (x + 1) * (x + 1) + y2 <= 0.0625
}

// 끄는 동안의 해상도 비율과, 그때 한 장에 쓰는 시간(ms)의 목표
const LOW = 0.34, LOWEST = 0.12, BUDGET = 7

/* ---- Factory --------------------------------------------------------- */

export function createFractalLab(canvas, opts = {}) {
  const ctx = canvas.getContext('2d')
  const surface = opts.surface || canvas // 포인터와 휠을 받는 요소
  const buf = document.createElement('canvas')
  const bctx = buf.getContext('2d')
  let dpr = 1, W = 0, H = 0
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    W = canvas.clientWidth; H = canvas.clientHeight
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true
    dirty = true
  }

  const HOME = {
    mandelbrot:  { cx: -0.55, cy: 0,    span: 2.6 },
    julia:       { cx: 0,     cy: 0,    span: 3.0 },
    burningship: { cx: -0.4,  cy: -0.5, span: 3.2 },
  }
  const st = {
    type: 'mandelbrot', maxIter: 120, baseRes: opts.baseRes || 520, scheme: opts.scheme || 'classic',
    smooth: true, axes: false, autoQ: true,
    jRe: -0.745, jIm: 0.113,
    cx: HOME.mandelbrot.cx, cy: HOME.mandelbrot.cy, span: HOME.mandelbrot.span,
    onStat: opts.onStat || null,
  }

  let paused = !!opts.paused // resume() 을 부를 때까지 그리지 않는다
  let low = LOW // 끄는 동안의 해상도 비율. 직전 장이 걸린 시간에 맞춘다
  let dirty = true, interacting = false, idleTimer = null, raf = null, alive = false

  function unitsPerPixel() { return st.span / H }
  function _viewRanges() {
    const upp = unitsPerPixel()
    const hx = upp * W / 2, hy = upp * H / 2
    return { x0: st.cx - hx, x1: st.cx + hx, y0: st.cy - hy, y1: st.cy + hy }
  }

  /* ---- core escape-time render --------------------------------- */
  function render(quality) {
    const t0 = performance.now()
    const aspect = W / H
    let rw = Math.round(st.baseRes * (quality || 1))
    rw = clamp(rw, 24, 1400)
    let rh = Math.max(16, Math.round(rw / aspect))
    buf.width = rw; buf.height = rh
    const img = bctx.createImageData(rw, rh)
    const data = img.data
    const lut = SCHEMES[st.scheme] || SCHEMES.classic
    const maxIter = st.maxIter
    const r = _viewRanges()
    const sx = (r.x1 - r.x0) / rw, sy = (r.y1 - r.y0) / rh
    const isJulia = st.type === 'julia', isShip = st.type === 'burningship'
    const isMandel = !isJulia && !isShip
    const jr = st.jRe, ji = st.jIm
    const bail = 256 // larger bailout => smoother
    const invLog2 = 1 / Math.log(2)
    const smooth = st.smooth

    for (let py = 0; py < rh; py++) {
      const y0 = r.y0 + py * sy
      for (let px = 0; px < rw; px++) {
        const x0 = r.x0 + px * sx
        let zx, zy, cx, cy
        if (isJulia) { zx = x0; zy = y0; cx = jr; cy = ji }
        else { zx = 0; zy = 0; cx = x0; cy = y0 }
        let it = isMandel && inMainBody(x0, y0) ? maxIter : 0, zx2 = zx * zx, zy2 = zy * zy
        while (it < maxIter && zx2 + zy2 <= bail) {
          if (isShip) { zx = Math.abs(zx); zy = Math.abs(zy) }
          zy = 2 * zx * zy + cy
          zx = zx2 - zy2 + cx
          zx2 = zx * zx; zy2 = zy * zy
          it++
        }
        const o = (py * rw + px) * 4
        if (it >= maxIter) { data[o] = 12; data[o + 1] = 22; data[o + 2] = 24; data[o + 3] = 255; continue }
        let v = it
        if (smooth) {
          const mag = zx2 + zy2
          v = it + 1 - Math.log(0.5 * Math.log(mag)) * invLog2
        }
        const t = Math.sqrt(clamp(v / maxIter, 0, 1))
        const idx = (clamp(t * 255, 0, 255) | 0) * 3
        data[o] = lut[idx]; data[o + 1] = lut[idx + 1]; data[o + 2] = lut[idx + 2]; data[o + 3] = 255
      }
    }
    bctx.putImageData(img, 0, 0)
    ctx.imageSmoothingEnabled = quality < 1 || rw < W
    ctx.clearRect(0, 0, W, H)
    ctx.drawImage(buf, 0, 0, rw, rh, 0, 0, W, H)
    if (st.axes) drawAxes(r)
    const took = performance.now() - t0, ms = Math.round(took)
    if (quality < 1) low = clamp(low * Math.sqrt(BUDGET / Math.max(0.5, took)), LOWEST, LOW)
    if (st.onStat) st.onStat(buildStat(rw, rh, ms))
  }

  function drawAxes(r) {
    const x0px = (0 - r.x0) / (r.x1 - r.x0) * W
    const y0px = (0 - r.y0) / (r.y1 - r.y0) * H
    ctx.save()
    ctx.strokeStyle = 'rgba(230,237,234,0.45)'; ctx.lineWidth = 1
    ctx.beginPath()
    if (x0px >= 0 && x0px <= W) { ctx.moveTo(x0px, 0); ctx.lineTo(x0px, H) }
    if (y0px >= 0 && y0px <= H) { ctx.moveTo(0, y0px); ctx.lineTo(W, y0px) }
    ctx.stroke()
    const upp = unitsPerPixel()
    const targetPx = 70
    let step = Math.pow(10, Math.floor(Math.log10(upp * targetPx)))
    const ratio = (upp * targetPx) / step
    step *= ratio > 5 ? 10 : ratio > 2 ? 5 : ratio > 1 ? 2 : 1
    const digits = clamp(Math.ceil(-Math.log10(step) - 1e-9), 0, 14), write = (v) => v.toFixed(digits).replace('-', '−')
    const label = (text, x, y) => { ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(12,22,24,0.8)'; ctx.strokeText(text, x, y); ctx.fillText(text, x, y); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(230,237,234,0.45)' }
    ctx.fillStyle = '#e6edea'
    ctx.lineJoin = 'round'
    ctx.font = "13px 'Pretendard', sans-serif"
    for (let gx = Math.ceil(r.x0 / step) * step; gx <= r.x1; gx += step) {
      const sxp = (gx - r.x0) / (r.x1 - r.x0) * W
      ctx.beginPath(); ctx.moveTo(sxp, y0px - 4); ctx.lineTo(sxp, y0px + 4); ctx.stroke()
      if (Math.abs(gx) > step * 0.4) label(write(gx), sxp + 3, y0px - 6)
    }
    for (let gy = Math.ceil(r.y0 / step) * step; gy <= r.y1; gy += step) {
      const syp = (gy - r.y0) / (r.y1 - r.y0) * H
      ctx.beginPath(); ctx.moveTo(x0px - 4, syp); ctx.lineTo(x0px + 4, syp); ctx.stroke()
      if (Math.abs(gy) > step * 0.4) label(write(-gy) + 'i', x0px + 6, syp - 4)
    }
    ctx.restore()
  }

  function buildStat(rw, rh, ms) {
    const r = _viewRanges()
    const zoom = HOME[st.type].span / st.span
    return {
      type: st.type, zoom, cx: st.cx, cy: st.cy,
      x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1,
      rw, rh, ms, iter: st.maxIter,
      scheme: SCHEME_NAMES[st.scheme],
    }
  }

  /* ---- render scheduling --------------------------------------- */
  function schedule() { dirty = true }
  function loop() {
    if (!alive) return
    if (dirty && !paused) {
      dirty = false
      render(st.autoQ && interacting ? low : 1)
    }
    raf = requestAnimationFrame(loop)
  }
  function beginInteract() { interacting = true; schedule(); clearTimeout(idleTimer) }
  function endInteract() {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => { interacting = false; schedule() }, 150)
  }

  /* ---- pointer interaction ------------------------------------- */
  function pos(e) { const rect = canvas.getBoundingClientRect(); return [e.clientX - rect.left, e.clientY - rect.top] }
  function pxToComplex(x, y) {
    const r = _viewRanges()
    return [r.x0 + x / W * (r.x1 - r.x0), r.y0 + y / H * (r.y1 - r.y0)]
  }
  let dragging = false, lastX = 0, lastY = 0
  function down(e) {
    if (!e.isPrimary || e.button > 0) return
    const [x, y] = pos(e)
    if (e.shiftKey) { zoomAt(x, y, 2.2); return }
    dragging = true; lastX = x; lastY = y; beginInteract()
  }
  function move(e) {
    if (!dragging || !e.isPrimary) return
    const [x, y] = pos(e)
    const upp = unitsPerPixel()
    st.cx -= (x - lastX) * upp; st.cy -= (y - lastY) * upp
    lastX = x; lastY = y; schedule()
  }
  function up() { if (!dragging) return; dragging = false; endInteract() }
  function zoomAt(x, y, factor) {
    const [mx, my] = pxToComplex(x, y)
    st.span = clamp(st.span * factor, 1e-13, 8)
    const r2 = _viewRanges()
    const nx = r2.x0 + x / W * (r2.x1 - r2.x0), ny = r2.y0 + y / H * (r2.y1 - r2.y0)
    st.cx += mx - nx; st.cy += my - ny
    beginInteract(); schedule(); endInteract()
  }
  function wheel(e) {
    const [x, y] = pos(e)
    zoomAt(x, y, e.deltaY > 0 ? 1.18 : 1 / 1.18)
    e.preventDefault()
  }
  function dbl(e) { const [x, y] = pos(e); zoomAt(x, y, 1 / 2.2) }

  surface.addEventListener('pointerdown', down)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  surface.addEventListener('wheel', wheel, { passive: false })
  surface.addEventListener('dblclick', dbl)
  window.addEventListener('resize', resize)

  resize(); alive = true; loop()

  return {
    setType(v) {
      st.type = v
      const h = HOME[v]; st.cx = h.cx; st.cy = h.cy; st.span = h.span; schedule()
    },
    // 슬라이더로 바꾸는 동안에도 자동 화질이 듣는다
    setIter(v) { st.maxIter = v | 0; beginInteract(); endInteract() },
    setRes(v) { st.baseRes = v | 0; schedule() },
    setScheme(v) { st.scheme = v; schedule() },
    setJulia(re, im) { if (re != null) st.jRe = re; if (im != null) st.jIm = im; beginInteract(); endInteract() },
    toggle(k, v) {
      if (k === 'smooth') st.smooth = !!v
      else if (k === 'axes') st.axes = !!v
      else if (k === 'autoQ') st.autoQ = !!v
      schedule()
    },
    resume() { paused = false; interacting = false; schedule() },
    reset() { const h = HOME[st.type]; st.cx = h.cx; st.cy = h.cy; st.span = h.span; schedule() },
    /* 키보드: 보이는 범위에 대한 비율만큼 옮기거나 가운데를 중심으로 확대한다 */
    pan(dx, dy) { st.cx += dx * st.span; st.cy += dy * st.span; beginInteract(); endInteract() },
    zoom(factor) { zoomAt(W / 2, H / 2, factor) },
    getView() { return { cx: st.cx, cy: st.cy, span: st.span } },
    setView(cx, cy, span) {
      if (Number.isFinite(cx)) st.cx = cx
      if (Number.isFinite(cy)) st.cy = cy
      if (Number.isFinite(span) && span > 0) st.span = span
      schedule()
    },
    onStat(cb) { st.onStat = cb },
    schemeName(k) { return SCHEME_NAMES[k] },
    dispose() {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      clearTimeout(idleTimer)
      surface.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      surface.removeEventListener('wheel', wheel)
      surface.removeEventListener('dblclick', dbl)
      window.removeEventListener('resize', resize)
    },
  }
}
