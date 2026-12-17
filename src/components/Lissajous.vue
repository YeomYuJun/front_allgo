<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import { simulate } from '../services/lissajousApi.js'
import { reduceRatio } from '../lib/lissajous.js'
import { POINTS, stage } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { clamp } from '../stage/points.js'
import { createLissajousPlot } from '../stage/plots/lissajous.js'
import APP_CARDS from '../content/applications/lissajous.js'
import { LABS } from '../content/labs.js'

const content = LABS['/lissajous']
const BATCH = 150
const TRAIL_MAX = 300 // 곡선을 한 바퀴 도는 걸음 수
const PHASE_MS = 250 // 위상을 움직이는 간격
const BASE_HZ = 130.81 // C3

const stageRef = ref(null)
const a = ref(3)
const b = ref(2)
const delta = ref(Math.PI / 2)
const tracerOn = ref(true)
const projectionsOn = ref(true)
const phaseAnim = ref(false)
const soundOn = ref(false)
const slow = ref(false)
const failed = ref(false)

/* ---- 계산 ---- */
let trail = [], before = [], mixAt = 0, stepAt = 0, gone = false // before 는 값을 바꾸기 전의 곡선
const same = (p) => p.a === a.value && p.b === b.value && p.delta === delta.value

// 기다리는 동안 값이 바뀌었으면 새 값으로 다시 받는다
async function fetchSteps(state, n) {
  const timer = setTimeout(() => { slow.value = true }, 400)
  try {
    for (;;) {
      const p = { a: a.value, b: b.value, delta: delta.value }
      const r = await simulate({ ...p, phase: state.u, steps: n }, { quiet: true })
      if (!gone && !same(p)) continue
      failed.value = false
      return r.steps.map((q, i) => ({ x: q.x, y: q.y, u: r.series[i] }))
    }
  } catch (e) {
    failed.value = true
    throw e
  } finally {
    clearTimeout(timer)
    slow.value = false
  }
}

const sim = useSimulation({ fetchBatch: fetchSteps, onStep: push, batch: BATCH, initialSpeed: 60 })
const { speed, playing } = sim

function push(p) {
  if (p?.x == null) return
  // 옮겨 가는 중이면 앞 곡선에도 지금 벌어진 만큼 떨어진 자리를 더해 선이 꺾이지 않게 한다
  const q = trail.at(-1), o = before.at(-1)
  if (q && o) before.push([p.x + o[0] - q[0], p.y + o[1] - q[1]])
  trail.push([p.x, p.y])
  for (const list of [trail, before]) if (list.length > TRAIL_MAX) list.shift()
  stepAt = performance.now()
  dirty = true
}

// 한 바퀴를 한 번에 받아 완성된 곡선을 그린다. then 이 true 면 이어서 움직인다
let filling = false, refill = false, morphNext = true
async function fillTrail(then) {
  if (filling) { refill = true; return }
  filling = true
  sim.pause()
  try {
    const list = await fetchSteps({ u: 0 }, TRAIL_MAX)
    if (gone) return
    trail = list.slice(0, -1).map((p) => [p.x, p.y])
    before = []
    sim.reset(list.at(-1))
    draw(morphNext)
    morphNext = false
    if (then) sim.play()
  } catch (e) {
    console.error('Lissajous request failed:', e)
  } finally {
    filling = false
    if (refill && !gone) { refill = false; fillTrail(then) }
  }
}
const start = () => fillTrail(!plot.calm)

// 움직이는 동안 값이 바뀌면 지금 자리에서 끝나는 한 바퀴를 새 값으로 받아 앞 곡선에서 옮겨 간다
let shaping = false, reshape = false
async function shapeTrail() {
  if (shaping) { reshape = true; return }
  shaping = true
  try {
    const list = await fetchSteps({ u: (sim.current?.u || 0) - 2 * Math.PI }, TRAIL_MAX)
    if (gone || filling) return
    before = blend()
    trail = list.map((p) => [p.x, p.y])
    mixAt = performance.now()
    dirty = true
  } catch (e) {
    console.error('Lissajous request failed:', e)
    sim.pause()
  } finally {
    shaping = false
    if (reshape && !gone) { reshape = false; shapeTrail() }
  }
}

/* ---- 그림 ---- */
const picture = createLissajousPlot(POINTS)
let dirty = false, head = [0, 0], shown = []

// 앞 곡선에서 새 곡선으로 옮겨 가는 중의 모습
function blend() {
  const k = clamp((performance.now() - mixAt) / PHASE_MS)
  if (k >= 1 || before.length !== trail.length) return trail
  return trail.map((q, i) => [before[i][0] + (q[0] - before[i][0]) * k, before[i][1] + (q[1] - before[i][1]) * k])
}
// 걸음과 걸음 사이에도 점이 끊기지 않게, 마지막 걸음을 지난 시간만큼만 보인다
function advance() {
  const n = trail.length, f = playing.value ? clamp((performance.now() - stepAt) * speed.value / 1000) : 1
  if (!n) { head = null; shown = []; return true }
  const list = blend(), p = list[Math.max(0, n - 2)], q = list[n - 1]
  head = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]
  shown = [...list.slice(0, -1), head]
  return f >= 1 && list === trail
}
const plot = useLabStage(stageRef, {
  lab: 'lissajous',
  mode: MODE.order,
  get wide() { return picture.wide },
  view: () => [0, 0.02, 1, 0, 0, 1],
  tick() {
    if (stage.state.docked && picture.fit(...stage.size(), window.devicePixelRatio)) draw(false)
    if (dirty) { dirty = !advance(); plot.patch(picture.live(shown)) }
    return 1.7
  },
  inkKey: () => [head, tracerOn.value, projectionsOn.value],
  ink: (c, pr) => { if (head && trail.length) picture.ink(c, pr, head, { tracer: tracerOn.value, projections: projectionsOn.value }) },
  restore: () => draw(false),
})
function draw(morph) { advance(); plot.redraw(picture.build(shown), morph) }

watch([a, b, delta], () => { sim.invalidate(); if (playing.value) shapeTrail(); else fillTrail(filling && !plot.calm) })

onMounted(start)

// 250ms 마다 위상차를 조금씩 돌린다
let phaseTimer = null
watch(phaseAnim, (on) => {
  clearInterval(phaseTimer)
  if (on) phaseTimer = setInterval(() => { delta.value = (delta.value + 0.0625) % Math.PI }, PHASE_MS)
})

/* ---- 소리: 사인 오실레이터 두 개(C3 의 a 배와 b 배) ---- */
let audio = null
function ensureAudio() {
  if (audio) return
  const Ctx = window.AudioContext || window.webkitAudioContext
  const ctx = new Ctx()
  const gain = ctx.createGain()
  gain.gain.value = 0
  gain.connect(ctx.destination)
  const oa = ctx.createOscillator(), ob = ctx.createOscillator()
  oa.connect(gain); ob.connect(gain)
  oa.start(); ob.start()
  audio = { ctx, oa, ob, gain }
}
function updateAudio() {
  if (!audio) return
  audio.oa.frequency.setTargetAtTime(BASE_HZ * a.value, audio.ctx.currentTime, 0.05)
  audio.ob.frequency.setTargetAtTime(BASE_HZ * b.value, audio.ctx.currentTime, 0.05)
}
watch(soundOn, (on) => {
  if (on) {
    ensureAudio()
    audio.ctx.resume()
    updateAudio()
    audio.gain.gain.setTargetAtTime(0.06, audio.ctx.currentTime, 0.05)
  } else if (audio) {
    audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.05)
  }
})
watch([a, b], updateAudio)

onBeforeUnmount(() => {
  gone = true
  clearInterval(phaseTimer)
  if (audio) { audio.oa.stop(); audio.ob.stop(); audio.ctx.close() }
})

/* ---- 조작 ---- */
function reset() {
  if (plot.calm) { start(); return }
  trail = []
  before = []
  dirty = true
  sim.reset({ u: 0 })
  sim.play()
}
function retry() { if (trail.length) sim.play(); else start() }
useLabHotkeys({ onPlayPause: () => (playing.value ? sim.pause() : sim.play()), onReset: reset })

function applyPreset(p) {
  morphNext = true
  a.value = p.a
  b.value = p.b
  delta.value = (p.deltaDeg * Math.PI) / 180
  speed.value = p.speed
  tracerOn.value = p.tracerOn
  projectionsOn.value = p.projectionsOn
  soundOn.value = p.sound
  phaseAnim.value = p.phaseAnim && !plot.calm
  start()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const degFmt = (v) => `${Math.round((v * 180) / Math.PI)}°`
const reads = computed(() => [
  { k: '주파수비', v: reduceRatio(a.value, b.value).join(':'), acc: true },
  { k: '위상', v: degFmt(delta.value) },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (soundOn.value) return `${Math.round(BASE_HZ * a.value)} Hz와 ${Math.round(BASE_HZ * b.value)} Hz 소리가 함께 납니다`
  return '소리를 켜면 주파수비가 음정으로 들립니다. 3:2는 완전5도입니다'
})
const tone = computed(() => (failed.value ? 'danger' : ''))
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="still" eq="x = sin(at + δ), y = sin(bt)" domain="x, y = −1 ~ 1" :reads="reads" :status="status" :tone="tone"
        :label="`가로 ${a}, 세로 ${b} 의 주파수로 움직이는 점이 그린 리사주 곡선`" />
      <StageBar>
        <template #pick>
          <div class="main">
            <RangeField v-model="a" inline class="short" :min="1" :max="9" :step="1" label="가로 a" />
            <RangeField v-model="b" inline class="short" :min="1" :max="9" :step="1" label="세로 b" />
            <RangeField v-model="delta" inline class="short" :min="0" :max="3.14159" :step="0.0175" label="위상 δ" :format="degFmt" />
            <ToggleControl v-model="phaseAnim" label="위상 움직이기" />
            <ToggleControl v-model="soundOn" label="소리" />
          </div>
        </template>
        <template #acts><AppButton v-if="failed" @click="retry">다시 시도</AppButton></template>
        <template #more>
          <RangeField v-model="speed" inline :min="1" :max="120" :step="1" label="속도" />
          <ToggleControl v-model="tracerOn" label="움직이는 점" />
          <ToggleControl v-model="projectionsOn" label="투영선" />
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
.main{display:flex;align-items:center;flex-wrap:wrap;gap:4px 24px;}
@media (min-width:861px){ .short{grid-template-columns:auto 120px 32px;} }
@media (max-width:860px){ .main{order:1;width:100%;} }
</style>
