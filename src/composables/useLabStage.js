// 실험 페이지 하나를 점 무대에 잇는다.
import { onBeforeUnmount, onMounted } from 'vue'
import { project, stage } from '../stage/stage.js'
import { clamp } from '../stage/points.js'

const TILT = [0.02, 1.45] // 위아래 각도의 범위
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
 * @param {Function} [plot.down]  누른 순간. plot.drag 는 끄는 동안, plot.hover 는 가리키는 동안(벗어나면 null)
 * @param {(e:KeyboardEvent) => boolean} [plot.key]  무대에 초점이 있을 때의 키. true 를 돌려주면 처리한 것으로 본다
 * @param {() => void} [plot.restore]  그래픽 장치가 초기화되어 그림을 다시 올려야 할 때
 * @returns {{ redraw: (data:Float32Array, morph?:boolean) => void, patch: (data:Float32Array) => void, resetOrbit: () => void, calm: boolean }}
 */
export function useLabStage(slotRef, plot) {
  let key = null, orbit = [0, 0], shown = null, grab = null, inkSig = null
  const ctx = { tool: false, lab: true }
  const picture = () => ({ mode: plot.mode, color: plot.lab, view })

  function view() {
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
      if (p !== null && p !== undefined) stage.setProg(key, p)
      ctx.done = stage.walk(key, dt)
      return stage.pinRect().bottom > 0
    },
    after(drew) {
      if (!plot.ink || !slotRef.value) return
      // 그림이 자리를 잡고 흔들림이 멎은 뒤에만 겹쳐 그린다. 그 전에는 위치가 맞지 않는다
      const settled = stage.state.docked && ctx.done && !stage.state.sway && stage.state.fade > 0.5
      const sig = JSON.stringify([settled, size(), plot.inkKey?.()])
      if (!drew && sig === inkSig) return
      inkSig = sig
      drawInk(settled)
    },
    restore: () => plot.restore?.(),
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
    if (grab && e.type === 'pointerup' && grab.far < 5) plot.press?.(...xy(e), pr)
    grab = null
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
  })
  onBeforeUnmount(() => {
    if (key) stage.freeze(key, shown || view())
    stage.release(driver)
  })

  return { redraw, patch: (data) => key && stage.patch(key, data), resetOrbit: () => { orbit = [0, 0] }, calm: stage.calm }
}
