<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AlgoViewport from './ui/AlgoViewport.vue'
import ControlPanel from './ui/ControlPanel.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import AppButton from './ui/AppButton.vue'
import Readout from './ui/Readout.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import Hint from './ui/Hint.vue'
import LabExplain from './ui/LabExplain.vue'
import Transport from './ui/Transport.vue'
import { createDpLab } from '../lib/dpLab.js'
import { solve } from '../services/dpApi.js'
import APP_CARDS from '../content/applications/dp.js'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useTraceRunner } from '../composables/useTraceRunner.js'
import { LABS } from '../content/labs.js'

const content = LABS['/dynamic-programming']

const MODE_OPTIONS = [
  { value: 'max', label: 'Max' },
  { value: 'min', label: 'Min' },
]

const canvasRef = ref(null)
const speed = ref(4)
const size = ref(6)
const mode = ref('max')
const stat = ref({ filled: 0, total: 0, best: '—', pathLen: 0, phase: 'idle', mode: 'max' })

const ranOnce = ref(false)

let lab = null

const runner = useTraceRunner({
  getLab: () => lab,
  solve: async (l) => {
    const trace = await solve(l.getState())
    ranOnce.value = true
    return trace
  },
})
const { dirty, running, run, play, pause, step, reset } = runner

onMounted(() => {
  lab = createDpLab(canvasRef.value, {
    onStat: (s) => { stat.value = s },
    onEdit: () => runner.markDirty(),
  })
})

onBeforeUnmount(() => { if (lab) lab.dispose() })

function onSpeed(v) { speed.value = v; lab && lab.setSpeed(v) }
function onSize(v) { size.value = v; lab && lab.setSize(v) }
function onMode(v) { mode.value = v; lab && lab.setMode(v) }

useLabHotkeys({
  onPlayPause: () => { if (!lab) return; lab.isPlaying() ? pause() : play() },
  onReset: () => reset(),
  onStepForward: () => step(),
})

const readoutItems = computed(() => [
  { k: 'filled', v: String(stat.value.filled), acc: true },
  { k: 'best', v: String(stat.value.best) },
  { k: 'phase', v: stat.value.phase },
])

function applyPreset(p) {
  if (!lab) return
  if (p.size != null) onSize(p.size)
  if (p.mode != null) onMode(p.mode)
  run()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <AlgorithmLayout
    :index="content.index" :title="content.heading"
    :subtitle="content.subtitle"
    :tags="content.tags" :eq="content.eq">
    <template #viewport>
      <AlgoViewport hint="셀을 클릭해 값을 바꿔 보세요">
        <template #expr>{{ stat.mode === 'max' ? 'maximize' : 'minimize' }}</template>
        <template #status>
          <div class="ln"><b>{{ stat.filled }}</b> filled · best <b>{{ stat.best }}</b></div>
        </template>
        <canvas ref="canvasRef" class="vp-host"></canvas>
      </AlgoViewport>
    </template>

    <template #controls>
      <ControlPanel number="01" title="Run">
        <Transport with-run :run-primary="dirty" :run-disabled="running"
          :speed="speed" :speed-min="1" :speed-max="20" :speed-step="1" @update:speed="onSpeed"
          @run="run" @play="play" @pause="pause" @step="step" @reset="reset" />
        <Hint v-if="!ranOnce">Run을 눌러 표를 채우고 최적 경로를 계산하세요.</Hint>
        <Hint v-else-if="dirty">그리드를 편집했습니다. Run을 눌러 다시 계산하세요.</Hint>
      </ControlPanel>

      <ControlPanel number="02" title="Grid">
        <RangeField :model-value="size" :min="4" :max="10" :step="1" label="Size" @update:model-value="onSize" />
        <SegControl :model-value="mode" :options="MODE_OPTIONS" @update:model-value="onMode" />
        <div class="btnrow">
          <AppButton variant="ghost" @click="lab && lab.randomize()">Random</AppButton>
        </div>
        <Hint>셀을 클릭해 값을 1..9로 순환시키세요.</Hint>
      </ControlPanel>

      <ControlPanel number="03" title="Readout">
        <Readout :items="readoutItems" />
      </ControlPanel>
    </template>

    <template #explain>
      <LabExplain :text="content.explain">
        <template #link><RouterLink to="/problems/knapsack">실전 문제로: 평범한 배낭 (백준 12865) →</RouterLink></template>
      </LabExplain>
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
.vp-host{position:absolute;inset:0;width:100%;height:100%;}
.btnrow{display:flex;gap:10px;flex-wrap:wrap;}
.ln b{color:var(--acc);font-weight:400;}
</style>
