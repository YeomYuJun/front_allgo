<script setup>
// 개발 전용 gfx 확인 화면. 장면 노드 없이 packages/scenekit/gfx 모듈만으로 그래픽 기본 요소를 하나씩 보인다.
// 아직 들어오지 않은 모듈은 항목만 두고 대기로 표시한다. 기준 도형(상자 격자)은 이 화면이 three 로 직접 만든다.
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import * as THREE from 'three'
import { createEngine } from '@allgomath/scenekit/gfx/engine.js'
import { createOrbitCamera } from '@allgomath/scenekit/gfx/camera.js'
import { detailLevel, screenLength } from '@allgomath/scenekit/gfx/labels.js'
import { createLabelLayer, viewProjection } from '@allgomath/scenekit/gfx/labelLayer.js'

// 항목과 그 항목을 그리는 gfx 모듈. live 가 아니면 그 모듈을 맡은 작업이 넣은 뒤 이 화면에 붙인다
const ITEMS = [
  { id: 'points', title: '점', module: 'gfx/points.js', owner: '선, 입체, 점 작업' },
  { id: 'lines', title: '선', module: 'gfx/lines.js', owner: '선, 입체, 점 작업' },
  { id: 'surfaces', title: '면', module: 'gfx/surfaces.js', owner: '배정 없음' },
  { id: 'solids', title: '구·상자', module: 'gfx/solids.js', owner: '선, 입체, 점 작업' },
  { id: 'camera', title: '카메라·화각', module: 'gfx/camera.js', live: true },
  { id: 'lights', title: '빛·그림자', module: 'gfx/lights.js', owner: '빛, 후처리, 재질 작업' },
  { id: 'post', title: '후처리', module: 'gfx/post.js', owner: '빛, 후처리, 재질 작업' },
  { id: 'labels', title: '글자', module: 'gfx/labels.js, gfx/labelLayer.js', live: true },
  { id: 'pick', title: '판정', module: 'gfx/pick.js', owner: '스프링, 판정, 글자층 작업' },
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
const engineInfo = shallowRef({})
const labelInfo = shallowRef({ px: 0, level: 0, placed: 0, total: 0 })

// 기준 도형: N x N 상자 격자. 높이는 자리로 정한 값(0..1)이다
const N = 6
const CELL = 0.5
const heights = Array.from({ length: N * N }, (_, i) => 0.15 + (((i * 37) % 11) / 10) * 0.85)

let engine = null
let cam = null
let labels = null
let world = null
let boundsHelper = null
let offAfter = null
let draws = 0

function buildWorld() {
  const g = new THREE.Group()
  const geo = new THREE.BoxGeometry(CELL * 0.86, 1, CELL * 0.86)
  // 빛 모듈이 들어오기 전에는 빛과 무관하게 면 방향으로 칠하는 재질을 쓴다
  const mat = new THREE.MeshNormalMaterial()
  for (let i = 0; i < N * N; i++) {
    const h = heights[i] * 1.6
    const m = new THREE.Mesh(geo, mat)
    m.scale.y = h
    m.position.set(((i % N) - (N - 1) / 2) * CELL, h / 2, (Math.floor(i / N) - (N - 1) / 2) * CELL)
    m.name = `b${i}`
    g.add(m)
  }
  const grid = new THREE.GridHelper(N * CELL, N, 0x5d6a80, 0x2c3442)
  g.add(grid)
  return g
}

// 카메라가 담을 범위(세계 단위)와 그 꼭짓점
function frameSpec() {
  const w = N * CELL, top = 1.6
  const pts = []
  for (const x of [-w / 2, w / 2]) for (const y of [0, top]) for (const z of [-w / 2, w / 2]) pts.push([x, y, z])
  return { width: w, height: top, depth: w / 2, yaw: yaw.value, pitch: pitch.value, margin: 1.12, points: pts, target: [0, top / 2, 0] }
}

function makeCamera() {
  if (cam) cam.dispose()
  cam = createOrbitCamera(engine, { fov: fov.value, yaw: yaw.value, pitch: pitch.value, maxAzimuth: 1.4, maxPolar: 1.2 })
  // 휠 확대는 OrbitControls 가 이벤트 안에서 바로 반영하므로 change 이벤트로 다시 그리게 한다
  cam.controls.addEventListener('change', () => engine.invalidate())
  cam.fit(frameSpec())
}

function fit() { if (cam) cam.fit(frameSpec()) }

// 엔진이 캔버스 크기를 읽었으면 바로, 아니면 처음 크기를 읽은 뒤에 fn 을 부른다
function whenSized(fn) {
  const { W, H } = engine.size()
  if (W && H) { fn(); return }
  let done = false
  const off = engine.onResize(() => {
    if (done) return
    done = true
    queueMicrotask(() => { off(); fn() })
  })
}

// 글자: 상자마다 기준점(윗면 가운데)에 높이 값과 이름을 단다. 표시 수준은 칸 한 변의 화면 길이로 정한다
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
    for (let i = 0; i < N * N; i++) {
      const m = world.children[i]
      const v = heights[i].toFixed(2)
      items.push({ id: m.name, at: [m.position.x, m.scale.y, m.position.z], text: level === 2 ? `${m.name} ${v}` : v, size: 12, priority: heights[i], anchor: 'above' })
    }
  }
  const placed = labels.draw(items, { matrix, W, H, dpr: Math.min(window.devicePixelRatio || 1, 2) })
  labelInfo.value = { px: Math.round(px), level, placed: placed.length, total: items.length }
}

function readEngine() {
  if (!engine) return
  const c = cam ? cam.camera : null
  engineInfo.value = {
    backend: engine.backend(),
    size: engine.size(),
    pixelStep: engine.pixelStep(),
    draws,
    fov: c ? Math.round(c.fov * 10) / 10 : null,
    distance: c ? Math.round(c.position.distanceTo(cam.controls.target) * 100) / 100 : null,
  }
}

let timer = null
onMounted(() => {
  engine = createEngine(canvasRef.value)
  world = buildWorld()
  engine.scene.add(world)
  boundsHelper = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(-N * CELL / 2, 0, -N * CELL / 2), new THREE.Vector3(N * CELL / 2, 1.6, N * CELL / 2)), 0xf5c542)
  engine.scene.add(boundsHelper)
  labels = createLabelLayer(hostRef.value)
  offAfter = engine.onAfterRender(() => { draws++; drawLabels() })
  // fit 은 캔버스 크기가 정해진 뒤에 불러야 처음 방향과 바라보는 점이 맞는다
  engine.ready.then(() => whenSized(() => { makeCamera(); readEngine() }))
  timer = setInterval(readEngine, 300)
  // 확인용: 자동화 도구가 항목을 바꾸고 상태를 읽는다
  window.__gfxLab = {
    engine, camera: () => cam,
    show(id) { itemId.value = id },
    info: () => ({ item: itemId.value, engine: engineInfo.value, labels: labelInfo.value }),
  }
})

onBeforeUnmount(() => {
  clearInterval(timer)
  if (offAfter) offAfter()
  if (labels) labels.dispose()
  if (cam) cam.dispose()
  if (engine) engine.dispose()
  delete window.__gfxLab
})

watch(fov, () => { if (engine && engine.isReady()) makeCamera() })
watch([yaw, pitch], fit)
watch(showBounds, (v) => { if (boundsHelper) { boundsHelper.visible = v; engine.invalidate() } })
watch(itemId, () => { if (engine) engine.invalidate() })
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
          <canvas ref="canvasRef"></canvas>
          <div v-if="!item.live" class="gl-wait">
            <b>{{ item.title }}</b>: <code>{{ item.module }}</code> 이 아직 없습니다. 맡은 작업: {{ item.owner }}. 모듈이 들어오면 이 자리에 붙입니다.
          </div>
        </div>
        <p class="gl-hint">끌어서 돌리기 · 휠로 확대 · 기준 도형은 빛과 무관한 면 방향 재질(MeshNormalMaterial)로 칠한 상자 {{ N * N }}개</p>

        <div v-if="itemId === 'camera'" class="gl-panel">
          <label>화각 <input v-model.number="fov" type="range" min="12" max="80" step="1" /> {{ fov }}도</label>
          <label>처음 방향 yaw <input v-model.number="yaw" type="range" min="-1.2" max="1.2" step="0.02" /> {{ yaw.toFixed(2) }}</label>
          <label>pitch <input v-model.number="pitch" type="range" min="0" max="1.2" step="0.02" /> {{ pitch.toFixed(2) }}</label>
          <label><input v-model="showBounds" type="checkbox" /> 담을 범위 상자</label>
          <button type="button" @click="fit">범위 맞춤</button>
          <span class="gl-read">카메라 화각 {{ engineInfo.fov }}도 · 바라보는 점까지 {{ engineInfo.distance }}</span>
          <p class="gl-note">화각을 바꾸면 createOrbitCamera 를 그 화각으로 다시 만들고 fit 을 부른다. fit 이 화각을 처음 값으로 되돌리므로 화각만 바꾸는 함수는 없다.</p>
        </div>
        <div v-else-if="itemId === 'labels'" class="gl-panel">
          <span class="gl-read">칸 한 변 {{ labelInfo.px }}px · 표시 수준 {{ labelInfo.level }}(0 글자 없음, 1 값, 2 이름까지) · 놓은 글자 {{ labelInfo.placed }} / {{ labelInfo.total }}</span>
          <p class="gl-note">확대하거나 멀어지면 표시 수준이 바뀐다. 겹치는 글자는 값이 작은 것부터 뺀다. 가려짐 판정은 gfx/pick.js 가 들어오면 붙인다.</p>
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
