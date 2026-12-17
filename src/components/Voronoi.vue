<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import ToggleControl from './ui/ToggleControl.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { compute } from '../services/voronoiApi.js'
import { randomSites } from '../lib/voronoi.js'
import { POINTS } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { planeFromScreen } from '../stage/plots/plane.js'
import { voronoiAt, voronoiInk, voronoiPoints, voronoiView } from '../stage/plots/voronoi.js'
import APP_CARDS from '../content/applications/voronoi.js'
import { LABS } from '../content/labs.js'

const content = LABS['/voronoi']

const GRID = 100
const DRAG_R = 0.035 // 이 거리 안을 누르면 그 점을 잡는다
const MOST = 64 // 백엔드가 받는 점의 최대 개수
const METRICS = [
  { value: 'euclid', label: 'Euclidean' },
  { value: 'manhattan', label: 'Manhattan' },
]

const stageRef = ref(null)
const count = ref(10)
const metric = ref('euclid')
const delaunay = ref(false)
const sites = shallowRef(randomSites(10))
const result = shallowRef(null) // 마지막 응답과 그때의 값: { owner, edges, sites, metric }
const held = ref(-1) // 잡고 있는 점의 번호
const cursor = ref(null) // 방향키로 옮기는 자리 [u, v]
const full = ref(false)
const slow = ref(false)
const failed = ref(false)

/* ---- 그림 ---- */
const plot = useLabStage(stageRef, {
  lab: 'voronoi',
  mode: MODE.order,
  wide: 0.01, // 크기는 voronoiView 가 무대에 맞춘다
  view: voronoiView,
  tick: () => 9,
  inkKey: () => [sites.value, held.value, cursor.value, delaunay.value],
  ink: (c, pr) => voronoiInk(c, pr, {
    sites: sites.value, held: held.value, cursor: cursor.value,
    // 점이 늘거나 줄어든 뒤 응답이 오기 전에는 앞 응답의 번호가 맞지 않는다
    edges: delaunay.value && result.value?.sites.length === sites.value.length ? result.value.edges : null,
  }),
  down(x, y, pr) {
    cursor.value = null
    held.value = -1
    const f = fieldAt(x, y, pr)
    if (!inside(f)) return
    const i = nearestSite(f)
    if (i >= 0) held.value = i; else addSite(f)
  },
  drag(x, y, pr) { if (held.value >= 0) moveSite(fieldAt(x, y, pr)) },
  key: onStageKey,
  restore: () => draw(false),
})
const fieldAt = (x, y, pr) => planeFromScreen(pr, voronoiAt)(x, y)
const inside = ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1
function draw(morph) { plot.redraw(voronoiPoints(POINTS, result.value || {}), morph) }

/* ---- 응답: 한 번에 하나만 요청하고, 기다리는 동안 값이 바뀌면 마지막 값으로 다시 요청한다 ---- */
let computing = false, again = false, first = true, gone = false, slowTimer = null
async function recompute() {
  if (!sites.value.length) { again = false; result.value = null; failed.value = false; draw(false); return }
  if (computing) { again = true; return }
  computing = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  const at = { sites: sites.value, metric: metric.value }
  try {
    const res = await compute({ ...at, grid: GRID }, { quiet: true })
    if (gone) return
    failed.value = false
    // 기다리는 동안 점을 모두 지웠으면 버린다
    if (sites.value.length) { result.value = { ...at, owner: res.owner, edges: res.edges }; draw(first); first = false }
  } catch (e) {
    if (gone) return
    console.error('Voronoi compute failed:', e)
    failed.value = sites.value.length > 0
    // 그린 적이 없으면 테두리와 점이라도 보인다
    if (first) { draw(true); first = false }
  } finally {
    computing = false
    if (again && !gone) { again = false; recompute() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}

/* ---- 점 ---- */
function setSites(list) {
  sites.value = list
  count.value = list.length
  full.value = false
  recompute()
}
function nearestSite([u, v]) {
  let best = -1, far = DRAG_R * DRAG_R
  sites.value.forEach((s, i) => { const d = (s[0] - u) ** 2 + (s[1] - v) ** 2; if (d < far) { far = d; best = i } })
  return best
}
function addSite(f) {
  if (sites.value.length >= MOST) { full.value = true; return }
  setSites([...sites.value, f])
}
function moveSite([u, v]) {
  const list = sites.value.slice()
  list[held.value] = [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))]
  sites.value = list
  recompute()
}
const release = () => { if (!cursor.value) held.value = -1 }

// 모두 지운 뒤 새로 뿌릴 때는 지우기 전의 점 수를 쓴다
let last = 10
function randomize() { held.value = -1; setSites(randomSites(count.value || last)) }
function clearSites() { last = count.value || last; held.value = -1; setSites([]) }

// 방향키로 자리를 옮기고 Space 로 점을 놓거나 잡는다
const MOVE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
function onStageKey(e) {
  const to = MOVE[e.key], clip = (v) => Math.max(0, Math.min(1, v)), step = e.shiftKey ? 0.1 : 0.02
  if (to) {
    const [u, v] = cursor.value || [0.5, 0.5]
    cursor.value = [clip(u + to[0] * step), clip(v + to[1] * step)]
    if (held.value >= 0) moveSite(cursor.value)
  } else if (e.key === ' ' && cursor.value) {
    if (held.value >= 0) held.value = -1
    else { const i = nearestSite(cursor.value); if (i >= 0) { held.value = i; cursor.value = sites.value[i] } else addSite(cursor.value) }
  } else return false
  e.stopPropagation()
  return true
}

function applyPreset(p) {
  metric.value = p.metric
  delaunay.value = p.delaunay
  held.value = -1
  cursor.value = null
  setSites(randomSites(p.count))
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

// 슬라이더로 바꾼 점 수에 맞춰 점을 더하거나 뺀다
watch(count, (n) => {
  const now = sites.value
  if (n === now.length) return
  held.value = -1
  setSites(n > now.length ? [...now, ...randomSites(n - now.length)] : now.slice(0, n))
})
watch(metric, recompute)

onMounted(() => { recompute(); window.addEventListener('pointerup', release) })
onBeforeUnmount(() => { gone = true; clearTimeout(slowTimer); window.removeEventListener('pointerup', release) })

useLabHotkeys({ onReset: randomize })

/* ---- 글 ---- */
const reads = computed(() => [
  { k: '점 수', v: sites.value.length, acc: true },
  { k: '거리', v: METRICS.find((m) => m.value === metric.value).label },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  return full.value ? `점은 ${MOST}개까지 놓을 수 있습니다` : ''
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" draws eq="|x − p<sub>i</sub>| ≤ |x − p<sub>j</sub>|" hint="빈 곳을 누르면 점이 생기고, 점을 끌면 옮겨집니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : full ? 'warn' : ''"
        label="보로노이 다이어그램. 방향키로 자리를 옮기고 Space 로 점을 놓거나 잡습니다" />
      <StageBar>
        <template #pick><SegControl v-model="metric" :options="METRICS" label="거리" /></template>
        <template #acts>
          <AppButton v-if="failed" variant="ghost" @click="recompute">다시 시도</AppButton>
          <AppButton variant="ghost" @click="clearSites">모두 지우기</AppButton>
          <AppButton variant="ghost" @click="randomize">새로 뿌리기</AppButton>
        </template>
        <template #fields>
          <!-- 지우거나 눌러서 2~40 을 벗어난 점 수도 슬라이더에 그대로 보인다 -->
          <RangeField v-model="count" inline :min="Math.min(2, count)" :max="Math.max(40, count)" label="점 수" />
        </template>
        <template #toggles><ToggleControl v-model="delaunay" label="Delaunay" /></template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
