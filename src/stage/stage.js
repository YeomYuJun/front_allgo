// 앱 전체에 하나만 있는 점 무대. 캔버스는 MainLayout 의 StageCanvas 가 붙이고, 화면마다 드라이버 하나가 그림을 정한다.
// 그림 이름은 홈의 24개는 shapes.js 의 이름, 실험 페이지는 stage.nextLabKey() 가 주는 이름이다.
import { reactive } from 'vue'
import { colorsOf, rgb01 } from '../lib/palette.js'
import { prefersReducedMotion } from '../lib/motion.js'
import { TIME } from '../lib/motionTime.js'
import { pageEntered } from '../lib/pageSwap.js'
import { createRenderer } from './renderer.js'
import { MODE } from './shaders.js'
import { HOME_KEYS, HOME_MODES, homeView } from './homeViews.js'
import ShapesWorker from './shapes.worker.js?worker'

export const POINTS = typeof window !== 'undefined' && window.innerWidth < 860 ? 42000 : 84000

/* 화면이 읽는 상태. ok 는 WebGL2 를 쓸 수 있는가, shown 은 지금 화면이 무대를 쓰는가, moving 은 무대가 실험 자리로 옮겨 가는 중인가 */
export const stageState = reactive({ ok: true, shown: false, moving: false })

const MAX_DPR = 1.75
const STILL_T = 7.6 // 움직임 줄이기에서 멈춰 둘 시각. 순서대로 켜지는 그림이 다 켜진 때다

const pictures = new Map() // 그림 이름 -> { mode, prog, view(asp), color }
for (const k of HOME_KEYS) pictures.set(k, { mode: HOME_MODES[k] || MODE.flow, view: (asp) => homeView(k, asp, st.side), color: k, home: true })

const since = new Map() // 그림이 나타난 시각
const st = {
  from: null, to: null, m: 1, fade: 0, sway: 1, shift: 0, side: 0, hold: false, docked: false,
  mouse: [0, 0], aim: [0, 0], hit: [0, 0, 0], pointer: false,
}
let pin = null, canvas = null, slot = null, renderer = null, driver = null
let raf = 0, prev = 0, clock = 0, moveTimer = 0, lastSig = '', labKey = 0, version = 0
const calm = prefersReducedMotion()

/* ---- 홈의 그림 계산: 지금 필요한 것부터 하나씩 ---- */
const queue = [...HOME_KEYS]
let worker = null, busy = false
function ask() {
  if (busy || !queue.length) return
  busy = true
  worker.postMessage({ key: queue.shift() })
}
function startShapes() {
  if (worker || !renderer) { if (worker) ask(); return }
  worker = new ShapesWorker()
  worker.postMessage({ N: POINTS })
  worker.onmessage = (e) => { busy = false; version++; renderer?.put(e.data.key, e.data.data); ask() }
  ask()
}
function need(key) {
  const i = queue.indexOf(key)
  if (i > 0) { queue.splice(i, 1); queue.unshift(key) }
}

/* ---- 그림 바꾸기 ---- */
const has = (key) => !!renderer && renderer.has(key)

/* key 그림으로 시간에 따라 옮겨 간다. 다 옮겼으면 true. 도중에 목표가 바뀌면 가까운 쪽 그림으로 서둘러 가서 이어 간다 */
function walk(key, dt) {
  if (!renderer) { st.from = st.to = key; st.m = 1; return true }
  if (st.to === null) { if (!has(key)) return false; st.from = st.to = key; st.m = 1 }
  if (st.m < 1 && st.to !== key && (st.from === key || st.m < 0.5)) {
    st.m = calm ? 0 : Math.max(0, st.m - dt / (st.from === key ? TIME.morph * 0.7 : 0.22))
    if (st.m > 0) return false
    st.to = st.from
    st.m = 1
  }
  if (st.m >= 1 && st.to !== key && has(key)) { st.from = st.to; st.to = key; st.m = 0 }
  st.m = calm ? 1 : Math.min(1, st.m + dt / (st.to === key ? TIME.morph : 0.25))
  return st.m >= 1 && st.to === key
}

/* 시간 대신 자리로 정한다(스크롤). a 와 b 사이의 m 자리 */
function between(a, b, m) { st.from = a; st.to = b; st.m = m }

/* ---- 그리기 ---- */
function phase(key, pic) {
  if (pic.prog !== undefined && pic.prog !== null) return -(pic.prog + 1)
  return calm ? STILL_T : clock - (since.get(key) ?? clock)
}

function draw() {
  const A = has(st.from) ? st.from : null, B = has(st.to) ? st.to : A
  // 그릴 그림이 아직 없으면 캔버스를 숨겨 무대의 면만 보인다
  canvas.style.visibility = A ? '' : 'hidden'
  if (!A) return false
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
  const w = Math.round(pin.clientWidth * dpr), h = Math.round(pin.clientHeight * dpr)
  if (!w || !h) return false
  if (B !== A && st.m < 0.4) since.set(B, clock)
  if (!since.has(A)) since.set(A, clock)

  const asp = w / h, a = pictures.get(A), b = pictures.get(B), m = B === A ? 0 : st.m
  const va = a.view(asp), vb = b.view(asp), end = B === A || st.m >= 1 ? b : null
  // 조작하는 그림이 멈춰 있으면 시각이 결과에 영향을 주지 않는다. 바뀐 값이 없으면 다시 그리지 않는다
  const timeless = end && end.mode !== MODE.flow && end.prog !== undefined && end.prog !== null && !st.sway
  const sig = JSON.stringify([B, version, w, h, st.hold, m, end ? 0 : A, end ? 0 : va, vb, b.prog, st.fade.toFixed(3), st.shift.toFixed(3), st.mouse, st.hit, timeless ? 0 : clock, b.color])
  if (sig === lastSig) return false
  lastSig = sig

  // 자리를 옮기는 동안에는 버퍼를 창 크기로 두고 왼쪽 위에만 그린다. 매 프레임 버퍼를 다시 할당하면 큰 화면에서 멈칫한다
  const bw = st.hold ? Math.round(window.innerWidth * dpr) : w, bh = st.hold ? Math.round(window.innerHeight * dpr) : h
  canvas.style.width = st.hold ? `${window.innerWidth}px` : ''
  canvas.style.height = st.hold ? `${window.innerHeight}px` : ''
  renderer.resize(Math.max(bw, w), Math.max(bh, h), w, h)

  const ca = colorsOf(a.color), cb = colorsOf(b.color), mid = (p, v) => (p.home ? v * (1 - st.shift) : v)
  renderer.draw(A, B, {
    m, time: clock, aspect: asp, px: Math.max(1, h / 900), fade: st.fade, sway: st.sway,
    ma: [a.mode, b.mode, phase(A, a), phase(B, b)],
    va: [va[0], va[1], va[2], va[5]], vb: [vb[0], vb[1], vb[2], vb[5]],
    ca: [mid(a, va[3]), mid(a, va[4])], cb: [mid(b, vb[3]), mid(b, vb[4])],
    pa: rgb01(ca.acc), pb: rgb01(cb.acc), ha: rgb01(ca.hot), hb: rgb01(cb.hot),
    ps: (va[6] || 1) + ((vb[6] || 1) - (va[6] || 1)) * m,
    mouse: st.mouse, hit: st.hit,
  })
  return true
}

function frame(now) {
  raf = requestAnimationFrame(frame)
  const dt = Math.min(0.05, (now - prev) / 1000), k = (r) => (calm ? 1 : 1 - Math.exp(-dt * r))
  prev = now
  if (!calm) clock += dt
  const d = driver, visible = d.frame(dt, clock) !== false
  if (driver !== d) return
  need(st.to)

  st.fade = calm ? 1 : st.fade + ((has(st.from) ? 1 : 0) - st.fade) * k(5)
  const e = k(4), still = !!d.tool
  for (const i of [0, 1]) st.mouse[i] += ((still ? 0 : st.aim[i]) - st.mouse[i]) * e
  st.sway += ((still ? 0 : 1) - st.sway) * e
  if (still && Math.abs(st.mouse[0]) + Math.abs(st.mouse[1]) + st.sway < 0.004) st.mouse[0] = st.mouse[1] = st.sway = 0
  const lift = st.pointer && !calm && !d.lab && !still ? 1 : 0
  st.hit = lift || st.hit[2] > 0.001 ? [st.mouse[0] * window.innerWidth / window.innerHeight, -st.mouse[1], st.hit[2] + (lift - st.hit[2]) * e] : [0, 0, 0]
  st.shift += ((d.lab ? 1 : 0) - st.shift) * k(8)
  if (Math.abs((d.lab ? 1 : 0) - st.shift) < 0.001) st.shift = d.lab ? 1 : 0
  if (d.dim !== undefined) st.fade = Math.min(st.fade, Math.max(0, d.dim))

  d.after?.(visible && renderer ? draw() : false)
}

/* ---- 무대의 자리 ---- */
const put = (r) => { for (const k in r) pin.style[k] = `${r[k]}px` }
// 무대는 문서와 함께 스크롤되도록 부모(.agm-root)를 기준으로 놓는다
function slotRect() {
  const r = slot.getBoundingClientRect(), o = pin.offsetParent?.getBoundingClientRect() || { left: 0, top: 0 }
  return { left: r.left - o.left, top: r.top - o.top, width: r.width, height: r.height }
}
const follow = () => { if (slot && st.docked) put(slotRect()) }
const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow)

/* 무대를 el 자리로 옮긴다. fly 면 화면 전체에서 그 자리로 줄어든다 */
function dock(el, fly) {
  if (!pin) return
  clearTimeout(moveTimer)
  slot = el
  watcher?.disconnect()
  watcher?.observe(el)
  watcher?.observe(document.body)
  pin.style.right = pin.style.bottom = 'auto'
  const settle = () => { st.hold = false; pin.classList.remove('moving'); st.docked = true; stageState.moving = false; follow() }
  if (!fly || calm) { pin.style.position = 'absolute'; pin.classList.add('docked'); put(slotRect()); settle(); return }
  st.hold = true
  st.docked = false
  stageState.moving = true
  pin.classList.add('moving')
  pin.style.transition = 'none'
  pin.style.position = 'absolute'
  put({ left: 0, top: window.scrollY, width: window.innerWidth, height: window.innerHeight })
  void pin.offsetWidth
  pin.style.transition = ''
  pin.classList.add('docked')
  put(slotRect())
  moveTimer = setTimeout(settle, TIME.move * 1000)
}

/* 무대를 화면 전체로 돌린다 */
function undock(fly) {
  if (!pin) return
  clearTimeout(moveTimer)
  watcher?.disconnect()
  const r = pin.getBoundingClientRect(), on = pin.classList.contains('docked')
  slot = null
  st.docked = false
  stageState.moving = false
  const settle = () => { st.hold = false; pin.classList.remove('moving', 'docked'); pin.removeAttribute('style') }
  if (!fly || calm || !on) { settle(); return }
  st.hold = true
  pin.style.position = 'fixed'
  put({ left: r.left, top: Math.max(-r.height, r.top), width: r.width, height: r.height })
  void pin.offsetWidth
  pin.classList.add('moving')
  pin.classList.remove('docked')
  put({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight })
  moveTimer = setTimeout(settle, TIME.move * 1000)
}

/* ---- 화면과 잇기 ---- */
function sync() {
  const on = !!driver
  if (on === stageState.shown && on === !!raf) return
  stageState.shown = on
  if (on) { prev = performance.now(); lastSig = ''; raf = requestAnimationFrame(frame); return }
  cancelAnimationFrame(raf)
  raf = 0
  // 무대를 쓰지 않는 화면으로 갔다. 다음에 나타날 때 앞 그림에서 이어지지 않는다
  st.from = st.to = null
  st.m = 1
  st.fade = 0
  undock(false)
}

export const stage = {
  calm, state: st, has, need, walk, between, dock, undock,

  attach(pinEl, canvasEl) {
    pin = pinEl
    canvas = canvasEl
    try { renderer = createRenderer(canvas, POINTS) } catch (e) { console.error('stage renderer failed:', e); renderer = null }
    stageState.ok = !!renderer
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    canvas.addEventListener('webglcontextrestored', () => {
      renderer.setup()
      version++
      queue.splice(0, queue.length, ...HOME_KEYS)
      if (worker) ask()
      driver?.restore?.()
    })
    window.addEventListener('resize', follow)
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return
      st.aim = [e.clientX / window.innerWidth * 2 - 1, e.clientY / window.innerHeight * 2 - 1]
      st.pointer = true
    })
    document.addEventListener('mouseleave', () => { st.pointer = false })
  },

  /**
   * 화면이 나타날 때 부른다. 앞에서 무대를 쓰던 화면이 있었으면 true
   * @param {object} d
   * @param {(dt:number, clock:number) => boolean} d.frame  매 프레임. stage.walk 로 그림을 정하고, 그릴 필요가 없으면 false
   * @param {(drew:boolean) => void} [d.after]  그린 뒤
   * @param {boolean} [d.tool]  흔들림과 마우스 기울임을 끈다
   * @param {boolean} [d.lab]  홈의 그림을 무대 가운데로 모은다
   * @param {number} [d.dim]  0~1. 그림을 그만큼 어둡게 한다
   * @param {() => void} [d.restore]  그래픽 장치가 초기화되어 그림을 다시 올려야 할 때
   */
  use(d) { const was = !!st.to; driver = d; sync(); return was },
  /* 화면이 사라질 때 부른다. 다음 화면이 들어올 때까지 지금 그림을 그대로 두고, 그 화면이 use 를 부르지 않으면 무대를 숨긴다 */
  release(d) {
    if (driver !== d) return
    // after 가 없으면 frame 이 그림을 그리지 않는다
    const rest = { frame: () => true, after() {}, tool: d.tool, lab: d.lab, dim: d.dim }
    driver = rest
    pageEntered().then(() => { if (driver === rest) { driver = null; sync() } })
  },

  startShapes,

  /* 그림 하나를 올린다. pic 은 { mode, prog, view(asp), color }. view 는 [좌우 각도, 위아래 각도, 크기, 옮긴 x, 옮긴 y, 밝기, 점 크기] */
  put(key, data, pic) {
    version++
    pictures.set(key, { ...pictures.get(key), ...pic })
    renderer?.put(key, data)
  },
  patch(key, data) { version++; renderer?.patch(key, data) },
  setProg(key, prog) { const p = pictures.get(key); if (p) p.prog = prog },
  /* 그림의 시점을 지금 값으로 굳힌다. 다음 그림으로 옮겨 가는 동안 앞 그림이 움직이지 않는다 */
  freeze(key, view) { const p = pictures.get(key); if (p) p.view = () => view },
  nextLabKey() { labKey = 1 - labKey; return `L${labKey}` },
  size: () => [pin?.clientWidth || 1, pin?.clientHeight || 1],
  pinRect: () => pin.getBoundingClientRect(),
  look(name, on) { pin?.classList.toggle(name, on) },
}

/* 셰이더와 같은 식으로 점 하나의 화면 위치(px)를 구한다. 흔들림과 마우스 기울임이 없을 때만 맞는다 */
export function project([x, y, z], v, w, h) {
  const c = Math.cos(v[0]), s = Math.sin(v[0]), C = Math.cos(v[1]), S = Math.sin(v[1])
  const a = c * x - s * z, b = s * x + c * z, u = (C * y - S * b) * v[2], q = 3.4 / (3.4 - (S * y + C * b) * v[2]), A = w / h
  return [(a * v[2] * q + v[3] * A + A) / (2 * A) * w, (1 - (u * q + v[4])) / 2 * h]
}

// 실험 페이지의 그림을 헤드리스 확인 스크립트가 읽을 수 있게 개발 서버에서만 내놓는다
if (import.meta.env.DEV && typeof window !== 'undefined') window.__stage = { stage, stageState, has }
