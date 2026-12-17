<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import { descend as fetchDescent, surface as fetchSurface } from '../services/plotterApi.js'
import { FUNCTIONS } from '../lib/plotter.js'
import { POINTS } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { num } from '../stage/points.js'
import { createSurface, describeDescent, pickOnSurface, plotterInk, plotterPoints, plotterProgress, plotterView } from '../stage/plots/plotter.js'
import APP_CARDS from '../content/applications/plotter.js'
import { LABS } from '../content/labs.js'

const content = LABS['/plotter']

const stageRef = ref(null)
const fn = ref('saddle')
const range = ref(2.4)
const resolution = ref(30)
const wireframe = ref(true)
const axesOn = ref(true)
const criticalOn = ref(true)
const heightColorOn = ref(true)
const startX = ref(1.4)
const startY = ref(0.1)
const learningRate = ref(0.08)
const maxIterations = ref(60)

const result = ref(null) // 지금 그림의 응답과 그때의 값: { surface, critical, path, end, fn, range }
const shown = ref(0) // 화면에 보인 걸음 번호(소수)
const going = ref(false)
const slow = ref(false)
const failed = ref(false)

const steps = computed(() => (result.value ? result.value.path.length - 1 : 0))
const clampToRange = (v) => Number(Math.max(-range.value, Math.min(range.value, v)).toFixed(2))

/* ---- 그림 ---- */
const plot = useLabStage(stageRef, {
  lab: 'plotter',
  mode: MODE.order,
  orbit: true,
  view: () => plotterView(result.value?.fn),
  tick(dt, calm) {
    if (!result.value) return null
    if (going.value) {
      // 반복이 많아도 5초 안에 끝나게 속도를 맞춘다
      shown.value = calm ? steps.value : Math.min(steps.value, shown.value + dt * Math.max(22, steps.value / 5))
      if (shown.value >= steps.value) going.value = false
    }
    return plotterProgress(shown.value, steps.value, going.value)
  },
  inkKey: () => [criticalOn.value, shown.value],
  ink: (c, pr) => plotterInk(c, pr, result.value, { step: shown.value, axes: axesOn.value, critical: criticalOn.value }),
  press(x, y, pr) {
    const p = result.value && pickOnSurface(result.value.surface, x, y, pr)
    if (p) { startX.value = clampToRange(p.x); startY.value = clampToRange(p.y) }
  },
  restore: () => draw(false),
})

function draw(morph) {
  const r = result.value
  if (r) plot.redraw(plotterPoints(POINTS, r.surface, r.path, { wire: wireframe.value, axes: axesOn.value, heat: heightColorOn.value }), morph)
}

/* ---- 응답 ---- */
let busy = false, again = false, needSurface = true, morphNext = false, descentTimer = null, slowTimer = null, raw = null, gone = false

// 한 번에 하나만 요청하고, 기다리는 동안 값이 또 바뀌면 끝난 뒤 마지막 값으로 한 번 더 요청한다
async function load() {
  clearTimeout(descentTimer)
  if (busy) { again = true; return }
  busy = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  const withSurface = needSurface || !raw, morph = morphNext
  needSurface = morphNext = false
  const at = { fn: fn.value, range: range.value, resolution: resolution.value }
  try {
    const [surface, descent] = await Promise.all([
      withSurface ? fetchSurface(at, { quiet: true }) : raw,
      fetchDescent({
        fn: at.fn, startX: startX.value, startY: startY.value, learningRate: learningRate.value,
        maxIterations: maxIterations.value, classic: true, range: at.range,
      }, { quiet: true }),
    ])
    if (gone) return
    raw = surface
    result.value = {
      surface: withSurface ? createSurface(surface, at.fn, at.range) : result.value.surface,
      critical: surface.critical, path: descent.path, end: describeDescent(descent, at.range), fn: at.fn, range: at.range,
    }
    failed.value = false
    going.value = false
    shown.value = steps.value
    draw(morph)
  } catch (e) {
    console.error('Plotter request failed:', e)
    failed.value = true
    going.value = false
    needSurface = needSurface || withSurface
    morphNext = morphNext || morph
  } finally {
    busy = false
    if (again && !gone) { again = false; load() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}

// 같은 순간에 바뀐 값들은 요청 하나로 묶는다
let queued = false
function loadSurface(morph) {
  needSurface = true
  morphNext = morphNext || morph
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; if (!gone) load() })
}
function scheduleDescent() { clearTimeout(descentTimer); descentTimer = setTimeout(load, 160) }

watch(fn, () => loadSurface(true))
watch(resolution, () => loadSurface(false))
watch(range, () => {
  // 시작점이 줄어든 정의역 안에 남게 한다
  startX.value = clampToRange(startX.value)
  startY.value = clampToRange(startY.value)
  loadSurface(false)
})
watch([startX, startY, learningRate, maxIterations], scheduleDescent)
watch(wireframe, () => draw(true))
watch([axesOn, heightColorOn], () => draw(false))

onMounted(() => loadSurface(true))
onBeforeUnmount(() => { gone = true; clearTimeout(descentTimer); clearTimeout(slowTimer) })

/* ---- 실행 ---- */
const runLabel = computed(() => {
  if (failed.value) return '다시 시도'
  if (going.value) return '멈춤'
  return ran.value ? '다시 실행' : '경사하강 실행'
})
const ran = ref(false)
watch(result, () => { ran.value = false })
function run() {
  if (failed.value) { load(); return }
  if (!result.value) return
  if (going.value) { going.value = false; return }
  ran.value = true
  shown.value = 0
  going.value = true
}
function showResult() { going.value = false; shown.value = steps.value }

useLabHotkeys({ onPlayPause: run, onReset: showResult })

function applyPreset(p) {
  fn.value = p.fn
  range.value = p.range
  startX.value = p.startX
  startY.value = p.startY
  learningRate.value = p.learningRate
  maxIterations.value = p.maxIterations
  heightColorOn.value = p.heightColorOn
  criticalOn.value = p.criticalOn
  plot.resetOrbit()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const meta = computed(() => FUNCTIONS.find((f) => f.value === fn.value))
const domain = computed(() => `x, y = −${range.value.toFixed(1)} ~ ${range.value.toFixed(1)}`)
const reads = computed(() => {
  const r = result.value, p = r?.path[Math.min(steps.value, Math.floor(shown.value))]
  return [
    { k: '반복', v: p ? `${Math.floor(shown.value)} / ${maxIterations.value}` : '-' },
    { k: 'f(x, y)', v: p ? num(p.z, 4) : '-', acc: true },
    { k: '위치', v: p ? `${num(p.x)}, ${num(p.y)}` : '-' },
    { k: '기울기 크기', v: p ? Math.hypot(p.gradientX, p.gradientY).toFixed(4) : '-' },
  ]
})
function describe(e) {
  if (e.kind === 'converged') return `결과: ${e.steps}번 만에 수렴합니다`
  if (e.kind === 'diverging') return '결과: 함숫값이 커집니다. 학습률을 낮추면 줄어들 수 있습니다'
  if (e.kind === 'edge') return `결과: ${e.at}번째 반복에서 경계 ${e.axis} = ${num(e.value, 1)}에 닿${e.stays ? '고, 그 뒤로도 경계에 머뭅니다' : '습니다'}`
  return `결과: ${e.steps}번 반복해도 수렴하지 않습니다`
}
const diverging = computed(() => !going.value && !failed.value && result.value?.end.kind === 'diverging')
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!result.value) return ''
  if (shown.value < steps.value) return going.value ? `실행 중: ${Math.floor(shown.value)}번째 반복` : `멈춤: ${Math.floor(shown.value)}번째 반복`
  return describe(result.value.end)
})
const tone = computed(() => (failed.value ? 'danger' : diverging.value && !slow.value ? 'warn' : ''))

const fixed = (v) => num(v)
const rangeFmt = (v) => `±${v.toFixed(1)}`
const rateFmt = (v) => v.toFixed(3)
const resFmt = (v) => `${v} × ${v}`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" :eq="meta.eq" :domain="domain" hint="끌면 회전하고, 곡면을 누르면 그 자리에서 시작합니다"
        :reads="reads" :status="status" :tone="tone" :label="`${meta.label} 곡면과 경사하강 경로. 방향키로 회전합니다`" />
      <StageBar more-label="경사하강 설정">
        <template #pick><SegControl v-model="fn" :options="FUNCTIONS" label="함수" scroll /></template>
        <template #acts><AppButton @click="run">{{ runLabel }}</AppButton></template>
        <template #fields>
          <RangeField v-model="range" inline :min="2" :max="6" :step="0.2" label="범위" :format="rangeFmt" />
          <RangeField v-model="learningRate" inline :warn="diverging" :min="0.001" :max="0.25" :step="0.001" label="학습률 α" :format="rateFmt" />
        </template>
        <template #toggles>
          <ToggleControl v-model="wireframe" label="격자선" />
          <ToggleControl v-model="axesOn" label="좌표축" />
          <ToggleControl v-model="criticalOn" label="임계점" />
          <ToggleControl v-model="heightColorOn" label="높이별 색" />
        </template>
        <template #more>
          <RangeField v-model="startX" inline :min="-range" :max="range" :step="0.1" label="시작 x₀" :format="fixed" />
          <RangeField v-model="startY" inline :min="-range" :max="range" :step="0.1" label="시작 y₀" :format="fixed" />
          <RangeField v-model="maxIterations" inline :min="10" :max="500" :step="10" label="최대 반복" />
          <RangeField v-model="resolution" inline :min="16" :max="54" :step="2" label="해상도" :format="resFmt" />
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
