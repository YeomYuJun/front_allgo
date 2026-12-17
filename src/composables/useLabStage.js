// 실험 페이지 하나를 점 무대에 잇는다.
import { onBeforeUnmount, onMounted } from 'vue'
import { POINTS, project, stage } from '../stage/stage.js'
import { clamp } from '../stage/points.js'
import { MODE } from '../stage/shaders.js'
import { pointsFrom } from '../stage/flat/picture.js'
import { fillView } from '../stage/plots/plane.js'
import { bg } from '../lib/theme.js'

const TILT = [0.02, 1.45] // 위아래 각도의 범위
const ALL_ON = 9 // 점이 모두 켜진 켜짐 값
const KEY_TURN = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }

/**
 * @param {import('vue').Ref} slotRef  StageSlot 의 ref
 * @param {object} plot
 * @param {string} plot.lab  실험 key(강조색을 고르는 데 쓴다)
 * @param {number} plot.mode  shaders.js 의 MODE
 * @param {() => number[]} plot.view  [좌우 각도, 위아래 각도, 크기, 옮긴 x, 옮긴 y, 밝기]
 * @param {number} [plot.wide]  그림의 가로세로 비. 무대가 이보다 좁으면 그만큼 줄인다
 * @param {boolean} [plot.orbit]  끌거나 방향키로 돌린다
 * @param {(dt:number, calm:boolean, clock:number) => number|null} [plot.tick]  매 프레임. 켜짐 값(셰이더의 진행)을 돌려준다
 * @param {(ctx:CanvasRenderingContext2D, pr:Function) => void} [plot.ink]  겹치는 글자와 표시. pr 은 무대 좌표를 px 로 바꾼다
 * @param {() => any} [plot.inkKey]  점 그림은 그대로인데 겹친 표시만 바뀌었는지 알리는 값
 * @param {(x:number, y:number, pr:Function) => void} [plot.press]  끌지 않고 눌렀다 뗌
 * @param {Function} [plot.down]  누른 순간. plot.drag 는 끄는 동안, plot.up 은 뗀 순간, plot.hover 는 가리키는 동안(벗어나면 null)
 * @param {(e:KeyboardEvent) => boolean} [plot.key]  무대에 초점이 있을 때의 키. true 를 돌려주면 처리한 것으로 본다
 * @param {(ctx:CanvasRenderingContext2D, w:number, h:number) => void} [plot.paint]  정면 그림. 무대를 덮는 2D 캔버스에 전부 그린다.
 *   점 그림은 들어오고 나갈 때만 보이고 mode, view, ink 는 쓰지 않는다. 처음 그릴 것이 생기면 enter 를 부르고, 바뀐 것은 inkKey 로 알린다
 * @param {() => void} [plot.restore]  그래픽 장치가 초기화되어 그림을 다시 올려야 할 때
 * @returns {{ redraw: (data:Float32Array, morph?:boolean) => void, patch: (data:Float32Array) => void, enter: () => void, resetOrbit: () => void, calm: boolean }}
 */
export function useLabStage(slotRef, plot) {
  const flat = !!plot.paint
  let key = null, orbit = [0, 0], shown = null, grab = null, inkSig = null, ready = false, pixels = null, share = 0
  const ctx = { tool: false, lab: true }
  const picture = () => ({ mode: flat ? MODE.order : plot.mode, color: plot.lab, view })

  function view() {
    if (flat) return (shown = fillView(share, POINTS))
    const v = plot.view(), [w, h] = stage.size()
    shown = [v[0] + orbit[0], clamp(v[1] + orbit[1], ...TILT), v[2] * Math.min(1, w / h / (plot.wide || 1.7)), v[3], v[4], v[5]]
    return shown
  }
  const size = () => { const el = slotRef.value.ink; return [el.clientWidth, el.clientHeight] }
  const pr = (p) => project(p, view(), ...size())

  /* 새 그림을 올린다. morph 면 앞 그림의 점이 새 그림으로 옮겨 간다 */
  function redraw(data, morph = false) {
    if (!key || (morph && !stage.calm)) {
      if (key) stage.freeze(key, shown || view())
      key = stage.nextLabKey()
      stage.setProg(key, null)
    }
    stage.put(key, data, picture())
  }

  // 무대의 면을 칠하고 그 위에 정면 그림을 그린다
  function paint(c, w, h) { c.fillStyle = bg(); c.fillRect(0, 0, w, h); plot.paint(c, w, h) }
  /* 정면 그림을 점으로 바꿔 올린다 */
  function points(morph) {
    const got = pointsFrom(POINTS, ...size(), paint)
    share = got.share
    redraw(got.data, morph)
  }

  // 점이 자리를 잡으면 그 위로 캔버스가 나타난다. 그 뒤로 바뀐 것은 캔버스에만 그린다
  function drawFlat() {
    const el = slotRef.value?.ink, c = key && (ready || (ctx.done && stage.state.docked)) ? el?.getContext('2d') : null
    if (!c) return
    const d = window.devicePixelRatio || 1, want = size().map((v) => Math.round(v * d))
    const [w, h] = pixels && pixels.every((v, i) => Math.abs(v - want[i]) < 2) ? pixels : want, sig = JSON.stringify([w, h, d, plot.inkKey?.()])
    if (sig === inkSig) return
    inkSig = sig
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
    c.setTransform(d, 0, 0, d, 0, 0)
    paint(c, w / d, h / d)
    if (!ready) { ready = true; el.classList.add('ready') }
  }
  // 배율이 정수가 아니면 요소의 크기가 화소와 딱 맞지 않는다. 브라우저가 실제로 쓰는 화소 수를 받아 캔버스를 만든다
  const watcher = flat && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(([e]) => {
    const b = e.devicePixelContentBoxSize?.[0]
    pixels = b ? [b.inlineSize, b.blockSize] : null
  }) : null

  function turn(dx, dy) {
    const v = plot.view()
    orbit = [orbit[0] + dx, clamp(orbit[1] + dy, TILT[0] - v[1], TILT[1] - v[1])]
  }

  function drawInk(settled) {
    const el = slotRef.value?.ink
    if (!el) return
    const d = Math.min(window.devicePixelRatio || 1, 2), [w, h] = size(), c = el.getContext('2d')
    if (!c) return
    if (el.width !== Math.round(w * d) || el.height !== Math.round(h * d)) { el.width = Math.round(w * d); el.height = Math.round(h * d) }
    c.setTransform(d, 0, 0, d, 0, 0)
    c.clearRect(0, 0, w, h)
    if (settled) plot.ink(c, pr)
  }

  const driver = {
    get tool() { return ctx.tool },
    lab: true,
    frame(dt, clock) {
      ctx.tool = !!key
      if (!key) return true
      const p = plot.tick ? plot.tick(dt, stage.calm, clock) : null
      if (flat) stage.setProg(key, ALL_ON)
      else if (p !== null && p !== undefined) stage.setProg(key, p)
      ctx.done = stage.walk(key, dt)
      return stage.pinRect().bottom > 0
    },
    after(drew) {
      if (flat) { drawFlat(); return }
      if (!plot.ink || !slotRef.value) return
      // 그림이 자리를 잡고 흔들림이 멎은 뒤에만 겹쳐 그린다. 그 전에는 위치가 맞지 않는다
      const settled = stage.state.docked && ctx.done && !stage.state.sway && stage.state.fade > 0.5
      const sig = JSON.stringify([settled, size(), plot.inkKey?.()])
      if (!drew && sig === inkSig) return
      inkSig = sig
      drawInk(settled)
    },
    restore: () => (flat ? key && points(false) : plot.restore?.()),
  }

  const xy = (e) => { const r = slotRef.value.ink.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  function onDown(e) {
    if (!key || e.button > 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    grab = { x: e.clientX, y: e.clientY, orbit: [...orbit], far: 0 }
    plot.down?.(...xy(e), pr)
  }
  function onMove(e) {
    if (!key) return
    if (grab) {
      const x = e.clientX - grab.x, y = e.clientY - grab.y
      grab.far = Math.max(grab.far, Math.hypot(x, y))
      if (plot.orbit) { orbit = [...grab.orbit]; turn(x * 0.006, y * 0.005) } else plot.drag?.(...xy(e), pr)
    }
    plot.hover?.(...xy(e), pr)
  }
  function onUp(e) {
    if (!grab) return
    if (e.type === 'pointerup' && grab.far < 5) plot.press?.(...xy(e), pr)
    grab = null
    plot.up?.()
  }
  const onLeave = () => plot.hover?.(null)
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target !== e.currentTarget) return
    if (plot.key?.(e)) { e.preventDefault(); return }
    const t = plot.orbit && KEY_TURN[e.key]
    if (t) { e.preventDefault(); turn(...t) }
  }
  const EVENTS = { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: onUp, pointerleave: onLeave, keydown: onKey }

  onMounted(() => {
    const { slot, surface } = slotRef.value
    for (const n in EVENTS) surface.addEventListener(n, EVENTS[n])
    const fly = stage.use(driver) && !stage.state.docked
    stage.dock(slot, fly)
    try { watcher?.observe(slotRef.value.ink, { box: 'device-pixel-content-box' }) } catch { /* 이 크기를 알려 주지 않는 브라우저는 배율로 계산한다 */ }
  })
  onBeforeUnmount(() => {
    watcher?.disconnect()
    // 나갈 때는 지금 그림과 같은 점에서 다음 화면으로 이어진다
    if (ready) points(false)
    if (key) stage.freeze(key, shown || view())
    stage.release(driver)
  })

  return { redraw, patch: (data) => key && stage.patch(key, data), enter: () => points(true), resetOrbit: () => { orbit = [0, 0] }, calm: stage.calm }
}
