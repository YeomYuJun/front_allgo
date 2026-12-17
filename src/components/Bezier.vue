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
import { compute } from '../services/bezierApi.js'
import { PRESETS, curveLength } from '../lib/bezier.js'
import { POINTS, stage } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { clamp } from '../stage/points.js'
import { createBezierPlot } from '../stage/plots/bezier.js'
import APP_CARDS from '../content/applications/bezier.js'
import { LABS } from '../content/labs.js'

const content = LABS['/bezier']
const SAMPLES = 80
const DEGREES = [
  { value: 2, label: '2차 곡선' },
  { value: 3, label: '3차 곡선' },
  { value: 4, label: '4차 곡선' },
]

const stageRef = ref(null)
const degree = ref(3)
const t = ref(0.5)
const animate = ref(!stage.calm)
const showPoly = ref(true)
const showCast = ref(true)
const points = ref(PRESETS[3])
const picked = ref(-1) // 마지막으로 잡은 제어점
const result = shallowRef(null) // { curve, degree, points }. points 는 요청할 때의 제어점
const slow = ref(false)
const failed = ref(false)

/* ---- 그림 ---- */
const picture = createBezierPlot(POINTS)
let fontOn = false, time = 0, dirty = false, held = -1
const shows = () => ({ poly: showPoly.value, cast: showCast.value })

const plot = useLabStage(stageRef, {
  lab: 'bezier',
  mode: MODE.order,
  get wide() { return picture.wide },
  view: () => [0, 0.02, 1, 0, 0, 1],
  tick(dt) {
    if (stage.state.docked && picture.fit(...stage.size(), window.devicePixelRatio)) draw(false)
    if (animate.value) { time += dt * 1.2; t.value = (Math.sin(time * 0.6) + 1) / 2 }
    if (dirty) { dirty = false; plot.patch(picture.live(points.value, t.value, shows())) }
    return t.value
  },
  inkKey: () => [fontOn, t.value, points.value, showCast.value, picked.value],
  ink: (c, pr) => picture.ink(c, pr, points.value, t.value, { cast: showCast.value, picked: picked.value }),
  down(x, y, pr) {
    held = picture.pick(points.value, x, y, pr)
    if (held >= 0) picked.value = held
  },
  drag(x, y, pr) { if (held >= 0) move(held, picture.toPoint(x, y, pr)) },
  hover(x, y, pr) {
    const on = x !== null && picture.pick(points.value, x, y, pr) >= 0
    stageRef.value.surface.style.cursor = on ? '' : 'default'
  },
  // 숫자로 제어점을 고르고 방향키로 옮긴다. Shift 를 함께 누르면 다섯 배로 움직인다
  key(e) {
    const n = Number(e.key) - 1
    if (n >= 0 && n < points.value.length) { picked.value = n; return true }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!d) return false
    const i = Math.max(0, picked.value), k = e.shiftKey ? 0.05 : 0.01, p = points.value[i]
    picked.value = i
    move(i, [clamp(p[0] + d[0] * k), clamp(p[1] + d[1] * k)])
    return true
  },
  restore: () => draw(false),
})
function move(i, p) { points.value = points.value.map((q, k) => (k === i ? p : q)) }
function draw(morph) {
  const r = result.value
  if (!r) return
  dirty = false
  plot.redraw(picture.build(r.curve, r.points, points.value, t.value, shows()), morph)
}

/* ---- 응답 ---- */
let busy = false, again = false, morphNext = true, slowTimer = null, gone = false

// 한 번에 하나만 요청하고, 기다리는 동안 값이 또 바뀌면 끝난 뒤 마지막 값으로 한 번 더 요청한다
async function load() {
  if (busy) { again = true; return }
  busy = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  const sent = points.value, morph = morphNext
  morphNext = false
  try {
    const r = await compute({ controlPoints: sent, samples: SAMPLES }, { quiet: true })
    if (gone) return
    result.value = { curve: r.curve, degree: r.degree, points: sent }
    failed.value = false
    draw(morph)
  } catch (e) {
    console.error('Bezier compute failed:', e)
    failed.value = true
    morphNext = morphNext || morph
  } finally {
    busy = false
    if (again && !gone) { again = false; load() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}
watch(points, () => { dirty = true; load() })
watch(t, () => { dirty = true })
watch(showPoly, () => { dirty = true })
watch(showCast, () => draw(false))

onMounted(() => {
  load()
  // 겹친 글자의 글꼴이 늦게 오면 다시 그린다
  document.fonts?.load('500 14px Pretendard', 'P₀₁₂₃₄').then(() => { fontOn = true })
  // 제어점 위에서 시작한 손가락만 페이지를 스크롤하지 않는다. down 이 touchstart 보다 먼저 불린다
  stageRef.value.surface.addEventListener('touchstart', (e) => { if (held >= 0) e.preventDefault() }, { passive: false })
})
onBeforeUnmount(() => { gone = true; clearTimeout(slowTimer) })

/* ---- 조작 ---- */
function place(d) { morphNext = true; picked.value = held = -1; points.value = PRESETS[d].map((p) => [...p]) }
function setDegree(d) { degree.value = d; place(d) }
function setT(v) { t.value = v; animate.value = false }
function play(on) {
  // 지금 t 에서 이어서 움직인다
  if (on) time = Math.asin(clamp(t.value) * 2 - 1) / 0.6
  animate.value = on
}
const runLabel = computed(() => (failed.value ? '다시 시도' : animate.value ? '멈춤' : 't 움직이기'))
function run() { if (failed.value) load(); else play(!animate.value) }
useLabHotkeys({ onPlayPause: run })

function applyPreset(p) {
  setDegree(p.degree)
  showPoly.value = p.showPoly
  showCast.value = p.showCast
  t.value = plot.calm && p.animate ? 0.5 : p.t
  play(p.animate && !plot.calm)
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const reads = computed(() => [
  { k: 't', v: t.value.toFixed(2), acc: true },
  { k: '차수', v: result.value ? String(result.value.degree) : '-' },
  { k: '길이', v: result.value ? curveLength(result.value.curve).toFixed(2) : '-' },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  const p = points.value[picked.value]
  return p ? `제어점 P${'₀₁₂₃₄'[picked.value]}: (${p[0].toFixed(2)}, ${(1 - p[1]).toFixed(2)})` : ''
})
const tone = computed(() => (failed.value ? 'danger' : ''))
const tFmt = (v) => v.toFixed(2)
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" eq="B(t) = Σ b<sub>i,n</sub>(t) P<sub>i</sub>" domain="t = 0 ~ 1" hint="제어점을 끌면 곡선이 바뀝니다" :reads="reads" :status="status" :tone="tone"
        :label="`제어점 ${points.length}개로 만든 베지어 곡선. 숫자 1~${points.length} 로 제어점을 고르고 방향키로 옮깁니다`" />
      <StageBar>
        <template #pick><SegControl :model-value="degree" :options="DEGREES" label="차수" @update:model-value="setDegree" /></template>
        <template #acts><AppButton class="run" @click="run">{{ runLabel }}</AppButton></template>
        <template #fields><RangeField :model-value="t" inline :min="0" :max="1" :step="0.01" label="매개변수 t" :format="tFmt" @update:model-value="setT" /></template>
        <template #toggles>
          <ToggleControl v-model="showPoly" label="제어 다각형" />
          <ToggleControl v-model="showCast" label="작도선" />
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
.run{min-width:112px;}
</style>
