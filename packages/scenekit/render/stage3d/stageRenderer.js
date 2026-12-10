// 무대 렌더러(3차원). frameLab 의 renderer 계약 { draw(ctx, view), stat(view) } 에 hit, sceneAt, toCanvas 를 더한 것으로 kitRenderer 와 같은 자리에 쓴다.
// 장면 노드는 model.js 의 장면 모델이 만든다. 구성 줄마다(축이 셋인 값은 층마다) 판 하나를 세계 좌표에 놓고,
// 판 그림은 2차원 캔버스에 그려 텍스처로 붙인다. 떠오른 노드는 그 높이의 면과 옆면, 선으로 따로 그린다.
// 세계 좌표: 장면 px 에 UNIT 을 곱한다. x 오른쪽, y 위, z 보는 쪽. 평면 구조는 z = 0 의 판 한 장이다.

import * as THREE from 'three'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { createSceneModel } from '../model.js'
import { createTransition } from '../transition.js'
import { drawNode, zOrder } from '../draw.js'
import { contains } from '../hit.js'
import { prefersReducedMotion } from '../motion.js'
import { bgA, line2 } from '../theme.js'
import { directOn, refsOf, focusSet, applyFocus } from '../../scene/direct.js'
import { emphasisLift, splitPlates, hasDepth, liftOf } from '../../scene/depth.js'
import { createStage } from './stage.js'
import { approach } from './layout3d.js'
import { partition, buildTops, buildWalls, buildLines, signature } from './plateGeometry.js'

// 장면 1px 의 세계 길이
export const UNIT = 0.01
// 판 그림의 여백(px)과 해상도 배수, 텍스처 한 변의 상한
const PLATE_PAD = 10
const PIXEL_RATIO = 2
const TEX_MAX = 4096
// 층 사이 간격: 판의 짧은 변에 대한 비율과 px 범위
const SHEET_GAP = 0.17, SHEET_GAP_MIN = 28, SHEET_GAP_MAX = 84
// 처음 보는 방향(라디안): 깊이가 있는 장면과 평면에 가까운 장면
const VIEW_DEEP = { yaw: -0.4, pitch: 0.26 }
const VIEW_FLAT = { yaw: -0.14, pitch: 0.08 }
// 바닥에 눕힌 판이 있는 장면: 위에서 내려다본다
const VIEW_FLOOR = { yaw: -0.5, pitch: 0.74 }
// 카메라가 담는 범위의 하한(화면 크기에 대한 비율). 작은 장면이 지나치게 커지지 않게 한다
const FIT_MAX = 1.5
// 포인터로 가리킬 수 있는 판의 불투명도 하한
const PICK_OPACITY = 0.35
const EPS = 1e-3

export function supportsStage() {
  if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') return false
  try { return !!document.createElement('canvas').getContext('webgl2') } catch { return false }
}

function srgb(list) {
  const c = new THREE.Color()
  const out = new Float32Array(list.length)
  for (let i = 0; i < list.length; i += 3) {
    c.setRGB(list[i], list[i + 1], list[i + 2], THREE.SRGBColorSpace)
    out[i] = c.r; out[i + 1] = c.g; out[i + 2] = c.b
  }
  return out
}

function canvasTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}

/* 그림 한 장: 논리 크기 w x h 의 캔버스와 텍스처 */
function createSurface(w, h, aniso) {
  const pr = Math.max(1, Math.min(PIXEL_RATIO, TEX_MAX / Math.max(w, h)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * pr))
  canvas.height = Math.max(1, Math.round(h * pr))
  const ctx = canvas.getContext('2d')
  const texture = canvasTexture(canvas)
  texture.anisotropy = aniso
  return { canvas, ctx, texture, pr, w, h }
}

/*
 * opts: { depth(높이 배수, 기본 1), onMount(glCanvas) }
 * 반환: frameLab renderer + { hit, sceneAt, toCanvas, setDepth, depth, resetView, dispose, is3d }
 */
export function createStageRenderer(opts = {}) {
  const model = createSceneModel()
  const tr = createTransition()
  let stage = null, glCanvas = null, host = null
  let c = null, shown = [], lastShown = null
  let depth = typeof opts.depth === 'number' ? opts.depth : 1
  let lastDepth = depth
  let layoutKey = null, origin = { x: 0, y: 0 }
  let lastT = 0
  let dragged = false
  const views = new Map()
  // 줄 번호 -> 사용자가 눌러 앞으로 가져온 층 번호
  const peek = new Map()
  const raycaster = new THREE.Raycaster()
  const lineRes = new THREE.Vector2(1, 1)
  const detach = []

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
    stage = createStage(glCanvas, { reducedMotion: prefersReducedMotion(), maxAzimuth: 1.25, maxPolar: 1.25 })
    stage.controls.enablePan = true
    stage.controls.screenSpacePanning = true
    const on = (el, type, fn) => { el.addEventListener(type, fn); detach.push(() => el.removeEventListener(type, fn)) }
    let downAt = null
    on(glCanvas, 'pointerdown', (e) => { downAt = [e.clientX, e.clientY]; dragged = false })
    on(glCanvas, 'pointermove', (e) => {
      if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) dragged = true
      if (!e.buttons) forward('mousemove', e)
    })
    on(glCanvas, 'pointerup', () => { downAt = null })
    on(glCanvas, 'pointerleave', (e) => forward('mouseleave', e))
    on(glCanvas, 'click', (e) => {
      if (dragged) return
      // 앞으로 나오지 않은 층을 누르면 그 층을 앞으로 가져온다. 그 밖의 클릭은 원래 캔버스의 것으로 넘긴다
      const r = glCanvas.getBoundingClientRect()
      const got = pickPlate(e.clientX - r.left, e.clientY - r.top, 0.04)
      if (got && got.view.sheet !== null) {
        const cur = peek.has(got.view.line) ? peek.get(got.view.line) : focusSheetOf(got.view.line)
        if (got.view.sheet !== cur) { peek.set(got.view.line, got.view.sheet); stage.invalidate(); return }
        if (peek.has(got.view.line)) { peek.delete(got.view.line); stage.invalidate(); return }
      }
      forward('click', e)
    })
    on(glCanvas, 'dblclick', () => resetView())
    if (typeof opts.onMount === 'function') opts.onMount(glCanvas)
  }

  function focusSheetOf(line) {
    for (const v of views.values()) if (v.line === line && v.sheet !== null && v.focus) return v.sheet
    return null
  }

  function removeView(id) {
    const v = views.get(id)
    if (!v) return
    views.delete(id)
    stage.scene.remove(v.group)
    for (const m of [v.base, v.top, v.walls, v.lines]) {
      if (!m) continue
      m.geometry.dispose()
      m.material.dispose()
    }
    v.surface.texture.dispose()
    if (v.topSurface) v.topSurface.texture.dispose()
  }

  function ensureView(id, plate, box) {
    let v = views.get(id)
    if (v && (Math.abs(v.box.w - box.w) > 0.5 || Math.abs(v.box.h - box.h) > 0.5)) { removeView(id); v = null }
    if (v) { v.box = box; return v }
    const aniso = Math.min(8, stage.renderer.capabilities.getMaxAnisotropy())
    const surface = createSurface(box.w, box.h, aniso)
    const group = new THREE.Group()
    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(box.w * UNIT, box.h * UNIT),
      new THREE.MeshBasicMaterial({ map: surface.texture, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    )
    group.add(base)
    stage.scene.add(group)
    v = { id, line: plate.line, sheet: plate.sheet, focus: plate.focus, face: plate.face, box, surface, topSurface: null, group, base, top: null, walls: null, lines: null, sig: null, nodes: [], tops: [], opacity: 1, targetZ: 0, targetOpacity: 1, placed: false, offset: 0, baseY: 0, up: false }
    base.userData.view = v
    views.set(id, v)
    return v
  }

  function paint(surface, box, nodes, backdrop) {
    const { ctx, pr, w, h } = surface
    ctx.setTransform(pr, 0, 0, pr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (backdrop > 0) {
      ctx.fillStyle = bgA(backdrop)
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = line2()
      ctx.lineWidth = 1
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1)
    }
    ctx.translate(-box.x, -box.y)
    for (const n of zOrder(nodes)) drawNode(ctx, n)
    surface.texture.needsUpdate = true
  }

  function setMesh(v, slot, make, data, ok) {
    const old = v[slot]
    if (old) { v.group.remove(old); old.geometry.dispose(); if (!ok) { old.material.dispose(); v[slot] = null } }
    if (!ok) return null
    const mesh = make(old ? old.material : null, data)
    mesh.userData.view = v
    v.group.add(mesh)
    v[slot] = mesh
    return mesh
  }

  function meshGeometry(d, withColor) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2))
    if (withColor) g.setAttribute('color', new THREE.BufferAttribute(srgb(d.color), 3))
    g.setIndex(d.index)
    return g
  }

  /* 판 하나의 그림과 도형을 지금 노드로 다시 만든다 */
  function rebuild(v, nodes) {
    const { floor, tops, lines } = partition(nodes)
    const box = v.box
    paint(v.surface, box, floor, v.sheet !== null ? 0.92 : 0.5)
    v.nodes = nodes
    v.tops = tops
    const flat = depth <= 0.001

    const topData = tops.length ? buildTops(tops, box, UNIT, depth) : null
    if (topData && topData.order.length) {
      if (!v.topSurface) v.topSurface = createSurface(box.w, box.h, v.surface.texture.anisotropy)
      paint(v.topSurface, box, topData.order, 0)
    }
    setMesh(v, 'top', (mat, d) => new THREE.Mesh(meshGeometry(d, false),
      mat || new THREE.MeshBasicMaterial({ map: v.topSurface.texture, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })),
    topData, !!(topData && topData.order.length))

    const wallData = !flat && tops.length ? buildWalls(tops, box, UNIT, depth) : null
    setMesh(v, 'walls', (mat, d) => new THREE.Mesh(meshGeometry(d, true), mat || new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true })),
      wallData, !!(wallData && wallData.index.length))

    const lineData = lines.length || tops.some((n) => n.kind === 'circle') ? buildLines(lines, flat ? [] : tops, box, UNIT, depth) : null
    setMesh(v, 'lines', (mat, d) => {
      const g = new LineSegmentsGeometry()
      g.setPositions(d.position)
      g.setColors(Array.from(srgb(d.color)))
      const m = mat || new LineMaterial({ vertexColors: true, linewidth: 2, transparent: true, depthWrite: false })
      m.resolution.copy(lineRes)
      return new LineSegments2(g, m)
    }, lineData, !!(lineData && lineData.position.length))
  }

  /* 줄 상자들의 합친 범위에 맞춰 원점과 카메라 범위를 정한다 */
  function layout(W, H, deep, floor, maxLift = 0) {
    const boxes = model.lineBoxes(W, H).filter(Boolean)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h) }
    if (!boxes.length) { x0 = 0; y0 = 0; x1 = W; y1 = H }
    origin = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
    const bw = Math.max(x1 - x0 + 2 * PLATE_PAD, W / FIT_MAX), bh = Math.max(y1 - y0 + 2 * PLATE_PAD, H / FIT_MAX)
    const dir = floor ? VIEW_FLOOR : deep ? VIEW_DEEP : VIEW_FLAT
    // 높이 떠오른 노드가 화면 밖으로 나가지 않게 가장 큰 높이만큼 여백을 넓힌다
    const lift = floor ? 0 : Math.min(0.4, (maxLift * depth) / Math.max(bw, bh))
    stage.setFrame({ width: bw * UNIT, height: bh * UNIT, depth: deep || floor ? 0.5 : 0.1, yaw: dir.yaw, pitch: dir.pitch, margin: (floor ? 1.24 : deep ? 1.14 : 1.08) + lift })
  }

  function boxFor(plate, W, H) {
    const b = model.lineBoxes(W, H)[plate.line]
    if (b) return { x: b.x - PLATE_PAD, y: b.y - PLATE_PAD, w: b.w + 2 * PLATE_PAD, h: b.h + 2 * PLATE_PAD }
    return null
  }

  function sync(W, H, now) {
    const plates = splitPlates(shown)
    // 줄마다 그리는 층(ghost 가 아닌 층)
    const focusOf = new Map()
    for (const p of plates.values()) if (p.sheet !== null && p.focus) focusOf.set(p.line, p.sheet)
    const seen = new Set()
    for (const [id, plate] of plates) {
      const box = boxFor(plate, W, H)
      if (!box || box.w < 2 || box.h < 2) continue
      seen.add(id)
      const v = ensureView(id, plate, box)
      v.focus = plate.focus
      const sig = signature(plate.nodes) ^ Math.round(depth * 1000)
      if (sig !== v.sig) { v.sig = sig; rebuild(v, plate.nodes); stage.invalidate() }
      // 자리: 줄 상자의 가운데. 층은 앞으로 온 층을 z = 0 에 두고 번호 차이만큼 앞뒤로 벌린다
      const cx = (box.x + box.w / 2 - origin.x) * UNIT, cy = (origin.y - box.y - box.h / 2) * UNIT
      // 판의 자세: face 가 'up' 이면 판을 x 축으로 돌려 바닥에 눕힌다. 그때 층은 위아래로 쌓는다
      const up = plate.face === 'up'
      v.group.rotation.x = up ? -Math.PI / 2 : 0
      let z = 0, op = 1
      if (plate.sheet !== null) {
        const f = peek.has(plate.line) ? peek.get(plate.line) : focusOf.has(plate.line) ? focusOf.get(plate.line) : plate.sheet
        const gap = Math.max(SHEET_GAP_MIN, Math.min(SHEET_GAP_MAX, Math.min(box.w, box.h) * SHEET_GAP)) * UNIT * depth
        const d = plate.sheet - f
        z = d * gap
        op = d === 0 ? 1 : depth <= 0.05 ? 0 : d > 0 ? 0.05 : Math.max(0.25, 0.78 - 0.07 * (-d - 1))
      }
      v.group.position.x = cx
      v.baseY = cy
      v.up = up
      v.targetZ = z
      v.targetOpacity = op
      const order = plate.sheet === null ? 0 : plate.sheet * 4
      v.base.renderOrder = order
      if (v.walls) v.walls.renderOrder = order + 1
      if (v.lines) v.lines.renderOrder = order + 2
      if (v.top) v.top.renderOrder = order + 3
      if (!v.placed) { v.placed = true; v.offset = z; v.opacity = op }
    }
    for (const id of [...views.keys()]) if (!seen.has(id)) { removeView(id); stage.invalidate() }

    // 판의 깊이와 불투명도를 목표로 다가가게 한다
    const dt = Math.min(0.1, lastT ? (now - lastT) / 1000 : 0)
    lastT = now
    const still = prefersReducedMotion()
    for (const v of views.values()) {
      const dz = Math.abs(v.offset - v.targetZ), dop = Math.abs(v.opacity - v.targetOpacity)
      if (dz > EPS || dop > EPS) {
        v.offset = still ? v.targetZ : approach(v.offset, v.targetZ, dt)
        v.opacity = still ? v.targetOpacity : approach(v.opacity, v.targetOpacity, dt)
        stage.invalidate()
      } else { v.offset = v.targetZ; v.opacity = v.targetOpacity }
      // 층의 벌림은 판의 법선 방향이다: 선 판은 z, 누운 판은 y
      v.group.position.y = v.baseY + (v.up ? v.offset : 0)
      v.group.position.z = v.up ? 0 : v.offset
      for (const m of [v.base, v.top, v.walls, v.lines]) if (m) m.material.opacity = v.opacity
      v.group.visible = v.opacity > 0.01
    }
  }

  /* 캔버스 좌표 (x, y) 에 놓인 가장 앞의 판과 그 판 그림에서의 자리. 불투명도가 minOpacity 미만인 판은 건너뛴다 */
  function pickPlate(x, y, minOpacity = PICK_OPACITY, wantNode = false) {
    if (!stage) return null
    const { W, H } = stage.size()
    if (!W || !H) return null
    raycaster.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, -((y / H) * 2 - 1)), stage.camera)
    const meshes = []
    for (const v of views.values()) {
      if (v.opacity < minOpacity) continue
      for (const m of [v.walls, v.top, v.base]) if (m) meshes.push(m)
    }
    for (const h of raycaster.intersectObjects(meshes, false)) {
      const v = h.object.userData.view
      if (!v || !h.uv) continue
      const px = v.box.x + h.uv.x * v.box.w, py = v.box.y + (1 - h.uv.y) * v.box.h
      if (!wantNode) return { view: v, x: px, y: py }
      // 떠오른 면을 맞혔으면 떠오른 노드에서, 판을 맞혔으면 판의 노드에서 찾는다
      const pool = h.object === v.base ? v.nodes.filter((n) => liftOf(n) <= 0) : v.tops
      const ordered = zOrder(pool.filter((n) => n.src && (n.opacity ?? 1) > 0))
      for (let i = ordered.length - 1; i >= 0; i--) if (contains(ordered[i], px, py)) return { view: v, x: px, y: py, node: ordered[i] }
    }
    return null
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
      const prev = c
      c = model.prepare(view)
      c.W = view.W; c.H = view.H
      if (!view.W || !view.H) return
      const head = Math.min(view.head || 0, c.replay.total)
      if (c !== prev || head !== c.head) peek.clear()
      const now = performance.now()
      const scene = emphasisLift(model.decorated(head, view.W, view.H))
      const blended = tr.frame({ id: c, head, scene, now, playing: !!view.playing, speed: view.speed || 1, reduced: prefersReducedMotion() })
      c.head = head
      const focus = directOn() && c.record === 'kit' ? focusSet(refsOf(c.comp), c.replay.at(head).touched) : null
      shown = applyFocus(blended, focus)

      const key = `${view.W}x${view.H}`
      if (c !== prev || key !== layoutKey || c.layoutFor !== key) {
        layoutKey = key
        c.layoutFor = key
        // 깊이가 있는 장면인지는 고른 프레임들에서 본다
        const probes = [0, Math.round(c.replay.total / 2), c.replay.total].map((k) => model.sceneAt(k, view.W, view.H))
        const deep = depth > 0.05 && probes.some((s) => hasDepth(s))
        const maxLift = Math.max(0, ...probes.map((s) => s.reduce((m, n) => Math.max(m, liftOf(n)), 0)))
        layout(view.W, view.H, deep, probes.some((s) => s.some((n) => n.face === 'up')), maxLift)
        for (const v of views.values()) v.sig = null
      }
      const { W, H } = stage.size()
      if (W && H && (lineRes.x !== W || lineRes.y !== H)) {
        lineRes.set(W, H)
        for (const v of views.values()) if (v.lines) v.lines.material.resolution.copy(lineRes)
      }
      if (depth !== lastDepth) { lastDepth = depth; for (const v of views.values()) v.sig = null }
      if (shown !== lastShown || tr.active(now)) stage.invalidate()
      lastShown = shown
      sync(view.W, view.H, now)
    },

    stat(view) { return model.stat(view) },

    /* (x, y) 에 그려진 노드의 src 에 그 값을 마지막으로 기록한 줄(line)을 더한 것. 없으면 null */
    hit(x, y) {
      const got = pickPlate(x, y, PICK_OPACITY, true)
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

    /* 높이 배수(0 이면 모든 높이와 층 간격이 0 이라 평면으로 보인다) */
    setDepth(v) { depth = Math.max(0, Math.min(2, Number(v) || 0)); if (stage) stage.invalidate() },
    depth() { return depth },
    resetView,
    canvas() { return glCanvas },
    /* 확인용: 지금 놓인 판 수와 떠오른 면이 있는 판 수 */
    info() { return { camera: stage ? stage.camera.position.toArray().map((v) => Math.round(v * 100) / 100) : null, target: stage ? stage.controls.target.toArray() : null, size: stage ? stage.size() : null, zs: [...views.values()].map((v) => [v.id, Math.round((v.offset || 0) * 100) / 100, Math.round(v.opacity * 100) / 100]), plates: views.size, raised: [...views.values()].filter((v) => v.top || v.walls).length, sheets: [...views.values()].filter((v) => v.sheet !== null).length } },

    dispose() {
      for (const fn of detach.splice(0)) fn()
      for (const id of [...views.keys()]) removeView(id)
      if (stage) stage.dispose()
      if (glCanvas && glCanvas.parentElement) glCanvas.parentElement.removeChild(glCanvas)
      stage = null; glCanvas = null; host = null
    },
  }
}
