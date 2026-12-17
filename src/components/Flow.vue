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
import { simulate } from '../services/flowApi.js'
import { spawn, outOfBounds } from '../lib/flowField.js'
import { POINTS } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { createFlowPlot, flowAt, flowField, flowView } from '../stage/plots/flow.js'
import { planeFromScreen } from '../stage/plots/plane.js'
import APP_CARDS from '../content/applications/flow.js'
import { LABS } from '../content/labs.js'

const content = LABS['/flow']

const BATCH = 30
const WIND_R = 14 // 바람이 닿는 거리
const CALM_STEPS = 60 // 움직임 줄이기에서 미리 흘려 두는 걸음 수

const stageRef = ref(null)
const scale = ref(1.4)
const count = ref(500)
const trailsOn = ref(true)
const slow = ref(false)
const failed = ref(false)

/* ---- 그림 ---- */
const flow = createFlowPlot(POINTS)
let dirty = false
const plot = useLabStage(stageRef, {
  lab: 'flowfield',
  mode: MODE.order,
  wide: 0.01, // 들판이 무대를 가득 채운다
  view: flowView,
  tick(dt, calm) {
    if (calm) flow.finish()
    if ((!calm && flow.advance(dt, speed.value)) || dirty) { dirty = false; plot.patch(flow.paint(trailsOn.value)) }
    return 9
  },
  down(x, y, pr) { from = fieldAt(x, y, pr) },
  drag(x, y, pr) {
    const to = fieldAt(x, y, pr)
    if (from) blow(to, to[0] - from[0], to[1] - from[1], WIND_R)
    from = to
  },
  key: onStageKey,
  restore: () => plot.redraw(flow.paint(trailsOn.value), false),
})

/* ---- 흐름 ---- */
const sim = useSimulation({
  async fetchBatch(state, n) {
    const [w, h] = flowField()
    // 들판을 벗어난 입자는 다른 자리에서 새로 시작한다
    const particles = state.particles.map((p) => (outOfBounds(p[0], p[1], w, h) ? spawn(w, h) : p))
    const timer = setTimeout(() => { slow.value = true }, 400)
    try {
      const r = await simulate({ particles, scale: scale.value, time: state.time, steps: n }, { quiet: true })
      failed.value = false
      return r.steps.map((f, i) => ({ particles: f, time: r.series[i] }))
    } catch (e) {
      failed.value = true
      throw e
    } finally {
      clearTimeout(timer)
      slow.value = false
    }
  },
  onStep(step) {
    if (sim.count.value) flow.push(step.particles); else flow.reset(step.particles)
    dirty = true
  },
  batch: BATCH,
  initialSpeed: 60,
})
const playing = sim.playing
const speed = sim.speed

// 움직임 줄이기에서는 흘러간 자취가 남은 한 장면에서 멈춘다
let turn = 0
async function play() {
  if (!plot.calm) { sim.play(); return }
  const mine = ++turn
  for (let i = 0; i < CALM_STEPS && mine === turn && !failed.value; i++) await sim.step()
}
function resetField() {
  const [w, h] = flowField()
  turn++
  failed.value = false
  sim.reset({ particles: Array.from({ length: count.value }, () => spawn(w, h)), time: 0 })
  play()
}
function togglePlay() { if (playing.value) sim.pause(); else retry() }
function retry() { failed.value = false; play() }

/* ---- 바람: 끈 방향으로 가까운 입자를 민다 ---- */
let from = null, dropped = 0
const fieldAt = (x, y, pr) => { const [u, v] = planeFromScreen(pr, flowAt)(x, y), [w, h] = flowField(); return [u * w, v * h] }
function blow([x, y], dx, dy, reach) {
  const now = sim.current
  if ((!dx && !dy) || !now?.particles) return
  const [w, h] = flowField()
  for (const p of now.particles) {
    const d = Math.hypot(p[0] - x, p[1] - y)
    if (d > reach) continue
    const g = (1 - d / reach) ** 2 * 1.6
    p[0] = Math.min(w, Math.max(0, p[0] + dx * g))
    p[1] = Math.min(h, Math.max(0, p[1] + dy * g))
  }
  flow.push(now.particles)
  dirty = true
  // 밀린 자리에서 이어지도록 받아 둔 걸음을 버린다
  if (performance.now() - dropped > 90) { dropped = performance.now(); sim.invalidate() }
}
const release = () => { if (from) { from = null; sim.invalidate() } }

// 방향키를 누르면 들판 가운데에서 그쪽으로 바람이 분다
const WIND = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }
function onStageKey(e) {
  const d = WIND[e.key], [w, h] = flowField()
  if (!d) return false
  blow([w / 2, h / 2], ...d, h * 0.6)
  return true
}

onMounted(() => { resetField(); plot.redraw(flow.paint(trailsOn.value), true); window.addEventListener('pointerup', release) })
onBeforeUnmount(() => { turn++; window.removeEventListener('pointerup', release) })

watch(count, resetField)
watch(scale, () => { if (plot.calm) resetField(); else sim.invalidate() })
watch(trailsOn, () => { dirty = true })

useLabHotkeys({ onPlayPause: togglePlay, onReset: resetField })

function applyPreset(p) {
  scale.value = p.scale
  speed.value = p.speed
  trailsOn.value = p.trailsOn
  if (count.value === p.count) resetField(); else count.value = p.count
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const reads = computed(() => [{ k: '입자 수', v: count.value, acc: true }])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  return playing.value || plot.calm ? '' : '멈춤: Space 를 누르면 다시 흐릅니다'
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="wind" eq="θ = 2π · noise(x, y)" hint="그림을 끌면 그 방향으로 입자가 밀립니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" label="노이즈가 정한 방향으로 흐르는 입자. 방향키를 누르면 그쪽으로 바람이 붑니다" />
      <StageBar>
        <template #pick>
          <div class="main">
            <RangeField v-model="scale" inline :min="0.4" :max="4" :step="0.1" label="노이즈 크기" :format="(v) => v.toFixed(1)" />
            <RangeField v-model="count" inline :min="100" :max="1200" :step="50" label="입자" />
            <ToggleControl v-model="trailsOn" label="자취" />
          </div>
        </template>
        <template v-if="failed" #acts><AppButton variant="ghost" @click="retry">다시 시도</AppButton></template>
        <template #more><RangeField v-model="speed" inline :min="1" :max="120" label="속도" /></template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
.main{display:flex;align-items:center;flex-wrap:wrap;gap:8px 32px;}
@media (max-width:860px){ .main{width:100%;} }
</style>
