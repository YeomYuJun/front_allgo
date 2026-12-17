<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import ToggleControl from './ui/ToggleControl.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { useSimulation } from '../composables/useSimulation.js'
import { simulate } from '../services/pendulumApi.js'
import { degToRad, divergence, tip } from '../lib/pendulum.js'
import { POINTS, stage } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { clamp, num } from '../stage/points.js'
import { createPendulumPlot } from '../stage/plots/pendulum.js'
import APP_CARDS from '../content/applications/pendulum.js'
import { LABS } from '../content/labs.js'

const content = LABS['/double-pendulum']
const EPS = 0.012 // 쌍둥이 진자의 출발 각도 차이(라디안)
const BATCH = 120
const DT = 0.1
const TRAIL_MAX = 200
const PARTED = 0.3 // 끝점이 이만큼 벌어진 적이 있으면 갈라진 것으로 본다

const stageRef = ref(null)
const gravity = ref(1.2)
const armRatio = ref(1)
const damping = ref(0)
const theta1Deg = ref(112)
const theta2Deg = ref(153)
const twin = ref(true)
const trail = ref(true)
const apart = ref(0)
const widest = ref(0)
const slow = ref(false)
const failed = ref(false)

/* ---- 주소로 시작 조건을 나눈다: t1/t2(시작 각도) g(중력) ar(팔 길이 비) d(감쇠) ---- */
const route = useRoute()
const router = useRouter()
let urlTimer = null
{
  const q = route.query
  const read = (v, lo, hi) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null }
  const t1 = read(q.t1, -180, 180); if (t1 != null) theta1Deg.value = Math.round(t1)
  const t2 = read(q.t2, -180, 180); if (t2 != null) theta2Deg.value = Math.round(t2)
  const g = read(q.g, 0.3, 2.6); if (g != null) gravity.value = g
  const ar = read(q.ar, 0.5, 1.5); if (ar != null) armRatio.value = ar
  const d = read(q.d, 0, 0.012); if (d != null) damping.value = d
}
function scheduleUrlSync() {
  clearTimeout(urlTimer)
  urlTimer = setTimeout(() => {
    router.replace({ query: {
      t1: String(theta1Deg.value), t2: String(theta2Deg.value),
      g: gravity.value.toFixed(1), ar: armRatio.value.toFixed(2), d: damping.value.toFixed(3),
    } }).catch(() => {})
  }, 400)
}

/* ---- 계산 ---- */
let trailA = [], trailB = [], prev = null, last = null, stepAt = 0, dirty = false, gone = false

async function fetchSteps(pair, n) {
  const timer = setTimeout(() => { slow.value = true }, 400)
  try {
    const r = await simulate({ state: pair, gravity: gravity.value, armRatio: armRatio.value, damping: damping.value, steps: n }, { quiet: true })
    failed.value = false
    return r.steps
  } catch (e) {
    failed.value = true
    throw e
  } finally {
    clearTimeout(timer)
    slow.value = false
  }
}
const sim = useSimulation({ fetchBatch: fetchSteps, onStep: push, batch: BATCH, initialSpeed: 30 })
const { playing, count, speed } = sim

function push(pair) {
  if (!pair) return
  const r = armRatio.value, a = tip(pair.a, r), b = tip(pair.b, r)
  for (const [list, p] of [[trailA, a], [trailB, b]]) { list.push([p.x2, p.y2]); if (list.length > TRAIL_MAX) list.shift() }
  prev = last || pair
  last = pair
  stepAt = performance.now()
  apart.value = divergence(pair.a, pair.b, r)
  widest.value = Math.max(widest.value, apart.value)
  dirty = true
}
function initialPair() {
  const t1 = degToRad(theta1Deg.value), t2 = degToRad(theta2Deg.value)
  return { a: { t1, t2, w1: 0, w2: 0 }, b: { t1: t1 + EPS, t2, w1: 0, w2: 0 } }
}
function resetSim() {
  trailA = []
  trailB = []
  prev = last = null
  widest.value = 0
  sim.reset(initialPair())
}
// 움직임 줄이기에서는 재생하지 않고 자취가 다 그려진 모습을 바로 보인다
let turn = 0
async function settle() {
  const id = ++turn
  resetSim()
  try {
    const steps = await fetchSteps(initialPair(), TRAIL_MAX)
    if (gone || id !== turn) return
    for (const s of steps.slice(0, -1)) push(s)
    sim.reset(steps.at(-1))
    count.value = TRAIL_MAX
  } catch (e) {
    console.error('Pendulum request failed:', e)
  }
}

/* ---- 그림 ---- */
const picture = createPendulumPlot(POINTS)
let pose = null

// 걸음과 걸음 사이에도 끊기지 않게, 마지막 걸음을 지난 시간만큼만 보인다
function advance() {
  const f = playing.value ? clamp((performance.now() - stepAt) * speed.value / 1000) : 1, r = armRatio.value
  const between = (k) => tip({ t1: prev[k].t1 + (last[k].t1 - prev[k].t1) * f, t2: prev[k].t2 + (last[k].t2 - prev[k].t2) * f }, r)
  pose = { a: between('a'), b: between('b') }
  picture.setRatio(r)
  return f >= 1
}
const lines = () => {
  const line = (list, p) => (list.length > 1 ? [...list.slice(0, -1), [p.x2, p.y2]] : null)
  return [trail.value ? line(trailA, pose.a) : null, trail.value && twin.value ? line(trailB, pose.b) : null]
}
const plot = useLabStage(stageRef, {
  lab: 'pendulum',
  mode: MODE.order,
  get wide() { return picture.wide },
  view: () => [0, 0.02, 1, 0, 0, 1],
  tick() {
    if (stage.state.docked && picture.fit(...stage.size(), window.devicePixelRatio)) draw(false)
    if (dirty) { dirty = !advance(); plot.patch(picture.live(...lines())) }
    return 1.7
  },
  inkKey: () => [pose, twin.value],
  ink: (c, pr) => { if (pose) picture.ink(c, pr, pose.a, twin.value ? pose.b : null) },
  restore: () => draw(false),
})
function draw(morph) { advance(); plot.redraw(picture.build(...lines()), morph) }

watch([gravity, armRatio, damping], () => { if (plot.calm && !playing.value) settle(); else { sim.invalidate(); dirty = true } scheduleUrlSync() })
watch([theta1Deg, theta2Deg], () => { if (plot.calm) settle(); else resetSim(); scheduleUrlSync() })
watch([twin, trail], () => { dirty = true })

onMounted(() => {
  resetSim()
  draw(true)
  if (plot.calm) settle()
  else sim.play()
})
onBeforeUnmount(() => { gone = true; clearTimeout(urlTimer) })

/* ---- 조작 ---- */
const runLabel = computed(() => (failed.value ? '다시 시도' : playing.value ? '멈춤' : '재생'))
function run() {
  if (playing.value) { sim.pause(); return }
  failed.value = false
  sim.play()
}
function toStart() { turn++; resetSim() }
function stepOnce() { if (!playing.value) sim.step() }
useLabHotkeys({ onPlayPause: run, onReset: toStart, onStepForward: stepOnce })

async function applyPreset(p) {
  gravity.value = p.gravity
  armRatio.value = p.armRatio
  damping.value = p.damping
  twin.value = p.twin
  trail.value = p.trail
  speed.value = p.speed
  theta1Deg.value = p.theta1Deg
  theta2Deg.value = p.theta2Deg
  // 값이 바뀌며 처음 자리로 돌아간 다음에 움직인다
  await nextTick()
  if (plot.calm) settle()
  else { resetSim(); sim.play() }
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const reads = computed(() => [
  { k: '시간', v: `${(count.value * DT).toFixed(1)}초`, acc: true },
  { k: '벌어진 거리', v: twin.value ? apart.value.toFixed(2) : '-' },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!twin.value) return ''
  return widest.value < PARTED ? '두 진자가 아직 거의 같이 움직입니다' : '두 진자의 궤적이 갈라졌습니다'
})
const tone = computed(() => (failed.value ? 'danger' : ''))
const deg = (v) => `${v < 0 ? '−' : ''}${Math.abs(v)}°`
const one = (v) => num(v, 1), two = (v) => num(v, 2), three = (v) => num(v, 3)
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="still" eq="θ″ = f(θ, θ′)" :reads="reads" :status="status" :tone="tone" label="이중 진자와, 각도를 조금 다르게 놓은 쌍둥이 진자, 두 끝점의 자취" />
      <StageBar more-label="진자 설정">
        <template #pick>
          <div class="main">
            <RangeField v-model="theta1Deg" inline :min="-180" :max="180" :step="1" label="시작 θ₁" :format="deg" />
            <RangeField v-model="theta2Deg" inline :min="-180" :max="180" :step="1" label="시작 θ₂" :format="deg" />
          </div>
        </template>
        <template #acts><AppButton class="run" @click="run">{{ runLabel }}</AppButton></template>
        <template #fields>
          <div class="steps">
            <AppButton variant="plain" :disabled="playing" @click="stepOnce">다음 단계</AppButton>
            <AppButton variant="plain" @click="toStart">처음으로</AppButton>
          </div>
        </template>
        <template #toggles>
          <ToggleControl v-model="twin" label="쌍둥이 진자" />
          <ToggleControl v-model="trail" label="자취" />
        </template>
        <template #more>
          <RangeField v-model="gravity" inline :min="0.3" :max="2.6" :step="0.1" label="중력 g" :format="one" />
          <RangeField v-model="armRatio" inline :min="0.5" :max="1.5" :step="0.05" label="팔 길이 비" :format="two" />
          <RangeField v-model="damping" inline :min="0" :max="0.012" :step="0.001" label="감쇠" :format="three" />
          <RangeField v-model="speed" inline :min="5" :max="60" :step="1" label="속도" />
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
/* 끌어서 하는 조작이 없는 무대 */
.still :deep(.surface){cursor:default;}
/* 글이 바뀌어도 옆 버튼이 밀리지 않게 한다 */
.run{min-width:96px;}
.main{display:flex;align-items:center;flex-wrap:wrap;gap:4px 24px;}
.steps{display:flex;gap:8px;}
@media (max-width:860px){ .main{order:1;width:100%;} .steps{width:100%;} .steps :deep(.btn){flex:1;} }
</style>
