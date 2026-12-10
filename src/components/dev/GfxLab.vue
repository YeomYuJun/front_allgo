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
import { matteMaterial, wallMaterial } from '@allgomath/scenekit/gfx/materials.js'
import { createPicker } from '@allgomath/scenekit/gfx/pick.js'

// 항목과 그 항목을 그리는 gfx 모듈. live 가 아니면 그 모듈을 맡은 작업이 넣은 뒤 이 화면에 붙인다
const ITEMS = [
  { id: 'points', title: '점', module: 'gfx/points.js', owner: '선, 입체, 점 작업' },
  { id: 'lines', title: '선', module: 'gfx/lines.js', owner: '선, 입체, 점 작업' },
  { id: 'surfaces', title: '면', module: 'gfx/surfaces.js', owner: '배정 없음' },
  { id: 'solids', title: '구·상자', module: 'gfx/solids.js', owner: '선, 입체, 점 작업' },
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
let post = null
let picker = null
let world = null
let boxes = []
let boundsHelper = null
let offAfter = null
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

function worldBounds() { return new THREE.Box3().setFromObject(world) }

// 광원 방향(방위각, 고도)에서 빛이 오는 쪽 벡터
function sunDir() {
  const a = sunAz.value, e = sunEl.value
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
}

// 빛 묶음을 지금 방향으로 다시 만든다(방향은 만들 때의 인자다)
function makeLights() {
  if (lights) lights.dispose()
  const d = sunDir()
  lights = createLights(engine.renderer, engine.scene, {
    sky: new THREE.Color('#f2f5ff'), groundColor: new THREE.Color('#5d6a80'), hemi: 1.1, sun: 2.3,
    shadowSize: 2048, shadowBias: -0.0004, normalBias: 0.012, groundShadow: 0.45, gap: 0.02,
    dirStand: d, dirFloor: d,
  })
  lights.fit(worldBounds(), { floor: true })
  engine.invalidate()
}

// 그리기: 블룸을 켜면 후처리를 거치고, 끄면 renderer.render 로 그린다. 그림자 맵이 낡았으면 먼저 맞춘다
function render() {
  if (lights && lights.dirty()) lights.fit(worldBounds(), { floor: true })
  if (post && bloomOn.value) post.render()
  else engine.renderer.render(engine.scene, cam.camera)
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
  offAfter = engine.onAfterRender(() => { draws++; drawLabels() })
  engine.ready.then((ok) => {
    if (!ok) return
    makeLights()
    post = createPost(engine.renderer, engine.scene, cam.camera, { exposure: 1, ...BLOOM })
    applyClearColor()
    engine.setRender(render)
    applyMaterials()
    readEngine()
  })
  timer = setInterval(readEngine, 300)
  // 확인용: 자동화 도구가 항목을 바꾸고 상태를 읽는다
  window.__gfxLab = {
    engine, camera: () => cam,
    show(id) { itemId.value = id },
    info: () => ({ item: itemId.value, engine: engineInfo.value, labels: labelInfo.value, pick: pickInfo.value, bloom: bloomOn.value, sun: lights ? lights.sun.position.toArray().map((v) => Math.round(v * 100) / 100) : null }),
  }
})

onBeforeUnmount(() => {
  clearInterval(timer)
  if (offAfter) offAfter()
  if (labels) labels.dispose()
  if (post) post.dispose()
  if (lights) lights.dispose()
  if (cam) cam.dispose()
  if (engine) engine.dispose()
  delete window.__gfxLab
})

watch(fov, (v) => { if (cam) cam.setFov(v) })
watch([yaw, pitch], fit)
watch([showBounds, itemId], () => { if (boundsHelper) { boundsHelper.visible = itemId.value === 'camera' && showBounds.value; engine.invalidate() } })
watch(itemId, () => { pickInfo.value = null; hovered = null; applyMaterials() })
watch([sunAz, sunEl], () => { if (engine && engine.isReady()) makeLights() })
watch(bloomOn, () => { if (engine) engine.invalidate() })
</script>

<template>
  <main class="gl">
    <header class="gl-head">
      <h1>gfx 확인</h1>
      <span class="gl-eng">백엔드 {{ engineInfo.backend || '초기화 중' }} · {{ engineInfo.size ? `${engineInfo.size.W}x${engineInfo.size.H}` : '' }} · 해상도 단계 {{ engineInfo.pixelStep }} · 그린 횟수 {{ engineInfo.draws }}</span>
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
        <p class="gl-hint">끌어서 돌리기 · 휠로 확대 · 기준 도형은 상자 {{ N * N }}개(matteMaterial), 빛은 gfx/lights.js, 그리기는 gfx/post.js</p>

        <div v-if="itemId === 'camera'" class="gl-panel">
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
          <p class="gl-note">반구광, 그림자를 만드는 방향광, 그림자만 그리는 바닥면. 방향을 바꾸면 createLights 를 그 방향으로 다시 만들고 fit 으로 그림자 범위를 맞춘다.</p>
        </div>
        <div v-else-if="itemId === 'post'" class="gl-panel">
          <label><input v-model="bloomOn" type="checkbox" /> 블룸</label>
          <span class="gl-read">높이 {{ GLOW_MIN }} 이상 상자는 wallMaterial 의 glow 로 발광한다. 블룸 원천은 glow 출력뿐이다</span>
          <p class="gl-note">끄면 renderer.render 로 그린다(톤 매핑은 그대로). WebGL2 백엔드에서도 WebGPURenderer 라 블룸이 붙는다.</p>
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
