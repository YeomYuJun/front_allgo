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
import { series } from '../services/fourierApi.js'
import { POINTS, stage } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { TAU, num } from '../stage/points.js'
import { FOURIER_VIEW, FOURIER_WIDE, createFourierPlot } from '../stage/plots/fourier.js'
import APP_CARDS from '../content/applications/fourier.js'
import { LABS } from '../content/labs.js'

const content = LABS['/fourier']
const WAVES = [
  { value: 'square', label: '사각파' },
  { value: 'saw', label: '톱니파' },
  { value: 'triangle', label: '삼각파' },
]
// 회전 원이 무대의 왼쪽 끝을 넘지 않게 오른쪽으로 옮긴다. 좁은 무대에서는 점이 겹치는 만큼 어둡게 한다
const VIEW = [...FOURIER_VIEW.slice(0, 3), 0.08, ...FOURIER_VIEW.slice(4)]
const DIM = [...VIEW.slice(0, 5), 0.42]
const RATE = 0.9 // 속도 1 에서 1초 동안 파형의 시각이 가는 만큼

const stageRef = ref(null)
const wave = ref('square')
const N = ref(8)
const speed = ref(1)
const epicyclesOn = ref(true)
const targetOn = ref(true)
const playing = ref(!stage.calm)
const harmonics = shallowRef([])
const top = ref(0) // 더한 파형의 최댓값
const now = ref(0) // 지금 시각의 함숫값
const slow = ref(false)
const failed = ref(false)

/* ---- 그림 ---- */
const picture = createFourierPlot(POINTS)
let t = 2, touched = false
const draw = (morph) => { if (harmonics.value.length) plot.redraw(picture.build({ target: targetOn.value, circles: epicyclesOn.value, t, even: true }), morph) }
const plot = useLabStage(stageRef, {
  lab: 'fourier',
  mode: MODE.flow,
  wide: FOURIER_WIDE + 0.2,
  orbit: true,
  view: () => { const [w, h] = stage.size(); return w / h < 1.3 ? DIM : VIEW },
  tick(dt, calm, clock) {
    if (!harmonics.value.length) return null
    if (playing.value) t = (t + dt * speed.value * RATE) % (2 * TAU)
    if (playing.value || touched || !calm) { touched = false; plot.patch(picture.live(t, clock, epicyclesOn.value)) }
    now.value = picture.sum(t)
    return null
  },
  inkKey: () => [t, harmonics.value.length],
  ink: (c, pr) => picture.ink(c, pr, t),
  restore: () => draw(false),
})

/* ---- 응답 ---- */
let busy = false, again = false, morphNext = true, slowTimer = null, gone = false

// 한 번에 하나만 요청하고, 기다리는 동안 값이 또 바뀌면 끝난 뒤 마지막 값으로 한 번 더 요청한다
async function load() {
  if (busy) { again = true; return }
  busy = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  const type = wave.value, morph = morphNext
  morphNext = false
  try {
    const r = await series({ wave: type, N: N.value }, { quiet: true })
    if (gone) return
    picture.set(r.harmonics, type)
    harmonics.value = r.harmonics
    top.value = picture.peak()
    failed.value = false
    draw(morph)
  } catch (e) {
    console.error('Fourier series failed:', e)
    failed.value = true
    morphNext = morphNext || morph
  } finally {
    busy = false
    if (again && !gone) { again = false; load() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}
// 같은 순간에 바뀐 값들은 요청 하나로 묶인다
watch([wave, N], ([w], [old]) => { if (w !== old) morphNext = true; load() })
watch(targetOn, () => draw(false))
watch(epicyclesOn, () => { touched = true })

onMounted(load)
onBeforeUnmount(() => { gone = true; clearTimeout(slowTimer) })

/* ---- 조작 ---- */
const runLabel = computed(() => (failed.value ? '다시 시도' : playing.value ? '멈춤' : '재생'))
function run() { if (failed.value) load(); else playing.value = !playing.value }
// R: 파형의 시각을 처음으로 되돌린다
useLabHotkeys({ onPlayPause: run, onReset: () => { t = 0; touched = true } })

function applyPreset(p) {
  morphNext = true
  wave.value = p.wave
  N.value = p.N
  speed.value = p.speed
  epicyclesOn.value = p.epicyclesOn
  targetOn.value = p.targetOn
  playing.value = !plot.calm
  plot.resetOrbit()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const last = computed(() => harmonics.value.at(-1)?.n)
const domain = computed(() => (last.value ? `n = 1 ~ ${last.value}${wave.value === 'saw' ? '' : ' 홀수'}` : ''))
const reads = computed(() => [
  { k: '항 수', v: last.value ? String(harmonics.value.length) : '-', acc: true },
  { k: '가장 높은 항', v: last.value ? `n = ${last.value}` : '-' },
  { k: 'f(t)', v: last.value ? num(now.value, 3) : '-' },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!last.value) return ''
  const d = top.value - 1
  return `더한 파형의 최댓값은 ${top.value.toFixed(3)}입니다. 목표인 1보다 ${Math.abs(d).toFixed(3)} ${d >= 0 ? '큽니다' : '작습니다'}`
})
const tone = computed(() => (failed.value ? 'danger' : ''))
const speedFmt = (v) => `${v.toFixed(1)}×`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" eq="f(t) = Σ a<sub>n</sub> sin(nt)" :domain="domain" hint="끌면 회전합니다. 뒤로 갈수록 항이 적은 근사입니다"
        :reads="reads" :status="status" :tone="tone" label="회전하는 원과 항을 하나씩 더한 파형. 방향키로 회전합니다" />
      <StageBar>
        <template #pick><SegControl v-model="wave" :options="WAVES" label="파형" /></template>
        <template #acts><AppButton class="run" @click="run">{{ runLabel }}</AppButton></template>
        <template #fields>
          <RangeField v-model="N" inline :min="1" :max="40" :step="1" label="항의 수 N" />
          <RangeField v-model="speed" inline :min="0" :max="3" :step="0.1" label="속도" :format="speedFmt" />
        </template>
        <template #toggles>
          <ToggleControl v-model="epicyclesOn" label="회전 원" />
          <ToggleControl v-model="targetOn" label="목표 파형" />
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
/* 글이 바뀌어도 버튼의 폭이 같게 한다 */
.run{min-width:96px;}
</style>
