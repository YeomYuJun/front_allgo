<script setup>
// 개발 전용 gfx 확인 화면. 장면 노드 없이 packages/scenekit/gfx 모듈만으로 그래픽 기본 요소를 하나씩 보인다.
// 아직 들어오지 않은 모듈은 항목만 두고 대기로 표시한다. 기준 도형(상자 격자)의 도형은 이 화면이 three 로 만들고 재질은 gfx 를 쓴다.
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import * as THREE from 'three'
import { createEngine } from '@allgomath/scenekit/gfx/engine.js'
import { createOrbitCamera } from '@allgomath/scenekit/gfx/camera.js'
import { detailLevel, screenLength } from '@allgomath/scenekit/gfx/labels.js'
import { createLabelLayer, viewProjection } from '@allgomath/scenekit/gfx/labelLayer.js'
import { createLights } from '@allgomath/scenekit/gfx/lights.js'
import { createPost, preToneMapped } from '@allgomath/scenekit/gfx/post.js'
import { matteMaterial, wallMaterial, lineMaterial, textSurfaceMaterial, OFFSET } from '@allgomath/scenekit/gfx/materials.js'
import { createSurface, canvasPicture } from '@allgomath/scenekit/gfx/surfaces.js'
import { createPicker } from '@allgomath/scenekit/gfx/pick.js'
import { createPoints } from '@allgomath/scenekit/gfx/points.js'
import { createSegments, headPoints, createLines, createEdgeRunner, pointOnEdge } from '@allgomath/scenekit/gfx/lines.js'
import { createShapes, createBallInstances, roundedRect, blockCap, blockWall, joinGroups, solidGeometry } from '@allgomath/scenekit/gfx/solids.js'

// 항목과 그 항목을 그리는 gfx 모듈. live 가 아니면 그 모듈을 맡은 작업이 넣은 뒤 이 화면에 붙인다
const ITEMS = [
  { id: 'points', title: '점', module: 'gfx/points.js', live: true },
  { id: 'lines', title: '선', module: 'gfx/lines.js', live: true },
  { id: 'surfaces', title: '면', module: 'gfx/surfaces.js', live: true },
  { id: 'solids', title: '구·상자', module: 'gfx/solids.js', live: true },
  { id: 'camera', title: '카메라·화각', module: 'gfx/camera.js', live: true },
  { id: 'lights', title: '빛·그림자', module: 'gfx/lights.js, gfx/materials.js', live: true },
  { id: 'post', title: '후처리', module: 'gfx/post.js, gfx/materials.js', live: true },
  { id: 'labels', title: '글자', module: 'gfx/labels.js, gfx/labelLayer.js', live: true },
  { id: 'pick', title: '판정', module: 'gfx/pick.js', live: true },
]

const q = new URLSearchParams(location.search)
const itemId = ref(ITEMS.some((it) => it.id === q.get('item')) ? q.get('item') : 'camera')
const item = computed(() => ITEMS.find((it) => it.id === itemId.value))
const hostRef = ref(null)
const canvasRef = ref(null)
const fov = ref(32)
const yaw = ref(-0.62)
const pitch = ref(0.42)
const showBounds = ref(true)
// 빛이 오는 쪽(방위각, 고도, 라디안)
const sunAz = ref(-0.7)
const sunEl = ref(0.9)
const bloomOn = ref(true)
// 점: 모양과 개수. 선: 굵기. 구·상자: 보기('shapes' 도형 모음, 'balls' 구 여러 개), 구 수, 인스턴스로 그릴지
const pointShape = ref('sphere')
const pointCount = ref(600)
const lineWidth = ref(3)
const solidView = ref('shapes')
const ballCount = ref(300)
const ballInstanced = ref(true)
const drawCalls = ref(0)
// 면: 두께(세계 단위), 눕힘(0 서 있음 .. 1 바닥), 불투명도
const surfThick = ref(0.06)
const surfLay = ref(0)
const surfOpacity = ref(1)
const engineInfo = shallowRef({})
const labelInfo = shallowRef({ px: 0, level: 0, placed: 0, total: 0, hidden: 0 })
const pickInfo = shallowRef(null)

// 기준 도형: N x N 상자 격자. 높이는 자리로 정한 값(0..1)이다
const N = 6
const CELL = 0.5
const TOP = 1.6
const heights = Array.from({ length: N * N }, (_, i) => 0.15 + (((i * 37) % 11) / 10) * 0.85)
// 상자 색: 낮은 상자에서 높은 상자로 두 색을 섞는다(선형 색)
const LOW = new THREE.Color('#3a5bd9'), HIGH = new THREE.Color('#e86fb6')
// 후처리 항목에서 발광하는 상자(높이가 이 값 이상)
const GLOW_MIN = 0.9
const BLOOM = { strength: 0.9, radius: 0.12 }

let engine = null
let cam = null
let labels = null
let lights = null
// 블룸을 켠 후처리와 세기 0 인 후처리. glow 출력을 쓰는 재질(lineMaterial, wallMaterial)은 WebGPU 에서 장면 패스의 MRT 가 있어야 그려지므로 끌 때도 후처리를 거친다
let post = null, postFlat = null
let picker = null
let world = null
let boxes = []
let boundsHelper = null
let offAfter = null, offResize = null, offUpdate = null
let hovered = null
let draws = 0
const mats = { matte: [], glow: null, hover: null }

function buildWorld() {
  const g = new THREE.Group()
  const geo = new THREE.BoxGeometry(CELL * 0.86, 1, CELL * 0.86)
  // wallMaterial 은 정점 색을 쓰므로 흰 정점 색을 단 같은 도형을 따로 둔다
  const glowGeo = geo.clone()
  glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(glowGeo.attributes.position.count * 3).fill(1), 3))
  mats.glow = wallMaterial({ glow: { color: new THREE.Color('#ffb84a'), intensity: 0.8 } })
  mats.hover = matteMaterial({ color: new THREE.Color('#ffd36b'), roughness: 0.5 })
  boxes = []
  for (let i = 0; i < N * N; i++) {
    const h = heights[i] * TOP
    const mat = matteMaterial({ color: LOW.clone().lerp(HIGH, heights[i]), roughness: 0.7 })
    mats.matte.push(mat)
    const m = new THREE.Mesh(geo, mat)
    m.scale.y = h
    m.position.set(((i % N) - (N - 1) / 2) * CELL, h / 2, (Math.floor(i / N) - (N - 1) / 2) * CELL)
    m.name = `b${i}`
    m.castShadow = true
    m.receiveShadow = true
    m.userData = { index: i, part: 'box', geo, glowGeo }
    g.add(m)
    boxes.push(m)
  }
  g.add(new THREE.GridHelper(N * CELL, N, 0x5d6a80, 0x2c3442))
  return g
}

// 항목에 맞춰 상자 재질을 고른다: 후처리 항목은 높은 상자를 발광 재질로, 판정 항목은 포인터 아래 상자를 강조색으로
function applyMaterials() {
  for (const m of boxes) {
    const i = m.userData.index
    const glow = itemId.value === 'post' && heights[i] >= GLOW_MIN
    m.geometry = glow ? m.userData.glowGeo : m.userData.geo
    m.material = glow ? mats.glow : itemId.value === 'pick' && m === hovered ? mats.hover : mats.matte[i]
  }
  if (engine) engine.invalidate()
}

// 캔버스를 지우는 색: 톤 매핑을 거친 뒤 캔버스 바탕색(CSS)이 되는 선형 색
function applyClearColor() {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(getComputedStyle(hostRef.value).backgroundColor || '')
  const srgb = m ? [m[1], m[2], m[3]].map((v) => Number(v) / 255) : [0.063, 0.082, 0.114]
  const lin = srgb.map((v) => new THREE.Color().setRGB(v, v, v, THREE.SRGBColorSpace).r)
  const c = preToneMapped(lin)
  engine.renderer.setClearColor(new THREE.Color(c[0], c[1], c[2]), 1)
}

// 지금 보이는 내용(상자 격자 또는 항목 묶음)의 범위. 그림자 범위를 이것에 맞춘다
function worldBounds() {
  const g = groups[itemId.value]
  return new THREE.Box3().setFromObject(g && g.visible ? g : world)
}

// 광원 방향(방위각, 고도)에서 빛이 오는 쪽 벡터
function sunDir() {
  const a = sunAz.value, e = sunEl.value
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
}

function makeLights() {
  const d = sunDir()
  lights = createLights(engine.renderer, engine.scene, {
    sky: new THREE.Color('#f2f5ff'), groundColor: new THREE.Color('#5d6a80'), hemi: 1.1, sun: 2.3,
    shadowSize: 2048, shadowBias: -0.0004, normalBias: 0.012, groundShadow: 0.45, gap: 0.02,
    dirStand: d, dirFloor: d,
  })
  lights.fit(worldBounds(), { floor: true })
  engine.invalidate()
}

// 빛이 오는 쪽을 슬라이더 값으로 바꾸고 그림자 범위를 다시 맞춘다
function aimLights() {
  if (!lights) return
  const d = sunDir()
  lights.setDirection({ stand: d, floor: d })
  lights.fit(worldBounds(), { floor: true })
  engine.invalidate()
}

// 그림자를 드리우는 물체가 바뀌었다
function touched() {
  if (lights) lights.touch()
  if (engine) engine.invalidate()
}

// ---------- 점, 선, 입체: gfx 의 이 모듈들은 z 가 위인 좌표를 쓴다. zup 묶음을 x 축으로 돌려 y 가 위인 장면에 놓는다 ----------
let zup = null
const groups = {}
let pts = null
let lineSet = null, lineMat = null, runner = null, runT = 0
let shapes = null, balls = null
const solidMats = []
const LINE_NODES = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2
  return [Math.cos(a) * 1.2, Math.sin(a) * 1.2, 0.3 + 0.35 * (i % 3)]
})

function disposeChildren(g) {
  for (const c of [...g.children]) {
    g.remove(c)
    if (c.userData.ownGeometry && c.geometry) c.geometry.dispose()
  }
}

// 점: 나선을 따라 n 개. 위로 갈수록 작아지고 색이 바뀐다
function pointList(n) {
  const out = []
  for (let i = 0; i < n; i++) {
    const t = i / Math.max(1, n - 1)
    const a = t * Math.PI * 12, r = 0.25 + 1.1 * t
    out.push({ at: [Math.cos(a) * r, Math.sin(a) * r, 0.1 + 1.4 * t], size: 0.022 + 0.03 * (1 - t), rgb: [0.3 + 0.7 * t, 0.45, 1 - 0.6 * t] })
  }
  return out
}

function buildPoints() {
  if (pts) { groups.points.remove(pts.object); pts.dispose() }
  pts = createPoints({ shape: pointShape.value, capacity: 2048, segments: 12 })
  pts.set(pointList(pointCount.value))
  pts.object.castShadow = true
  groups.points.add(pts.object)
  touched()
}

// 선: 고리 간선(화살촉 있음)과 건너뛰는 간선. 건너뛰는 간선 하나는 밝기 배수 2.5 로 블룸에 번진다
function buildLines() {
  if (!lineSet) {
    lineMat = lineMaterial({ width: lineWidth.value })
    lineSet = createLines(lineMat)
    groups.lines.add(lineSet.object)
    runner = createEdgeRunner(groups.lines, 0.06, matteMaterial({ color: new THREE.Color('#ffd36b'), roughness: 0.4 }))
    syncLineResolution()
  }
  const seg = createSegments()
  const n = LINE_NODES.length
  for (let i = 0; i < n; i++) {
    const a = LINE_NODES[i], b = LINE_NODES[(i + 1) % n]
    seg.add(a, b, [0.55, 0.72, 1])
    for (const h of headPoints([b[0], b[1]], [a[0], a[1]], 0.16)) seg.add(b, [h[0], h[1], b[2]], [0.55, 0.72, 1])
  }
  for (let i = 0; i < n; i += 2) seg.add(LINE_NODES[i], LINE_NODES[(i + 3) % n], i === 0 ? [1, 0.75, 0.3] : [0.9, 0.45, 0.75], 1, i === 0 ? 2.5 : 1)
  lineSet.set(seg.data())
  engine.invalidate()
}

function setLineWidth(v) {
  if (!lineSet) return
  const old = lineMat
  lineMat = lineMaterial({ width: v })
  lineSet.object.material = lineMat
  syncLineResolution()
  old.dispose()
  engine.invalidate()
}

function syncLineResolution() {
  const { W, H } = engine.size()
  if (lineMat && lineMat.resolution && W && H) lineMat.resolution.set(W, H)
}

// 둥근 상자 하나의 도형: 윗면(깎은 모서리 포함)과 옆면 두 재질 칸
function roundedBox(cx, cy, w, d, h, r, rb) {
  const b = { x0: cx - w / 2, y0: cy - d / 2, x1: cx + w / 2, y1: cy + d / 2, r, z: h, rb }
  const data = { position: [], normal: [], uv: [] }
  const vert = (x, y, z, nx, ny, nz) => { data.position.push(x, y, z); data.normal.push(nx, ny, nz); data.uv.push(0, 0); return data.position.length / 3 - 1 }
  const ring = roundedRect(b)
  const cap = [], wall = []
  blockCap(b, ring, vert, cap)
  blockWall(b, ring, vert, wall)
  return solidGeometry({ ...data, ...joinGroups([cap, wall]) })
}

function solidMat(hex) {
  const m = matteMaterial({ color: new THREE.Color(hex), roughness: 0.55 })
  solidMats.push(m)
  return m
}

// 구 n 개: 격자 위 물결 높이에 놓는다
function ballList(n) {
  const side = Math.ceil(Math.sqrt(n))
  const out = []
  for (let i = 0; i < n; i++) {
    const x = ((i % side) / Math.max(1, side - 1) - 0.5) * 2.6, y = (Math.floor(i / side) / Math.max(1, side - 1) - 0.5) * 2.6
    out.push({ at: [x, y, 0.5 + 0.35 * Math.sin(x * 2) * Math.cos(y * 2)], size: Math.min(0.08, 1.1 / side), rgb: [0.85, 0.55, 0.95] })
  }
  return out
}

function buildSolids() {
  const g = groups.solids
  disposeChildren(g)
  if (balls) { balls.dispose(); balls = null }
  if (shapes) { shapes.dispose(); shapes = null }
  for (const m of solidMats.splice(0)) m.dispose()
  shapes = createShapes()
  const cast = (o) => { o.castShadow = true; o.receiveShadow = true; return o }
  if (solidView.value === 'shapes') {
    // 둥근 상자 둘(모서리 반경이 다르다), 상자, 원판 위 기둥에 얹은 구
    const rb1 = new THREE.Mesh(roundedBox(-0.8, -0.8, 0.7, 0.7, 0.9, 0.08, 0.05), [solidMat('#7aa2ff'), solidMat('#3a5bd9')])
    const rb2 = new THREE.Mesh(roundedBox(0.8, -0.8, 0.7, 0.7, 0.5, 0.25, 0.12), [solidMat('#f29ad0'), solidMat('#c0428a')])
    rb1.userData.ownGeometry = true
    rb2.userData.ownGeometry = true
    g.add(cast(rb1), cast(rb2))
    g.add(cast(shapes.box(solidMat('#9be3b8'), [-0.8, 0.8, 0.35], [0.6, 0.6, 0.7])))
    g.add(cast(shapes.foot(solidMat('#5d6a80'), [0.8, 0.8, 0.002], 0.22)))
    const stem = shapes.stem(new THREE.LineBasicMaterial({ color: 0xc8d2e0 }), [0.8, 0.8, 0], [0.8, 0.8, 0.85])
    stem.object.userData.ownGeometry = true
    g.add(stem.object)
    g.add(cast(shapes.ball(solidMat('#ffd36b'), [0.8, 0.8, 1.1], 0.25)))
  } else {
    const list = ballList(ballCount.value)
    if (ballInstanced.value) {
      balls = createBallInstances(solidMat('#ffffff'), 1024)
      balls.set(list)
      g.add(cast(balls.object))
    } else {
      const m = solidMat('#d98cf2')
      for (const b of list) g.add(cast(shapes.ball(m, b.at, b.size)))
    }
  }
  touched()
}

// ---------- 면: 2차원 캔버스 그림을 붙인 판(그림 면 + 두께 슬래브). 판 좌표는 y 가 위라 장면에 바로 놓는다 ----------
const SURF_W = 2.4, SURF_H = 1.5
let picture = null, surface = null

// 판 그림: 격자 칸에 값을 쓴 표
function paintPicture() {
  picture.draw((ctx, w, h) => {
    ctx.fillStyle = '#18202c'
    ctx.fillRect(0, 0, w, h)
    const cols = 8, rows = 5, cw = w / cols, ch = (h - 28) / rows
    ctx.fillStyle = '#c8d2e0'
    ctx.font = '600 14px ui-monospace, Consolas, monospace'
    ctx.fillText('createSurface + canvasPicture', 10, 19)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = (r * 7 + c * 3) % 10
        ctx.fillStyle = `rgba(120, 150, 255, ${0.15 + v / 14})`
        ctx.fillRect(c * cw + 2, 28 + r * ch + 2, cw - 4, ch - 4)
        ctx.fillStyle = '#eef2f8'
        ctx.font = '500 13px ui-monospace, Consolas, monospace'
        ctx.fillText(String(v), c * cw + cw / 2, 28 + r * ch + ch / 2)
      }
    }
  })
}

// 두께는 판을 만들 때의 인자라 바뀌면 판을 다시 만든다. 그림은 그대로 쓴다
function buildSurface() {
  if (surface) surface.dispose()
  if (!picture) { picture = canvasPicture(320, 200, { pixelRatio: 2, anisotropy: Math.min(8, engine.maxAnisotropy()) }); paintPicture() }
  surface = createSurface({
    width: SURF_W, height: SURF_H, thickness: surfThick.value,
    faceMaterial: textSurfaceMaterial(picture.texture, { emit: 0.5, lit: 0.62, offset: OFFSET.plate, transparent: true, double: true, depthWrite: false, glass: true }),
    slabMaterial: matteMaterial({ color: new THREE.Color('#2c3442') }),
    fade: { inkMin: 0.1 },
  })
  groups.surfaces.add(surface.group)
  poseSurface()
}

// 자세: 서 있으면 가운데가 판 높이의 절반, 눕으면 바닥 바로 위
function poseSurface() {
  if (!surface) return
  const lay = surfLay.value
  surface.setPose({ x: 0, y: (1 - lay) * (SURF_H / 2 + 0.05) + lay * (surfThick.value + 0.02), lay, opacity: surfOpacity.value })
  touched()
}

// 항목에 맞는 묶음만 보인다. 점, 선, 구·상자 항목에서는 상자 격자를 숨긴다
function applyVisibility() {
  const own = !!groups[itemId.value]
  if (world) world.visible = !own
  for (const k of Object.keys(groups)) groups[k].visible = k === itemId.value
  if (boundsHelper) boundsHelper.visible = itemId.value === 'camera' && showBounds.value
  if (lights) lights.fit(worldBounds(), { floor: true })
  if (engine) engine.invalidate()
}

// 그리기: 블룸을 켜면 블룸 후처리, 끄면 세기 0 인 후처리를 거친다. 그림자 맵이 낡았으면 먼저 맞춘다
// draw call 수는 한 번 그리는 동안(그림자, 장면, 후처리 패스 포함) 모은 값이다
function render() {
  if (lights && lights.dirty()) lights.fit(worldBounds(), { floor: true })
  const info = engine.renderer.info
  info.reset()
  const p = bloomOn.value ? post : postFlat
  if (p) p.render()
  else engine.renderer.render(engine.scene, cam.camera)
  drawCalls.value = info.render.drawCalls
}

// 카메라가 담을 범위(세계 단위)와 그 꼭짓점
function frameSpec() {
  const w = N * CELL
  const pts = []
  for (const x of [-w / 2, w / 2]) for (const y of [0, TOP]) for (const z of [-w / 2, w / 2]) pts.push([x, y, z])
  return { width: w, height: TOP, depth: w / 2, yaw: yaw.value, pitch: pitch.value, margin: 1.12, points: pts, target: [0, TOP / 2, 0] }
}

function fit() { if (cam) cam.fit(frameSpec()) }

// 글자: 상자마다 기준점(윗면 가운데)에 높이 값과 이름을 단다. 표시 수준은 칸 한 변의 화면 길이로 정하고, 다른 상자에 가려지면 흐리게 그린다
function drawLabels() {
  if (!labels || !cam) return
  if (itemId.value !== 'labels') { labels.clear(); return }
  const { W, H } = engine.size()
  const matrix = viewProjection(cam.camera)
  // 돌린 방향에 따라 한쪽 변이 짧아 보이므로 x, z 두 방향 변 가운데 긴 쪽을 쓴다
  const px = Math.max(screenLength([0, 0, 0], [CELL, 0, 0], matrix, W, H), screenLength([0, 0, 0], [0, 0, CELL], matrix, W, H))
  const level = detailLevel(px, { small: 14, full: 56 })
  const items = []
  if (level > 0) {
    for (const m of boxes) {
      const i = m.userData.index
      const v = heights[i].toFixed(2)
      items.push({ id: m.name, box: m, at: [m.position.x, m.scale.y + 0.02, m.position.z], text: level === 2 ? `${m.name} ${v}` : v, size: 12, priority: heights[i], anchor: 'above' })
    }
  }
  let hidden = 0
  const occluded = (it) => { const h = picker.occluded(cam.camera, it.at, { skip: it.box }); if (h) hidden++; return h }
  const placed = labels.draw(items, { matrix, W, H, dpr: Math.min(window.devicePixelRatio || 1, 2), occluded })
  labelInfo.value = { px: Math.round(px), level, placed: placed.length, total: items.length, hidden }
}

// 판정: 포인터 아래의 물체를 광선 한 번으로 찾는다
function onPointerMove(e) {
  if (itemId.value !== 'pick' || !cam || !picker) return
  const r = canvasRef.value.getBoundingClientRect()
  const { W, H } = engine.size()
  const hits = picker.cast(cam.camera, e.clientX - r.left, e.clientY - r.top, W, H)
  const top = hits[0] || null
  const next = top ? top.object : null
  pickInfo.value = top ? { name: top.object.name, part: top.part, uv: top.uv && top.uv.map((v) => Math.round(v * 100) / 100), point: top.point.map((v) => Math.round(v * 100) / 100), distance: Math.round(top.distance * 100) / 100, count: hits.length } : null
  if (next !== hovered) { hovered = next; applyMaterials() }
}

function onPointerLeave() {
  pickInfo.value = null
  if (hovered) { hovered = null; applyMaterials() }
}

function readEngine() {
  if (!engine) return
  const c = cam ? cam.camera : null
  engineInfo.value = {
    backend: engine.backend(),
    size: engine.size(),
    pixelStep: engine.pixelStep(),
    draws,
    fov: cam ? cam.fov() : null,
    distance: c ? Math.round(c.position.distanceTo(cam.controls.target) * 100) / 100 : null,
  }
}

let timer = null
onMounted(() => {
  engine = createEngine(canvasRef.value)
  world = buildWorld()
  engine.scene.add(world)
  boundsHelper = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(-N * CELL / 2, 0, -N * CELL / 2), new THREE.Vector3(N * CELL / 2, TOP, N * CELL / 2)), 0xf5c542)
  boundsHelper.visible = itemId.value === 'camera' && showBounds.value
  engine.scene.add(boundsHelper)
  labels = createLabelLayer(hostRef.value)
  picker = createPicker()
  picker.set(boxes)
  cam = createOrbitCamera(engine, { fov: fov.value, yaw: yaw.value, pitch: pitch.value, maxAzimuth: 1.4, maxPolar: 1.2 })
  cam.fit(frameSpec())
  zup = new THREE.Group()
  zup.rotation.x = -Math.PI / 2
  for (const k of ['points', 'lines', 'solids']) { groups[k] = new THREE.Group(); zup.add(groups[k]) }
  groups.surfaces = new THREE.Group()
  engine.scene.add(groups.surfaces)
  engine.scene.add(zup)
  offAfter = engine.onAfterRender(() => { draws++; drawLabels() })
  offResize = engine.onResize(() => syncLineResolution())
  // 선 항목: 간선 위를 가는 점을 고리 간선을 따라 움직인다
  offUpdate = engine.onUpdate((dt) => {
    if (itemId.value !== 'lines' || !runner) return false
    runT += dt * 0.8
    const n = LINE_NODES.length, i = Math.floor(runT) % n
    runner.set(LINE_NODES[i], LINE_NODES[(i + 1) % n], runT % 1)
    return true
  })
  engine.ready.then((ok) => {
    if (!ok) return
    engine.renderer.info.autoReset = false
    makeLights()
    post = createPost(engine.renderer, engine.scene, cam.camera, { exposure: 1, ...BLOOM })
    postFlat = createPost(engine.renderer, engine.scene, cam.camera, { exposure: 1, strength: 0, radius: BLOOM.radius })
    applyClearColor()
    engine.setRender(render)
    buildPoints()
    buildLines()
    buildSolids()
    buildSurface()
    applyMaterials()
    applyVisibility()
    readEngine()
  })
  timer = setInterval(readEngine, 300)
  // 확인용: 자동화 도구가 항목을 바꾸고 상태를 읽는다
  window.__gfxLab = {
    engine, camera: () => cam,
    show(id) { itemId.value = id },
    info: () => ({
      item: itemId.value, engine: engineInfo.value, labels: labelInfo.value, pick: pickInfo.value, bloom: bloomOn.value,
      sun: lights ? lights.sun.position.toArray().map((v) => Math.round(v * 100) / 100) : null,
      drawCalls: drawCalls.value, points: pts ? pts.count() : 0, balls: balls ? balls.count() : groups.solids ? groups.solids.children.length : 0,
    }),
  }
})

onBeforeUnmount(() => {
  clearInterval(timer)
  if (offAfter) offAfter()
  if (offResize) offResize()
  if (offUpdate) offUpdate()
  if (pts) pts.dispose()
  if (lineSet) lineSet.dispose()
  if (lineMat) lineMat.dispose()
  if (runner) runner.dispose()
  if (balls) balls.dispose()
  if (shapes) shapes.dispose()
  for (const m of solidMats) m.dispose()
  if (surface) surface.dispose()
  if (picture) picture.dispose()
  if (labels) labels.dispose()
  if (post) post.dispose()
  if (postFlat) postFlat.dispose()
  if (lights) lights.dispose()
  if (cam) cam.dispose()
  if (engine) engine.dispose()
  delete window.__gfxLab
})

watch(fov, (v) => { if (cam) cam.setFov(v) })
watch([yaw, pitch], fit)
watch(showBounds, applyVisibility)
watch(itemId, () => { pickInfo.value = null; hovered = null; applyMaterials(); applyVisibility() })
watch([sunAz, sunEl], aimLights)
watch(bloomOn, () => { if (engine) engine.invalidate() })
watch([pointShape, pointCount], () => { if (pts) buildPoints() })
watch(lineWidth, setLineWidth)
watch([solidView, ballCount, ballInstanced], () => { if (shapes) buildSolids() })
watch(surfThick, () => { if (surface) buildSurface() })
watch([surfLay, surfOpacity], poseSurface)
</script>

<template>
  <main class="gl">
    <header class="gl-head">
      <h1>gfx 확인</h1>
      <span class="gl-eng">백엔드 {{ engineInfo.backend || '초기화 중' }} · {{ engineInfo.size ? `${engineInfo.size.W}x${engineInfo.size.H}` : '' }} · 해상도 단계 {{ engineInfo.pixelStep }} · 그린 횟수 {{ engineInfo.draws }} · draw call {{ drawCalls }}</span>
    </header>
    <section class="gl-body">
      <nav class="gl-items">
        <button v-for="it in ITEMS" :key="it.id" type="button" :class="{ on: it.id === itemId, wait: !it.live }" @click="itemId = it.id">
          <span>{{ it.title }}</span><code>{{ it.module }}</code><em v-if="!it.live">대기</em>
        </button>
      </nav>
      <div class="gl-stage">
        <div ref="hostRef" class="gl-canvas">
          <canvas ref="canvasRef" @pointermove="onPointerMove" @pointerleave="onPointerLeave"></canvas>
          <div v-if="!item.live" class="gl-wait">
            <b>{{ item.title }}</b>: <code>{{ item.module }}</code> 이 아직 없습니다. 맡은 작업: {{ item.owner }}. 모듈이 들어오면 이 자리에 붙입니다.
          </div>
        </div>
        <p class="gl-hint">끌어서 돌리기 · 휠로 확대 · 기준 도형은 상자 {{ N * N }}개(matteMaterial), 빛은 gfx/lights.js, 그리기는 gfx/post.js. 점, 선, 구·상자 항목은 상자 격자 대신 그 모듈의 물체만 보인다</p>

        <div v-if="itemId === 'points'" class="gl-panel">
          <label>모양 <select v-model="pointShape"><option value="sphere">구</option><option value="disc">원판</option></select></label>
          <label>개수 <input v-model.number="pointCount" type="range" min="10" max="2048" step="1" /> {{ pointCount }}</label>
          <p class="gl-note">createPoints 의 인스턴스 메시 하나로 그린다. 점마다 자리, 반지름, 색이 다르다. 기본 재질이라 빛을 받지 않는다.</p>
        </div>
        <div v-else-if="itemId === 'lines'" class="gl-panel">
          <label>굵기 <input v-model.number="lineWidth" type="range" min="1" max="10" step="0.5" /> {{ lineWidth }}px</label>
          <p class="gl-note">createSegments 로 모은 선분을 createLines 하나로 그린다. 고리 간선 끝에 headPoints 화살촉, 노란 간선은 밝기 배수 2.5 라 블룸으로 번진다. 노란 구는 createEdgeRunner 가 간선을 따라 옮긴다.</p>
        </div>
        <div v-else-if="itemId === 'solids'" class="gl-panel">
          <label>보기 <select v-model="solidView"><option value="shapes">도형 모음</option><option value="balls">구 여러 개</option></select></label>
          <template v-if="solidView === 'balls'">
            <label>구 수 <input v-model.number="ballCount" type="range" min="10" max="1024" step="1" /> {{ ballCount }}</label>
            <label><input v-model="ballInstanced" type="checkbox" /> 인스턴스 하나로(createBallInstances)</label>
          </template>
          <span class="gl-read">draw call {{ drawCalls }}</span>
          <p class="gl-note" v-if="solidView === 'shapes'">둥근 상자 둘(roundedRect, blockCap, blockWall, solidGeometry, 모서리 반경이 다르다), createShapes 의 상자, 원판, 기둥, 구.</p>
          <p class="gl-note" v-else>인스턴스를 끄면 createShapes().ball 로 구마다 메시를 만든다. draw call 수를 견준다.</p>
        </div>
        <div v-else-if="itemId === 'surfaces'" class="gl-panel">
          <label>두께 <input v-model.number="surfThick" type="range" min="0.01" max="0.3" step="0.01" /> {{ surfThick.toFixed(2) }}</label>
          <label>눕힘 lay <input v-model.number="surfLay" type="range" min="0" max="1" step="0.05" /> {{ surfLay.toFixed(2) }}</label>
          <label>불투명도 <input v-model.number="surfOpacity" type="range" min="0" max="1" step="0.05" /> {{ surfOpacity.toFixed(2) }}</label>
          <p class="gl-note">canvasPicture 의 2차원 그림을 createSurface 의 그림 면에 붙이고 그 아래 두께 슬래브를 둔다. setPose 의 lay 로 눕히고 opacity 로 흐리게 한다(0.1 아래면 그림을 숨긴다). DOM 그림 면은 /dev/stage?live=1 에서 본다.</p>
        </div>
        <div v-else-if="itemId === 'camera'" class="gl-panel">
          <label>화각 <input v-model.number="fov" type="range" min="12" max="80" step="1" /> {{ fov }}도</label>
          <label>처음 방향 yaw <input v-model.number="yaw" type="range" min="-1.2" max="1.2" step="0.02" /> {{ yaw.toFixed(2) }}</label>
          <label>pitch <input v-model.number="pitch" type="range" min="0" max="1.2" step="0.02" /> {{ pitch.toFixed(2) }}</label>
          <label><input v-model="showBounds" type="checkbox" /> 담을 범위 상자</label>
          <button type="button" @click="fit">범위 맞춤</button>
          <span class="gl-read">카메라 화각 {{ engineInfo.fov }}도 · 바라보는 점까지 {{ engineInfo.distance }}</span>
        </div>
        <div v-else-if="itemId === 'lights'" class="gl-panel">
          <label>빛 방위각 <input v-model.number="sunAz" type="range" min="-3.1" max="3.1" step="0.05" /> {{ sunAz.toFixed(2) }}</label>
          <label>고도 <input v-model.number="sunEl" type="range" min="0.2" max="1.5" step="0.05" /> {{ sunEl.toFixed(2) }}</label>
          <p class="gl-note">반구광, 그림자를 만드는 방향광, 그림자만 그리는 바닥면. 방향을 바꾸면 setDirection 뒤 fit 으로 그림자 범위를 맞춘다.</p>
        </div>
        <div v-else-if="itemId === 'post'" class="gl-panel">
          <label><input v-model="bloomOn" type="checkbox" /> 블룸</label>
          <span class="gl-read">높이 {{ GLOW_MIN }} 이상 상자는 wallMaterial 의 glow 로 발광한다. 블룸 원천은 glow 출력뿐이다</span>
          <p class="gl-note">끄면 블룸 세기 0 인 후처리로 그린다. glow 출력을 쓰는 재질은 장면 패스의 MRT 없이 renderer.render 로 그리면 셰이더가 깨진다. WebGL2 백엔드에서도 WebGPURenderer 라 블룸이 붙는다.</p>
        </div>
        <div v-else-if="itemId === 'labels'" class="gl-panel">
          <span class="gl-read">칸 한 변 {{ labelInfo.px }}px · 표시 수준 {{ labelInfo.level }}(0 글자 없음, 1 값, 2 이름까지) · 놓은 글자 {{ labelInfo.placed }} / {{ labelInfo.total }} · 가려져 흐린 글자 {{ labelInfo.hidden }}</span>
          <p class="gl-note">확대하거나 멀어지면 표시 수준이 바뀐다. 겹치는 글자는 값이 작은 것부터 뺀다. 가려짐은 gfx/pick.js 의 occluded 로 판정한다.</p>
        </div>
        <div v-else-if="itemId === 'pick'" class="gl-panel">
          <span class="gl-read" v-if="pickInfo">포인터 아래: {{ pickInfo.name }} · part {{ pickInfo.part }} · uv {{ pickInfo.uv }} · 점 {{ pickInfo.point }} · 거리 {{ pickInfo.distance }} · 광선이 지난 물체 {{ pickInfo.count }}</span>
          <span class="gl-read" v-else>상자 위에 포인터를 올리면 이름이 나온다</span>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.gl{max-width:1440px;margin:0 auto;padding:20px 24px 48px;color:var(--fg);}
.gl-head{display:flex;align-items:center;gap:16px;flex-wrap:wrap;}
.gl-head h1{font:600 20px var(--sans);margin:0;}
.gl-eng{font:12px var(--mono);color:var(--fg-mute);}
.gl-body{display:grid;grid-template-columns:260px minmax(0,1fr);gap:20px;align-items:start;margin-top:14px;}
.gl-items{display:flex;flex-direction:column;gap:6px;}
.gl-items button{display:grid;grid-template-columns:1fr auto;gap:2px 8px;text-align:left;font:13px var(--sans);color:var(--fg);background:var(--canvas-cell);border:1px solid var(--line-2);border-radius:6px;padding:7px 10px;cursor:pointer;}
.gl-items button code{grid-column:1;font:11px var(--mono);color:var(--fg-mute);}
.gl-items button em{grid-column:2;grid-row:1 / span 2;align-self:center;font:normal 11px var(--mono);color:var(--fg-mute);}
.gl-items button.on{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 14%,var(--canvas-cell));}
.gl-items button.wait span{color:var(--fg-dim);}
.gl-canvas{position:relative;height:min(68vh,640px);border:1px solid var(--line-2);border-radius:10px;background:var(--bg);overflow:hidden;}
.gl-canvas canvas{display:block;width:100%;height:100%;}
.gl-wait{position:absolute;left:12px;right:12px;top:12px;padding:8px 12px;border:1px solid var(--line-2);border-radius:6px;background:color-mix(in srgb,var(--bg) 82%,transparent);font-size:13px;color:var(--fg-dim);pointer-events:none;}
.gl-hint{margin:6px 0 0;font-size:12px;color:var(--fg-mute);}
.gl-panel{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--fg-dim);}
.gl-panel label{display:flex;align-items:center;gap:6px;}
.gl-panel button{font:inherit;color:var(--fg);background:var(--canvas-cell);border:1px solid var(--line-2);border-radius:6px;padding:5px 10px;cursor:pointer;}
.gl-read{font:12px var(--mono);color:var(--fg-dim);}
.gl-note{flex-basis:100%;margin:0;font-size:12px;color:var(--fg-mute);}
@media (max-width:1000px){.gl-body{grid-template-columns:minmax(0,1fr);}}
</style>
