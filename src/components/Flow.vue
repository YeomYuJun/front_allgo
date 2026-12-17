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
import { refill, spawn } from '../lib/flowField.js'
import { createFlow } from '../stage/flat/flow.js'
import APP_CARDS from '../content/applications/flow.js'
import { LABS } from '../content/labs.js'

const content = LABS['/flow']

const BATCH = 30
const WIND_R = 16 // 바람이 닿는 거리
const EASE = 0.16 // 바람에 밀린 거리를 한 걸음에 나눠 옮기는 비율
const WARM = 40 // 다시 뿌린 뒤 보이기 전에 미리 흘려 두는 걸음 수
const SHARE = 0.12 // 한 묶음마다 빈 자리로 옮기는 입자의 비율

const stageRef = ref(null)
const scale = ref(1.4)
const count = ref(500)
const trailsOn = ref(true)
const slow = ref(false)
const failed = ref(false)

/* ---- 그림 ---- */
const flow = createFlow()
let warming = true, entered = false, drawn = null, wind = null
const plot = useLabStage(stageRef, {
  lab: 'flowfield',
  // 다시 뿌려 미리 흘리는 동안에는 앞 그림을 그대로 둔다
  inkKey: () => (warming ? drawn : (drawn = [flow.version, trailsOn.value, wind])),
  paint: (c, w, h) => flow.paint(c, w, h, { trails: trailsOn.value, wind }),
  tick(dt, calm) {
    if (warming || calm) return null
    flow.advance(dt, speed.value)
    if (wind) {
      const keep = Math.exp(-dt * 6)
      wind = { ...wind, dx: wind.dx * keep, dy: wind.dy * keep, left: wind.left - dt }
      if (!from && wind.left <= 0) wind = null
    }
    return null
  },
  down(x, y) { from = fieldAt(x, y) },
  drag(x, y) {
    const to = fieldAt(x, y)
    if (from) blow(to, to[0] - from[0], to[1] - from[1], WIND_R)
    from = to
  },
  key: onStageKey,
})

/* ---- 흐름 ---- */
const sim = useSimulation({
  async fetchBatch(state, n) {
    // 들판을 벗어난 입자와 몰린 입자는 빈 자리에서 새로 시작한다. 묶음을 일찍 버렸으면 흐른 만큼만 옮긴다
    const { particles, fresh } = refill(settle(state.particles), ...field(), SHARE * Math.min(1, (sim.count.value - filled) / BATCH))
    for (const i of fresh) delete want[i]
    filled = sim.count.value
    const mine = sown, timer = setTimeout(() => { slow.value = true }, 400)
    try {
      const r = await simulate({ particles, scale: scale.value, time: state.time, steps: n }, { quiet: true })
      // 기다리는 동안 다시 뿌렸으면 입자가 달라 쓸 수 없다
      if (mine !== sown) return []
      failed.value = false
      return r.steps.map((f, i) => ({ particles: f, time: r.series[i], fresh: i ? null : fresh }))
    } catch (e) {
      failed.value = true
      throw e
    } finally {
      clearTimeout(timer)
      slow.value = false
    }
  },
  onStep(step) {
    if (!sim.count.value) { push = []; want = []; flow.reset(step.particles); return }
    ease(EASE)
    flow.push(moved(step.particles), step.fresh)
  },
  batch: BATCH,
  initialSpeed: 60,
})
const playing = sim.playing
const speed = sim.speed

let turn = 0, filled = 0, sown = 0
/* 자취가 다 자랄 만큼 걸음을 미리 받아 한 번에 보인다. 그 사이에 다시 뿌렸으면 false */
async function warm() {
  const mine = ++turn, goal = sim.count.value + WARM
  while (mine === turn && !failed.value && sim.count.value < goal) {
    const was = sim.count.value
    await sim.step()
    // 앞의 요청이 아직 끝나지 않았으면 조금 기다렸다가 다시 묻는다
    if (sim.count.value === was) await new Promise((ok) => setTimeout(ok, 16))
  }
  if (mine !== turn) return false
  flow.finish()
  warming = false
  if (!entered) { entered = true; plot.enter() }
  return true
}
async function resetField() {
  const [w, h] = field()
  warming = true
  failed.value = false
  filled = 0
  sown++
  sim.reset({ particles: Array.from({ length: count.value }, () => spawn(w, h)), time: 0 })
  if (await warm() && !failed.value && !plot.calm) sim.play()
}
// 움직임 줄이기에서는 흘러간 자취가 남은 다음 장면에서 멈춘다
function play() { failed.value = false; if (plot.calm) warm(); else sim.play() }
function togglePlay() { if (playing.value) sim.pause(); else play() }

/* ---- 바람: 끈 방향으로 가까운 입자를 민다 ---- */
let from = null, dropped = 0
let push = [] // 받아 둔 걸음에 더할 입자마다의 이동 [x, y]. 다음 묶음을 요청할 때 자리에 합친다
let want = [] // push 가 갈 값. 한 걸음에 EASE 만큼씩 다가가 선이 꺾이지 않는다
function ease(k) { want.forEach((to, i) => { const [a, b] = push[i] || [0, 0]; push[i] = [a + (to[0] - a) * k, b + (to[1] - b) * k] }) }
/* 지금까지 옮긴 만큼을 자리에 합치고 남은 거리만 want 에 둔다 */
function settle(particles) {
  const now = moved(particles), left = []
  want.forEach((to, i) => { const p = push[i] || [0, 0], rest = [to[0] - p[0], to[1] - p[1]]; if (Math.hypot(...rest) > 0.05) left[i] = rest })
  want = left
  push = []
  return now
}
function moved(particles) {
  if (!push.length) return particles
  const [w, h] = field()
  return particles.map((p, i) => (push[i] ? [Math.min(w, Math.max(0, p[0] + push[i][0])), Math.min(h, Math.max(0, p[1] + push[i][1]))] : p))
}
/* 세로를 100 으로 본 들판의 크기. 무대를 가득 채운다 */
function field() { const { clientWidth, clientHeight } = stageRef.value.ink; return [100 * clientWidth / clientHeight, 100] }
const fieldAt = (x, y) => { const k = 100 / stageRef.value.ink.clientHeight; return [x * k, y * k] }
function blow([x, y], dx, dy, reach) {
  const now = sim.current
  if ((!dx && !dy) || !now?.particles) return
  moved(now.particles).forEach((p, i) => {
    const d = Math.hypot(p[0] - x, p[1] - y)
    if (d > reach) return
    const g = (1 - d / reach) ** 2 * 1.6, [a, b] = want[i] || push[i] || [0, 0]
    want[i] = [a + dx * g, b + dy * g]
    flow.hit(i, Math.hypot(dx, dy) * g / 2)
  })
  // 흐르는 동안에는 다음 걸음부터 나눠서 나타난다
  if (!playing.value) { ease(1); flow.push(moved(now.particles)) }
  if (plot.calm) flow.finish()
  wind = { x, y, reach, dx: (wind?.dx || 0) * 0.6 + dx, dy: (wind?.dy || 0) * 0.6 + dy, left: 0.5 }
  // 밀린 자리에서 이어지도록 받아 둔 걸음을 버린다
  if (performance.now() - dropped > 90) { dropped = performance.now(); sim.invalidate() }
}
const release = () => { if (from) { from = null; if (plot.calm) wind = null; sim.invalidate() } }

// 방향키를 누르면 들판 가운데에서 그쪽으로 바람이 분다
const WIND = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }
function onStageKey(e) {
  const d = WIND[e.key], [w, h] = field()
  if (!d) return false
  blow([w / 2, h / 2], ...d, h * 0.6)
  return true
}

onMounted(() => { resetField(); window.addEventListener('pointerup', release) })
onBeforeUnmount(() => { turn++; flow.dispose(); window.removeEventListener('pointerup', release) })

watch(count, resetField)
watch(scale, () => { if (plot.calm) resetField(); else sim.invalidate() })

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
      <StageSlot ref="stageRef" class="wind" flat eq="θ = 2π · noise(x, y)" hint="그림을 끌면 그 방향으로 입자가 밀립니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" label="노이즈가 정한 방향으로 흐르는 입자. 방향키를 누르면 그쪽으로 바람이 붑니다" />
      <StageBar>
        <template #pick>
          <div class="main">
            <RangeField v-model="scale" inline :min="0.4" :max="4" :step="0.1" label="노이즈 크기" :format="(v) => v.toFixed(1)" />
            <RangeField v-model="count" inline :min="100" :max="1200" :step="50" label="입자" />
            <ToggleControl v-model="trailsOn" label="자취" />
          </div>
        </template>
        <template v-if="failed" #acts><AppButton variant="ghost" @click="play">다시 시도</AppButton></template>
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
/* 무대를 가득 채운 선 위에서도 글이 읽히게 글 뒤에만 무대의 면을 깐다 */
.wind :deep(:is(.tl,.tr,.readout,.status:not(:empty))){padding:4px 12px;border-radius:var(--r-ctrl);background:rgba(12,22,24,.88);}
.wind :deep(.tl){left:12px;top:12px;}
.wind :deep(.tr){right:12px;top:12px;}
.wind :deep(.bottom){left:12px;right:12px;bottom:12px;}
@media (max-width:860px){ .main{width:100%;} }
</style>
