<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { TIME } from '../lib/motionTime.js'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { integrate } from '../services/monteCarloApi.js'
import { POINTS } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { num } from '../stage/points.js'
import { REGIONS, monteCarloPoints, monteCarloProgress, monteCarloView } from '../stage/plots/montecarlo.js'
import APP_CARDS from '../content/applications/montecarlo.js'
import { LABS } from '../content/labs.js'

const content = LABS['/monte-carlo']
const FUNCTIONS = Object.entries(REGIONS).map(([value, r]) => ({ value, label: r.label }))
const SECONDS = 2.6 // 표본이 다 찍히는 데 걸리는 시간
const AFTER = 0.5 // 마지막 표본의 빛이 잦아드는 시간

const stageRef = ref(null)
const selectedFunction = ref('square')
const iterations = ref(1000)
const result = shallowRef(null)
const shown = ref(0) // 화면에 보인 표본 수
const going = ref(false)
const slow = ref(false)
const failed = ref(false)

const region = computed(() => REGIONS[selectedFunction.value])
const total = computed(() => result.value?.points.length ?? 0)

/* ---- 그림 ---- */
let time = 0
const plot = useLabStage(stageRef, {
  lab: 'montecarlo',
  mode: MODE.order,
  wide: 0.01, // 크기는 monteCarloView 가 무대에 맞춘다
  view: () => monteCarloView(selectedFunction.value),
  tick(dt, calm) {
    if (going.value) {
      time = calm ? SECONDS + AFTER : time + dt
      // 처음 몇 개는 천천히, 뒤로 갈수록 빠르게 찍는다
      shown.value = Math.min(total.value, Math.ceil(total.value * Math.min(1, time / SECONDS) ** 1.8))
      if (time >= SECONDS + AFTER) going.value = false
    }
    return monteCarloProgress(shown.value, total.value, going.value ? Math.max(0, time - SECONDS) : 9)
  },
  restore: () => draw(false),
})
const draw = (morph) => plot.redraw(monteCarloPoints(POINTS, selectedFunction.value, result.value?.points), morph)

/* ---- 표본 찍기 ---- */
let busy = false, gone = false, turn = 0
async function run() {
  if (busy) return
  if (going.value) { going.value = false; return }
  busy = true
  const mine = ++turn, timer = setTimeout(() => { slow.value = true }, 400)
  try {
    const data = await integrate({ iterations: iterations.value, bounds: { ...region.value.bounds }, functionType: selectedFunction.value }, { quiet: true })
    if (gone || mine !== turn) return
    failed.value = false
    result.value = data
    time = shown.value = 0
    going.value = true
    draw(false)
  } catch (e) {
    if (gone || mine !== turn) return
    console.error('Monte Carlo failed:', e)
    failed.value = true
  } finally {
    clearTimeout(timer)
    if (mine === turn) { busy = false; slow.value = false }
  }
}

/* 표본을 지운다. 기다리던 응답도 버린다 */
function reset(morph = false) {
  clearTimeout(first)
  turn++
  busy = going.value = slow.value = failed.value = false
  result.value = null
  shown.value = 0
  draw(morph)
}
watch(selectedFunction, () => reset(true), { flush: 'sync' })

// 테두리가 자리를 잡은 뒤 처음 값으로 한 번 찍는다
let first = 0
onMounted(() => { draw(true); first = setTimeout(() => { if (!result.value) run() }, plot.calm ? 0 : TIME.morph * 1000) })
onBeforeUnmount(() => { gone = true; clearTimeout(first) })

useLabHotkeys({ onPlayPause: run, onReset: () => reset() })

async function applyPreset(p) {
  selectedFunction.value = p.functionType
  iterations.value = p.iterations
  reset()
  await nextTick()
  run()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const runLabel = computed(() => (failed.value ? '다시 시도' : going.value && shown.value < total.value ? '멈춤' : '표본 찍기'))
const domain = computed(() => {
  const { xMin, xMax, yMin, yMax } = region.value.bounds
  return `x = ${num(xMin, 1)} ~ ${num(xMax, 1)}, y = ${num(yMin, 1)} ~ ${num(yMax, 1)}`
})
// 찍는 동안에는 지금까지 보인 표본만으로 셈한다
const part = computed(() => {
  const r = result.value, n = shown.value
  if (!r || !n) return null
  if (n >= total.value) return { inside: r.insideCount, n: r.totalCount, estimate: Number(r.estimate) }
  const { xMin, xMax, yMin, yMax } = region.value.bounds
  let inside = 0
  for (let i = 0; i < n; i++) if (r.points[i].inside) inside++
  return { inside, n, estimate: inside / n * (xMax - xMin) * (yMax - yMin) }
})
const actual = computed(() => { const a = result.value?.actualValue; return a === null || a === undefined || Number.isNaN(a) ? null : Number(a) })
const reads = computed(() => {
  const p = part.value, a = p ? actual.value : null
  return [
    { k: '추정값', v: p ? p.estimate.toFixed(5) : '-', acc: true },
    { k: '참값', v: a === null ? '-' : a.toFixed(5) },
    { k: '안쪽 / 전체', v: p ? `${p.inside} / ${p.n}` : `- / ${iterations.value}` },
    { k: '오차', v: a === null ? '-' : Math.abs(p.estimate - a).toFixed(5) },
  ]
})
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!result.value) return ''
  if (shown.value < total.value) return going.value ? `실행 중: 표본 ${shown.value}개째` : `멈춤: 표본 ${shown.value}개째`
  return `결과: 표본 ${result.value.totalCount}개 가운데 ${result.value.insideCount}개가 안쪽입니다`
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="still" :eq="region.eq" :domain="domain"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" :label="`${region.label} 영역과 무작위로 찍은 표본`" />
      <StageBar>
        <template #pick><SegControl v-model="selectedFunction" :options="FUNCTIONS" label="영역" scroll /></template>
        <template #acts>
          <AppButton variant="ghost" @click="reset()">처음으로</AppButton>
          <AppButton class="go" @click="run">{{ runLabel }}</AppButton>
        </template>
        <template #fields><RangeField v-model="iterations" inline :min="100" :max="3000" :step="100" label="표본 수" /></template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
/* 글이 "멈춤" 으로 바뀌어도 옆 버튼이 밀리지 않게 한다 */
.go{min-width:108px;}
.still :deep(.surface){cursor:default;}
</style>
