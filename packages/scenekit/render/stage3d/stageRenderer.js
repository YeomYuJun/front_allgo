// 무대 렌더러(3차원). frameLab 의 renderer 계약 { draw(ctx, view), stat(view) } 에 hit, sceneAt, toCanvas 를 더한 것으로 kitRenderer 와 같은 자리에 쓴다.
// 장면 노드는 model.js 의 장면 모델이 만든다. 구성 줄마다(축이 셋인 값은 층마다) 판 하나(plateView.js)를 세계 좌표에 놓는다.
// 노드와 판은 스프링(spring.js)으로 움직이고, 재질은 look.js, 카메라 범위와 평면-입체 연출은 motion.js 가 맡는다.
// 세계 좌표: 장면 px 에 UNIT 을 곱한다. x 오른쪽, y 위, z 보는 쪽. 평면 구조는 z = 0 의 판 한 장이다.

import * as THREE from 'three'
import { createSceneModel } from '../model.js'
import { createSprings } from '../spring.js'
import { advanceSpring, createVectorSpring } from '../../gfx/springs.js'
import { createPicker } from '../../gfx/pick.js'
import { zOrder } from '../draw.js'
import { contains } from '../hit.js'
import { prefersReducedMotion } from '../motion.js'
import { directOn, refsOf, focusSet, applyFocus } from '../../scene/direct.js'
import { emphasisLift, splitPlates, liftOf } from '../../scene/depth.js'
import { createStage } from './stage.js'
import { signature } from './plateGeometry.js'
import { createPlateView } from './plateView.js'
import { createLook } from './look.js'
import { probeScene, frameBoxes, centerOf, boundsCenter, arrangePlates, stackPlates, framePoints, VIEW_DEEP, VIEW_FLAT, VIEW_FLOOR, readableOrbit, liftScale, gapScale, tiltOf, flatPose, createCameraMotion } from './motion.js'
import { createSolids } from './solids.js'
import { screenItems, screenOcclusion } from './screenText.js'
import { createLabelLayer, viewProjection } from '../../gfx/labelLayer.js'
import { screenLength } from '../../gfx/labels.js'
import { supportsLiveDom, createLiveDom } from './liveDom.js'

// 장면 1px 의 세계 길이
export const UNIT = 0.01
// 판 그림의 여백(px)
const PLATE_PAD = 10
// 층 사이 간격: 판의 짧은 변에 대한 비율과 px 범위
const SHEET_GAP = 0.17, SHEET_GAP_MIN = 28, SHEET_GAP_MAX = 84
// 포인터로 가리킬 수 있는 판의 불투명도 하한
const PICK_OPACITY = 0.35
// 흐린 층을 눌러 앞으로 가져올 때 보는 불투명도 하한(또렷한 판이 없는 자리에서만)
const FAINT_PICK = 0.04
// 판의 벌림과 불투명도 스프링(각진동수, 감쇠비)
const PLATE_W = 13, PLATE_ZETA = 1
// 높이 배수 스프링: 휠과 슬라이더, 처음 열 때
const DEPTH_W = 13, OPEN_W = 9, DEPTH_ZETA = 1
// 높이 배수가 이만큼 안으로 다가오면 목표값에 붙인다
const DEPTH_REST = 5e-3
// 휠 한 단위(deltaY)가 바꾸는 높이 배수와 Ctrl+휠의 확대 비율
const WHEEL_DEPTH = 0.0011, WHEEL_ZOOM = 0.002
const DEPTH_MAX = 2
const TILT_DONE = 0.999
// 평면 근처에서 끌 때: 끈 거리 1px 마다 올리는 높이 배수와 올리는 상한
const DRAG_DEPTH_RATE = 0.005, DRAG_DEPTH_GOAL = 1
// 평면 쪽 끌기의 회전 배율(궤도 조작에 대한 비율). 160px 끌기가 처음 입체 자세 근처(방위각 20~30도)에 머문다
const FLAT_TURN = 0.3
// 이보다 평면에 가까울 때 시작한 끌기는 정면에서부터 돈다
const FLAT_START = 0.02
// 끌기를 놓은 뒤 읽기 좋은 각도로 맞추는 스프링의 각진동수(1/초, 감쇠비 1)
const SNAP_W = 5
// 살아 있는 DOM 판과 줄 상자 사이 간격(px), 높이 배수 1 에서 카메라 쪽으로 여는 각(라디안)
const DOM_GAP = 40
const DOM_OPEN = 0.35
// 화면 공간 글자: 카메라를 끄는 동안의 불투명도, 그 값으로 다가가는 비율(1/초), 가려짐을 볼 때 글자 앞에서 덜 보는 길이(세계)
const LABEL_DRAG_FADE = 0.35, LABEL_FADE_RATE = 12, LABEL_OCCLUDE_EPS = 0.02

export function supportsStage() {
  if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') return false
  try { return !!document.createElement('canvas').getContext('webgl2') } catch { return false }
}

/*
 * opts: { depth(높이 배수, 기본 1), onMount(glCanvas), onDepth(v)(휠로 높이 배수를 바꿨을 때) }
 * 반환: frameLab renderer + { hit, sceneAt, toCanvas, setDepth, depth, resetView, attachDom, detachDom, dispose, is3d }
 */
export function createStageRenderer(opts = {}) {
  const model = createSceneModel()
  const springs = createSprings()
  const look = createLook()
  const solids = createSolids()
  let stage = null, glCanvas = null, host = null, plateCtx = null, cam = null
  let c = null, shown = []
  // emphasisLift 를 적용한 장면과 그 원본(model.decorated 결과)
  let lifted = [], liftedFor = null
  // shown 을 만든 스프링 출력, head, 기록. 셋이 같으면 shown 을 다시 만들지 않는다
  let shownFrom = null, shownHead = null, shownC = null
  // sync 가 shown 에서 나눈 판(같은 shown 이면 다시 나누지 않는다)
  let plateCache = null, plateFor = null
  // depth 는 목표 높이 배수, shownDepth 는 지금 보이는 값(스프링)
  let depth = typeof opts.depth === 'number' ? opts.depth : 1
  const shownDepth = { x: depth, v: 0 }
  let opening = false, depthMoving = false, tilt = 1, plateMoving = false
  // 범위를 막 새로 맞췄는지, 평면 쪽 카메라를 놓은 화면 크기
  let justFramed = false, placedFor = ''
  // 지난 draw 의 카메라 자리와 바라보는 점, 그 뒤로 카메라가 움직였는지
  let lastCam = null, camMoving = false
  // 화면 공간 글자층, 글자 불투명도, 카메라를 끄는 중인지, 지난 글자 그리기 시각, 그린 글자 수
  let labelLayer = null, labelFade = 1, dragging = false, labelT = 0, labelCount = 0
  // 평면 근처에서 시작한 끌기({ last: [x, y] }), 끌기를 놓은 뒤 각도 맞춤을 기다리는지, 맞추는 중인 궤도 각 스프링
  let flatDrag = null, snapPending = false, snap = null
  let layoutKey = null, origin = { x: 0, y: 0 }
  // 눕는 줄 번호와 누운 판 뒤로 옮기는 선 줄의 자리(motion.js 의 arrangePlates)
  let arrange = { upLines: new Set(), moves: new Map() }
  let lastT = 0
  let dragged = false
  let pointer = null
  // 판 id -> { view(판 보기), focus, sig, x, baseY, up, off({ x, v }), op({ x, v }), targetZ, targetOpacity, placed }
  const views = new Map()
  // 줄 번호 -> 사용자가 눌러 앞으로 가져온 층 번호
  const peek = new Map()
  const picker = createPicker()
  const lineRes = new THREE.Vector2(1, 1)
  const detach = []
  // 살아 있는 DOM 판: liveDom 인스턴스, 붙인 요소 { el, item, group, mesh, w, h }, 무대가 생기기 전에 받은 요소
  let live = null, dom = null, pendingDom = null

  function forward(type, e) {
    if (!host) return
    host.dispatchEvent(new MouseEvent(type, { clientX: e.clientX, clientY: e.clientY, bubbles: true }))
  }

  function mount(canvas2d) {
    host = canvas2d
    const parent = canvas2d.parentElement
    glCanvas = document.createElement('canvas')
    glCanvas.className = 'sk-stage'
    Object.assign(glCanvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', touchAction: 'none', outline: 'none' })
    if (parent) {
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative'
      parent.insertBefore(glCanvas, canvas2d.nextSibling)
    }
    stage = createStage(glCanvas, { maxAzimuth: 1.25, maxPolar: 1.25 })
    stage.controls.enablePan = true
    stage.controls.screenSpacePanning = true
    // 휠은 높이 배수에 쓰고 확대는 Ctrl+휠로 직접 한다
    stage.controls.enableZoom = false
    cam = createCameraMotion(stage)
    look.attach(stage)
    plateCtx = { stage, look, unit: UNIT }
    // 처음 열면 평면에서 목표 높이까지 한 번 벌어진다
    if (!prefersReducedMotion()) { shownDepth.x = 0; opening = true }
    const on = (el, type, fn, o) => { el.addEventListener(type, fn, o); detach.push(() => el.removeEventListener(type, fn, o)) }
    let downAt = null
    on(glCanvas, 'pointerdown', (e) => {
      downAt = [e.clientX, e.clientY]; dragged = false
      // 평면 쪽(궤도 조작이 꺼진 동안)에서 왼쪽 단추로 시작한 끌기는 무대가 직접 받는다
      if (e.button === 0 && tilt < TILT_DONE) {
        flatDrag = { last: [e.clientX, e.clientY], fresh: tilt < FLAT_START }
        snap = null; snapPending = false
      }
    })
    on(glCanvas, 'pointermove', (e) => {
      if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) dragged = true
      const r = glCanvas.getBoundingClientRect()
      pointer = [e.clientX - r.left, e.clientY - r.top]
      if (flatDrag && (e.buttons & 1)) {
        const dx = e.clientX - flatDrag.last[0], dy = e.clientY - flatDrag.last[1]
        flatDrag.last = [e.clientX, e.clientY]
        if (dragged) {
          // 평면에서 시작한 끌기는 정면에서부터 돈다(기억해 둔 입체 자세의 방향을 쓰지 않는다)
          if (flatDrag.fresh) { flatDrag.fresh = false; cam.faceFront() }
          dragFromFlat(dx, dy, r.height || 1)
        }
      }
      if (!e.buttons) forward('mousemove', e)
    })
    on(glCanvas, 'pointerup', () => {
      downAt = null
      if (flatDrag) { flatDrag = null; dragging = false; if (dragged) snapPending = true; stage.invalidate() }
    })
    on(glCanvas, 'pointerleave', (e) => { pointer = null; forward('mouseleave', e) })
    on(glCanvas, 'click', (e) => {
      if (dragged) return
      // 또렷한 판(불투명도 PICK_OPACITY 이상)을 먼저 본다. 앞에 온 층이나 층이 없는 판이면 원래 캔버스의 클릭(칸 고르기)으로 넘기고,
      // 다른 층이면 그 층을 앞으로 가져온다. 또렷한 판이 없는 자리에서만 흐린 층(0.04 이상)을 눌러 앞으로 가져올 수 있다
      const r = glCanvas.getBoundingClientRect()
      const x = e.clientX - r.left, y = e.clientY - r.top
      const got = pickPlate(x, y, PICK_OPACITY) || pickPlate(x, y, FAINT_PICK)
      if (got && got.view.sheet !== null) {
        const cur = peek.has(got.view.line) ? peek.get(got.view.line) : focusSheetOf(got.view.line)
        if (got.view.sheet !== cur) { peek.set(got.view.line, got.view.sheet); stage.invalidate(); return }
      }
      forward('click', e)
    })
    on(glCanvas, 'dblclick', () => resetView())
    on(glCanvas, 'wheel', onWheel, { passive: false })
    // 면에 속하지 않는 글자는 무대 위 2차원 글자층에 그린다. 카메라를 끄는 동안은 흐리게 한다
    if (parent) {
      labelLayer = createLabelLayer(parent)
      on(stage.controls, 'start', () => { dragging = true; snap = null; snapPending = false; stage.invalidate() })
      on(stage.controls, 'end', () => { dragging = false; if (dragged) snapPending = true; stage.invalidate() })
      detach.push(stage.onAfterRender(drawLabels))
    }
    if (typeof opts.onMount === 'function') opts.onMount(glCanvas)
  }

  /* 휠: 높이 배수를 바꾼다. 끝에 닿아 더 바뀌지 않으면 페이지 스크롤로 넘긴다. Ctrl+휠은 입체 자세에서 확대 */
  function onWheel(e) {
    if (e.ctrlKey) {
      e.preventDefault()
      if (tilt >= TILT_DONE && !depthMoving) cam.dolly(Math.exp(e.deltaY * WHEEL_ZOOM))
      return
    }
    const next = Math.max(0, Math.min(DEPTH_MAX, depth + e.deltaY * WHEEL_DEPTH))
    if (next === depth) return
    e.preventDefault()
    depth = next
    if (stage) stage.invalidate()
    if (typeof opts.onDepth === 'function') opts.onDepth(depth)
  }

  function focusSheetOf(line) {
    for (const e of views.values()) if (e.view.line === line && e.view.sheet !== null && e.focus) return e.view.sheet
    return null
  }

  function removeView(id) {
    const e = views.get(id)
    if (!e) return
    views.delete(id)
    e.view.dispose()
  }

  /* 판 보기를 찾거나 만든다. 상자 크기가 바뀌었으면 지우고 새로 만든다 */
  function ensureView(id, plate, box) {
    let e = views.get(id)
    if (e && (Math.abs(e.view.box.w - box.w) > 0.5 || Math.abs(e.view.box.h - box.h) > 0.5)) { removeView(id); e = null }
    if (e) { e.view.box = box; return e }
    const view = createPlateView(plateCtx, { id, line: plate.line, sheet: plate.sheet, face: plate.face, box })
    view.setLineResolution(lineRes.x, lineRes.y)
    e = { view, focus: plate.focus, sig: null, x: 0, baseY: 0, up: false, off: { x: 0, v: 0 }, op: { x: 1, v: 0 }, targetZ: 0, targetOpacity: 1, placed: false }
    views.set(id, e)
    return e
  }

  function boxFor(plate, W, H) {
    const b = model.lineBoxes(W, H)[plate.line]
    if (b) return { x: b.x - PLATE_PAD, y: b.y - PLATE_PAD, w: b.w + 2 * PLATE_PAD, h: b.h + 2 * PLATE_PAD }
    return null
  }

  /* 층이 있는 줄에서 sheet 가 없는 노드(띠, 포인터 등)의 판을 그 줄의 앞에 온 층 판에 합친다. 같은 자리에 판 두 장이 겹치지 않게 한다 */
  function mergeLoose(plates) {
    const focus = new Map()
    for (const [id, p] of plates) if (p.sheet !== null && p.focus) focus.set(p.line, id)
    for (const [id, p] of [...plates]) {
      if (p.sheet !== null || !focus.has(p.line)) continue
      const into = plates.get(focus.get(p.line))
      into.nodes = [...into.nodes, ...p.nodes]
      if (p.face && !into.face) into.face = p.face
      plates.delete(id)
    }
    return plates
  }

  function sync(W, H, dt) {
    if (shown !== plateFor) { plateFor = shown; plateCache = mergeLoose(splitPlates(shown)) }
    const plates = plateCache
    const e0 = shownDepth.x
    const lift = liftScale(e0)
    // 줄마다 그리는 층(ghost 가 아닌 층)과 층 번호 목록
    const focusOf = new Map(), sheetsOf = new Map()
    for (const p of plates.values()) {
      if (p.sheet === null) continue
      if (p.focus) focusOf.set(p.line, p.sheet)
      if (!sheetsOf.has(p.line)) sheetsOf.set(p.line, [])
      sheetsOf.get(p.line).push(p.sheet)
    }
    for (const list of sheetsOf.values()) list.sort((a, b) => a - b)
    const seen = new Set()
    for (const [id, plate] of plates) {
      const box = boxFor(plate, W, H)
      if (!box || box.w < 2 || box.h < 2) continue
      seen.add(id)
      const e = ensureView(id, plate, box)
      e.focus = plate.focus
      if (plate.sig === undefined) plate.sig = signature(plate.nodes)
      const sig = plate.sig ^ Math.round(lift * 1000)
      if (sig !== e.sig) { e.sig = sig; e.view.update(plate.nodes, lift); stage.invalidate() }
      // 자리: 줄 상자의 가운데. 층은 앞으로 온 층을 z = 0 에 두고 번호 차이만큼 앞뒤로 벌린다
      const cx = (box.x + box.w / 2 - origin.x) * UNIT, cy = (origin.y - box.y - box.h / 2) * UNIT
      // 눕힘은 줄 단위다. 그 줄에 face 'up' 인 노드가 있으면 그 줄의 판은 모두 바닥에 눕고 층은 위아래로 쌓는다
      const up = arrange.upLines.has(plate.line) || plate.face === 'up'
      const move = up ? null : arrange.moves.get(plate.line)
      e.moveY = move ? move.y : null
      e.moveZ = move ? move.z : 0
      let z = 0, op = 1
      if (plate.sheet !== null) {
        const f = peek.has(plate.line) ? peek.get(plate.line) : focusOf.has(plate.line) ? focusOf.get(plate.line) : plate.sheet
        const list = sheetsOf.get(plate.line)
        const u = list.length > 1 ? list.indexOf(plate.sheet) / (list.length - 1) : 1
        const open = gapScale(e0, u)
        const gap = Math.max(SHEET_GAP_MIN, Math.min(SHEET_GAP_MAX, Math.min(box.w, box.h) * SHEET_GAP)) * UNIT * open
        const d = plate.sheet - f
        z = d * gap
        op = d === 0 ? 1 : open <= 0.05 ? 0 : d > 0 ? 0.05 : Math.max(0.25, 0.78 - 0.07 * (-d - 1))
      }
      e.x = cx
      e.baseY = cy
      e.up = up
      e.targetZ = z
      e.targetOpacity = op
      e.view.setRenderOrder(plate.sheet === null ? 0 : plate.sheet * 4)
      if (!e.placed) { e.placed = true; e.off = { x: z, v: 0 }; e.op = { x: op, v: 0 } }
    }
    for (const id of [...views.keys()]) if (!seen.has(id)) { removeView(id); stage.invalidate() }

    // 판의 벌림과 불투명도를 스프링으로 목표에 다가가게 한다
    const still = prefersReducedMotion()
    plateMoving = false
    for (const e of views.values()) {
      // 처음 벌어지는 동안은 높이 배수가 이미 스프링이므로 판은 목표를 바로 따른다(처음 움직임의 길이가 층 수와 무관하다)
      if (still || opening) { e.off = { x: e.targetZ, v: 0 }; e.op = { x: e.targetOpacity, v: 0 } } else {
        const a = advanceSpring(e.off, e.targetZ, dt, PLATE_W, PLATE_ZETA)
        const b = advanceSpring(e.op, e.targetOpacity, dt, PLATE_W, PLATE_ZETA)
        if (a || b) { plateMoving = true; stage.invalidate() }
      }
      // 바닥에 눕는 판과 누운 판 뒤로 옮기는 선 판은 평면 쪽으로 갈수록 2차원 자리로 돌아온다
      const t = tiltOf(e0)
      const y = e.moveY === null || e.moveY === undefined ? e.baseY : e.baseY + (e.moveY - e.baseY) * t
      e.view.setPose({ x: e.x, y, offset: e.off.x + (e.moveZ || 0) * t, opacity: Math.max(0, Math.min(1, e.op.x)), up: e.up, lay: e.up ? t : 0 })
    }
  }

  /* 궤도 조작이 허용하는 각의 범위(gfx 카메라의 OrbitControls 설정) */
  function orbitLimits() {
    const c = stage.controls
    return { minTheta: c.minAzimuthAngle, maxTheta: c.maxAzimuthAngle, minPhi: c.minPolarAngle, maxPhi: c.maxPolarAngle }
  }

  /*
   * 평면 쪽에서 끈 만큼 높이 배수를 기본값 쪽으로 올리고, 입체 자세를 끈 방향으로 돌린다.
   * 회전은 궤도 조작의 FLAT_TURN 배다. 방위각은 궤도 조작과 같은 방향이고, 극각은 위로 끌면 위에서 내려다보는 쪽으로 가며 정면(90도)을 넘지 않는다
   */
  function dragFromFlat(dx, dy, h) {
    dragging = true
    const next = Math.min(Math.max(depth, DRAG_DEPTH_GOAL), depth + Math.hypot(dx, dy) * DRAG_DEPTH_RATE)
    if (next !== depth) { depth = next; if (typeof opts.onDepth === 'function') opts.onDepth(depth) }
    const lim = orbitLimits()
    cam.turn((-2 * Math.PI * dx * FLAT_TURN) / h, (2 * Math.PI * dy * FLAT_TURN) / h, { ...lim, maxPhi: Math.min(lim.maxPhi, Math.PI / 2) })
    // 이미 입체 자세에 닿아 카메라를 섞지 않는 동안에는 돌린 자세를 바로 놓는다
    if (tilt >= TILT_DONE && !depthMoving) cam.placePose()
    stage.invalidate()
  }

  /*
   * 끌기를 놓은 뒤: 보이는 판 대부분이 시선과 60도를 넘게 기울어 있으면 가장 가까운 읽기 좋은 궤도 각으로 맞춘다.
   * 움직임 줄이기 설정이면 움직이지 않고 바로 놓는다
   */
  function startSnap() {
    // 궤도 조작의 감쇠로 남은 회전을 한 번에 적용해 비운다. 남겨 두면 맞춘 뒤에 카메라를 다시 민다
    const c = stage.controls
    if (c.enableDamping) { c.enableDamping = false; c.update(); c.enableDamping = true }
    const normals = []
    for (const e of views.values()) if (e.op.x >= PICK_OPACITY && e.view.group.visible) normals.push(e.up ? [0, 1, 0] : [0, 0, 1])
    const [theta, phi] = cam.orbit()
    const goal = readableOrbit(normals, theta, phi, orbitLimits())
    if (!goal) return
    if (prefersReducedMotion()) { cam.setOrbit(...goal); return }
    snap = createVectorSpring([theta, phi], { w: SNAP_W, zeta: 1, rest: 1e-4 })
    snap.set(goal)
  }

  /* 높이 배수를 목표로 움직이고, 입체 자세가 아니면 평면 자세와 섞어 카메라를 놓는다 */
  function stepDepth(view, dt) {
    const prevTilt = tilt
    if (prefersReducedMotion()) { shownDepth.x = depth; shownDepth.v = 0; depthMoving = false; opening = false } else {
      depthMoving = advanceSpring(shownDepth, depth, dt, opening ? OPEN_W : DEPTH_W, DEPTH_ZETA, DEPTH_REST)
      if (!depthMoving) opening = false
    }
    if (depthMoving) stage.invalidate()
    tilt = tiltOf(shownDepth.x)
    const { W, H } = stage.size()
    const sized = `${W}x${H}`
    // 카메라를 다시 놓는 때: 높이 배수가 움직이는 동안, 범위를 새로 맞춘 뒤, 화면 크기가 바뀐 뒤, 입체 자세에 막 닿았을 때
    const drive = (tilt < TILT_DONE && (depthMoving || justFramed || sized !== placedFor)) || (prevTilt < TILT_DONE && tilt >= TILT_DONE)
    // 입체 자세에서 벗어나기 시작할 때 사용자가 돌려 둔 카메라를 입체 자세로 기억한다
    if (drive && prevTilt >= TILT_DONE && !justFramed) cam.capture()
    justFramed = false
    stage.controls.enabled = tilt >= TILT_DONE
    if (!drive) return
    placedFor = sized
    const flat = flatPose(stage.camera.fov, model.fitFor(view.W, view.H), view.W, view.H, origin, UNIT)
    const c2 = stage.controls
    c2.minDistance = Math.min(c2.minDistance, flat.dist * 0.9)
    c2.maxDistance = Math.max(c2.maxDistance, flat.dist * 1.1)
    cam.drive(flat, tilt)
  }

  /* 그린 뒤에 화면 공간 글자를 다시 그린다. 가려진 글자는 판과 입체에 대한 광선 판정으로 흐리게 한다 */
  function drawLabels() {
    if (!labelLayer || !stage) return
    const { W, H } = stage.size()
    const now = performance.now()
    const dt = labelT ? Math.min(0.1, (now - labelT) / 1000) : 0
    labelT = now
    const goal = dragging ? LABEL_DRAG_FADE : 1
    labelFade = prefersReducedMotion() ? goal : goal + (labelFade - goal) * Math.exp(-LABEL_FADE_RATE * dt)
    if (Math.abs(labelFade - goal) > 0.01) stage.invalidate()
    else labelFade = goal
    const list = solids.labels()
    if (!W || !H || !list.length) { labelLayer.clear(); labelCount = 0; return }
    const cam = stage.camera
    const m = viewProjection(cam)
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize()
    const p = new THREE.Vector3()
    const labels = list.map((l) => ({ ...l, at: l.group.localToWorld(p.set(...l.local)).toArray() }))
    // 장면 1px 이 그 자리에서 화면 몇 px 인지
    const scale = (at) => screenLength(at, [at[0] + right.x * UNIT, at[1] + right.y * UNIT, at[2] + right.z * UNIT], m, W, H)
    const items = screenItems(labels, scale, UNIT)
    const occluders = [...solids.meshes()]
    for (const e of views.values()) if (e.op.x >= PICK_OPACITY && e.view.group.visible) occluders.push(...e.view.meshes())
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1)
    const drawn = labelLayer.draw(items, {
      matrix: m, W, H, dpr, fade: labelFade,
      occluded: screenOcclusion(picker, cam, occluders, LABEL_OCCLUDE_EPS, () => stage.invalidate()),
    })
    labelCount = drawn.length
  }

  /* 캔버스 좌표 (x, y) 에 놓인 가장 앞의 판과 그 판 그림에서의 자리. 불투명도가 minOpacity 미만인 판은 건너뛴다 */
  function pickPlate(x, y, minOpacity = PICK_OPACITY, wantNode = false) {
    if (!stage) return null
    const { W, H } = stage.size()
    if (!W || !H) return null
    const meshes = []
    for (const e of views.values()) {
      if (e.op.x < minOpacity) continue
      meshes.push(...e.view.meshes())
    }
    for (const h of picker.cast(stage.camera, x, y, W, H, meshes)) {
      const v = h.object.userData.view
      if (!v || !h.uv) continue
      const px = v.box.x + h.uv[0] * v.box.w, py = v.box.y + (1 - h.uv[1]) * v.box.h
      if (!wantNode) return { view: v, x: px, y: py }
      // 떠오른 면을 맞혔으면 떠오른 노드에서, 판을 맞혔으면 판의 노드에서 찾는다
      const pool = h.part === 'base' ? v.nodes.filter((n) => liftOf(n) <= 0) : v.tops
      const ordered = zOrder(pool.filter((n) => n.src && (n.opacity ?? 1) > 0))
      for (let i = ordered.length - 1; i >= 0; i--) if (contains(ordered[i], px, py)) return { view: v, x: px, y: py, node: ordered[i] }
    }
    return null
  }

  /* 살아 있는 DOM 판의 자리(장면 px): 줄 상자들의 합친 범위 왼쪽에 위를 맞춘다. 붙인 판이 없으면 null */
  function domBoxFor(boxes) {
    if (!dom || !dom.item || !dom.w || !boxes.length) return null
    let x0 = Infinity, y0 = Infinity
    for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y) }
    return { x: x0 - PLATE_PAD - DOM_GAP - dom.w, y: y0 - PLATE_PAD, w: dom.w, h: dom.h }
  }

  /* 카메라 범위에 넣을 상자들: 줄 상자에 DOM 판 상자를 더한다 */
  function withDom(boxes) {
    const b = domBoxFor(boxes)
    return b ? [...boxes, b] : boxes
  }

  /* DOM 판을 놓는다. 오른쪽 모서리를 축으로 높이 배수에 비례해 카메라 쪽으로 연다(0 이면 평면) */
  function placeDom(W, H) {
    if (!dom || !dom.item) return
    const b = domBoxFor(model.lineBoxes(W, H).filter(Boolean))
    dom.group.visible = !!b
    if (!b) return
    dom.group.position.set((b.x + b.w - origin.x) * UNIT, (origin.y - b.y - b.h / 2) * UNIT, 0)
    dom.group.rotation.y = DOM_OPEN * Math.min(1, shownDepth.x)
  }

  /*
   * el 을 무대 안의 판으로 올린다(코드 패널 등). 지원하지 않는 브라우저면 false 이고 el 은 제자리에 남는다.
   * 무대가 아직 없으면 처음 그릴 때 붙인다. 한 번에 요소 하나만 붙는다
   */
  function attachDom(el) {
    detachDom()
    if (!el || !supportsLiveDom()) return false
    if (!stage || !stage.isReady()) { pendingDom = el; return true }
    if (!supportsLiveDom(stage.backend())) return false
    if (!live) live = createLiveDom(stage)
    const group = new THREE.Group()
    stage.scene.add(group)
    const d = { el, group, mesh: null, w: 0, h: 0, item: null }
    dom = d
    d.item = live.attach(el, {
      onSize({ w, h, texture }) {
        const mat = d.mesh ? d.mesh.material : look.plateMaterial(texture)
        if (mat.map !== texture) { mat.map = texture; mat.needsUpdate = true }
        if (d.mesh) { group.remove(d.mesh); d.mesh.geometry.dispose() }
        const g = new THREE.PlaneGeometry(w * UNIT, h * UNIT)
        // 요소 그림은 위쪽 줄부터 올라가므로 v 를 뒤집어 붙인다
        const uv = g.attributes.uv
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
        d.mesh = new THREE.Mesh(g, mat)
        d.mesh.position.x = (-w * UNIT) / 2
        group.add(d.mesh)
        d.w = w; d.h = h
        layoutKey = null
        stage.invalidate()
        return { mesh: d.mesh, width: w * UNIT, height: h * UNIT }
      },
      onRemove(mesh) { group.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose() },
    })
    if (!d.item) { stage.scene.remove(group); dom = null; return false }
    return true
  }

  /* 붙인 요소를 원래 자리로 돌려놓는다 */
  function detachDom() {
    pendingDom = null
    if (!dom) return
    const d = dom
    dom = null
    if (d.item) d.item.detach()
    if (stage) { stage.scene.remove(d.group); stage.invalidate() }
    layoutKey = null
  }

  /* 확인용: DOM 판의 네 꼭짓점(캔버스 px, 왼쪽 위부터 시계 방향)과 liveDom 횟수. 붙인 판이 없으면 null */
  function domInfo() {
    if (!dom || !dom.mesh || !stage) return null
    const { W, H } = stage.size()
    const hw = (dom.w * UNIT) / 2, hh = (dom.h * UNIT) / 2
    dom.mesh.updateWorldMatrix(true, false)
    const corners = [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]].map(([x, y]) => {
      const p = dom.mesh.localToWorld(new THREE.Vector3(x, y, 0)).project(stage.camera)
      return [Math.round(((p.x + 1) / 2) * W), Math.round(((1 - p.y) / 2) * H)]
    })
    return { corners, size: [dom.w, dom.h], stats: live ? { ...live.stats } : null }
  }

  function disposeDom() {
    detachDom()
    if (live) live.dispose()
    live = null
  }

  function resetView() {
    if (!stage || !c) return
    peek.clear()
    layoutKey = null
    stage.invalidate()
  }

  return {
    is3d: true,

    draw(ctx, view) {
      if (!stage) mount(ctx.canvas)
      // 렌더러 초기화가 끝나기 전에는 판을 만들지 않는다. 끝난 뒤 첫 draw 가 처음 그리는 것처럼 배치한다
      if (!stage.isReady()) return
      if (pendingDom) attachDom(pendingDom)
      const prev = c
      c = model.prepare(view)
      c.W = view.W; c.H = view.H
      if (!view.W || !view.H) return
      const head = Math.min(view.head || 0, c.replay.total)
      if (c !== prev || head !== c.head) peek.clear()
      const now = performance.now()
      const dt = Math.min(0.1, lastT ? (now - lastT) / 1000 : 0)
      lastT = now
      // 같은 장면이면 같은 배열을 넘겨 스프링이 다시 계산하지 않게 한다
      const deco = model.decorated(head, view.W, view.H)
      if (deco !== liftedFor) { liftedFor = deco; lifted = emphasisLift(deco) }
      const scene = lifted
      // 여러 칸이 한 번에 바뀌면 포인터 아래 자리에서 먼 칸일수록 늦게 바뀐다
      let at = null
      if (pointer && c === prev && head !== c.head) { const got = pickPlate(pointer[0], pointer[1]); if (got) at = [got.x, got.y] }
      const moved = springs.frame({ id: c, head, scene, now, playing: !!view.playing, speed: view.speed || 1, reduced: prefersReducedMotion(), origin: at })
      c.head = head
      if (moved !== shownFrom || head !== shownHead || c !== shownC) {
        shownFrom = moved; shownHead = head; shownC = c
        const focus = directOn() && c.record === 'kit' ? focusSet(refsOf(c.comp), c.replay.at(head).touched) : null
        shown = solids.take(applyFocus(moved, focus))
      }

      const key = `${view.W}x${view.H}`
      if (c !== prev || key !== layoutKey || c.layoutFor !== key) {
        layoutKey = key
        c.layoutFor = key
        // 깊이가 있는 장면인지는 고른 프레임들에서 본다. 입체 자세는 높이 배수 1 이상의 장면으로 잡는다
        const hi = Math.max(depth, 1)
        const probe = probeScene(model, c.replay.total, view.W, view.H, hi)
        const lineBoxes = model.lineBoxes(view.W, view.H)
        const all = withDom(lineBoxes.filter(Boolean))
        // 누운 줄과 선 줄이 섞이면 선 줄을 누운 판 뒤로 옮기고, 그 배치의 꼭짓점이 다 들어오게 카메라 거리를 잡는다
        const at = centerOf(all, view.W, view.H)
        const padded = lineBoxes.map((b) => (b ? { x: b.x - PLATE_PAD, y: b.y - PLATE_PAD, w: b.w + 2 * PLATE_PAD, h: b.h + 2 * PLATE_PAD } : null))
        const moves = arrangePlates(padded, probe.upLines, at, UNIT, (line) => (probe.lineLift.get(line) || 0) * UNIT * hi)
        // 위아래로 붙은 선 줄은 위 줄의 판 여백과 떠오른 칸에 가리지 않게 아래 줄을 내린다
        const pitch = (probe.floor ? VIEW_FLOOR : probe.deep ? VIEW_DEEP : VIEW_FLAT).pitch
        for (const [line, m] of stackPlates(padded, probe.upLines, moves, at, UNIT, (l) => (probe.lineLift.get(l) || 0) * hi, pitch)) moves.set(line, m)
        const points = framePoints(padded, probe.upLines, moves, at, UNIT, probe.lifted, hi)
        arrange = { upLines: probe.upLines, moves }
        origin = frameBoxes(stage, all, view.W, view.H, { ...probe, depth: hi, pad: PLATE_PAD, unit: UNIT, points, target: moves.size ? boundsCenter(points) : null })
        cam.capture()
        justFramed = true
        tilt = 1
        for (const e of views.values()) e.sig = null
        stage.renderer.setClearColor(look.clearColor(glCanvas.parentElement), 1)
      }
      const { W, H } = stage.size()
      if (W && H && (lineRes.x !== W || lineRes.y !== H)) {
        lineRes.set(W, H)
        for (const e of views.values()) e.view.setLineResolution(W, H)
      }
      stepDepth(view, dt)
      // 끌기를 놓은 뒤 카메라가 멈추면 읽기 좋은 각도인지 보고, 맞추는 중이면 한 걸음 옮긴다
      if (snap) { const going = snap.step(dt); cam.setOrbit(...snap.value); if (!going) snap = null }
      else if (snapPending && !flatDrag && tilt >= TILT_DONE && !depthMoving && !camMoving) { snapPending = false; startSnap() }
      // 카메라(궤도 조작의 감쇠, 평면-입체 연출)가 지난 draw 뒤로 움직였는지
      const pose = [...stage.camera.position.toArray(), ...stage.controls.target.toArray()]
      camMoving = !lastCam || pose.some((v, i) => Math.abs(v - lastCam[i]) > 1e-5)
      lastCam = pose
      if (springs.moving()) stage.invalidate()
      sync(view.W, view.H, dt)
      solids.sync(plateCtx, views, liftScale(shownDepth.x))
      placeDom(view.W, view.H)
    },

    stat(view) { return model.stat(view) },

    /* (x, y) 에 그려진 노드의 src 에 그 값을 마지막으로 기록한 줄(line)을 더한 것. 없으면 null */
    hit(x, y) {
      const got = solids.pick(stage, x, y) || pickPlate(x, y, PICK_OPACITY, true)
      if (!got || !got.node) return null
      return { ...got.node.src, line: model.lineOf(got.node.src, c ? c.head || 0 : 0) }
    },

    sceneAt(k) { return model.sceneAt(k) },

    /* 장면 좌표 (x, y)(판 위, 높이 0)가 지금 화면에서 놓인 자리 [x, y] */
    toCanvas(x, y) {
      if (!stage) return [x, y]
      const { W, H } = stage.size()
      const p = new THREE.Vector3((x - origin.x) * UNIT, (origin.y - y) * UNIT, 0).project(stage.camera)
      return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H]
    },

    /* 높이 배수 목표(0 이면 모든 높이와 층 간격이 0 이라 평면으로 보인다). 보이는 값은 스프링으로 따라간다 */
    setDepth(v) { depth = Math.max(0, Math.min(DEPTH_MAX, Number(v) || 0)); if (stage) stage.invalidate() },
    depth() { return depth },
    resetView,
    canvas() { return glCanvas },
    /* 무대가 부모 요소에 겹친 캔버스들(무대, 글자층). 2차원으로 바꿀 때 함께 숨긴다 */
    canvases() { return [glCanvas, labelLayer && labelLayer.canvas].filter(Boolean) },
    /*
     * 확인용: 카메라, 판 상태, 움직임이 멈췄는지(settled), 보이는 높이 배수.
     * o.keys 가 정규식 문자열이면 key 가 맞는 그린 노드의 자리와 높이를 함께 낸다
     */
    info(o = {}) {
      const list = [...views.values()]
      const r2 = (v) => Math.round(v * 100) / 100
      const out = {
        backend: stage ? stage.backend() : null,
        camera: stage ? stage.camera.position.toArray().map(r2) : null,
        target: stage ? stage.controls.target.toArray() : null,
        size: stage ? stage.size() : null,
        zs: list.map((e) => [e.view.id, r2(e.off.x || 0), r2(e.op.x)]),
        plates: views.size,
        raised: list.filter((e) => e.view.meshes().length > 1).length,
        sheets: list.filter((e) => e.view.sheet !== null).length,
        solids: solids.count(),
        labels: labelCount,
        springs: springs.stats(),
        peek: [...peek],
        labelFade: Math.round(labelFade * 100) / 100,
        depth: r2(shownDepth.x),
        settled: !!stage && !springs.moving() && !depthMoving && !plateMoving && !camMoving && !snap && !snapPending,
        orbit: stage ? cam.orbit().map(r2) : null,
        busy: [springs.moving() ? 'nodes' : '', depthMoving ? 'depth' : '', plateMoving ? 'plates' : '', camMoving ? 'camera' : ''].filter(Boolean),
        dom: domInfo(),
      }
      if (o.keys) {
        const re = new RegExp(o.keys)
        out.nodes = shown.filter((n) => re.test(n.key)).map((n) => ({ key: n.key, x: r2(n.x ?? n.cx ?? 0), lift: r2(n.lift || 0), text: n.text, flash: r2(n.flash || 0) }))
      }
      return out
    },

    attachDom,
    detachDom,
    /* 붙인 요소가 있거나 렌더러 초기화를 기다리는 요소가 있으면 true */
    domActive() { return !!dom || !!pendingDom },

    dispose() {
      disposeDom()
      for (const fn of detach.splice(0)) fn()
      solids.dispose()
      if (labelLayer) labelLayer.dispose()
      labelLayer = null
      for (const id of [...views.keys()]) removeView(id)
      look.detach()
      if (stage) stage.dispose()
      if (glCanvas && glCanvas.parentElement) glCanvas.parentElement.removeChild(glCanvas)
      stage = null; glCanvas = null; host = null; plateCtx = null; cam = null
    },
  }
}
