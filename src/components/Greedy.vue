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
import { createGreedyLab } from '../lib/greedyLab.js'
import { schedule } from '../services/greedyApi.js'
import APP_CARDS from '../content/applications/greedy.js'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useTraceRunner } from '../composables/useTraceRunner.js'
import { LABS } from '../content/labs.js'

const content = LABS['/greedy']

const STRATEGIES = [
  { value: 'finish', label: 'Finish' },
  { value: 'start', label: 'Start' },
  { value: 'shortest', label: 'Shortest' },
]

const canvasRef = ref(null)
const count = ref(9)
const strategy = ref('finish')
const speed = ref(2)
const stat = ref({ considered: 0, total: 0, selected: 0, optimal: 0, strategy: 'finish', phase: 'idle' })

const ranOnce = ref(false)

let lab = null

const runner = useTraceRunner({
  getLab: () => lab,
  solve: async (l) => {
    const trace = await schedule(l.getState())
    ranOnce.value = true
    return trace
  },
})
const { dirty, running, run, play, pause, step, reset } = runner

onMounted(() => {
  lab = createGreedyLab(canvasRef.value, {
    onStat: (s) => { stat.value = s },
    onEdit: () => runner.markDirty(),
  })
})

onBeforeUnmount(() => { if (lab) lab.dispose() })

function onCount(v) { count.value = v; lab && lab.setCount(v) }
function onStrategy(v) { strategy.value = v; lab && lab.setStrategy(v) }
function onSpeed(v) { speed.value = v; lab && lab.setSpeed(v) }

useLabHotkeys({
  onPlayPause: () => { if (!lab) return; lab.isPlaying() ? pause() : play() },
  onReset: () => reset(),
  onStepForward: () => step(),
})

const readoutItems = computed(() => [
  { k: 'selected', v: String(stat.value.selected), acc: true },
  { k: 'optimal', v: String(stat.value.optimal) },
  { k: 'strategy', v: stat.value.strategy },
  { k: 'phase', v: stat.value.phase },
])

function applyPreset(p) {
  if (!lab) return
  if (p.count != null) onCount(p.count)
  if (p.strategy) onStrategy(p.strategy)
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
      <AlgoViewport hint="멈춘 상태에서 그림을 누르면 한 단계씩 진행합니다">
        <template #expr>{{ stat.strategy }}</template>
        <template #status>
          <div class="ln"><b>{{ stat.selected }}</b> selected · optimal <b>{{ stat.optimal }}</b></div>
        </template>
        <canvas ref="canvasRef" class="vp-host"></canvas>
      </AlgoViewport>
    </template>

    <template #controls>
      <ControlPanel number="01" title="Run">
        <Transport with-run :run-primary="dirty" :run-disabled="running"
          :speed="speed" :speed-min="1" :speed-max="10" :speed-step="1" @update:speed="onSpeed"
          @run="run" @play="play" @pause="pause" @step="step" @reset="reset" />
        <Hint v-if="!ranOnce">실행을 누르면 선택한 전략에 따라 겹치지 않는 작업을 고릅니다.</Hint>
        <Hint v-else-if="dirty">작업이나 전략이 바뀌었습니다. 실행을 누르면 다시 고릅니다.</Hint>
      </ControlPanel>

      <ControlPanel number="02" title="Tasks">
        <RangeField :model-value="count" :min="4" :max="20" :step="1" label="Count" @update:model-value="onCount" />
        <SegControl :model-value="strategy" :options="STRATEGIES" @update:model-value="onStrategy" />
        <div class="btnrow">
          <AppButton variant="ghost" @click="lab && lab.randomize()">Random</AppButton>
        </div>
      </ControlPanel>

      <ControlPanel number="03" title="Readout">
        <Readout :items="readoutItems" />
      </ControlPanel>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
.vp-host{position:absolute;inset:0;width:100%;height:100%;}
.btnrow{display:flex;gap:10px;flex-wrap:wrap;}
.ln b{color:var(--acc);font-weight:400;}
</style>
