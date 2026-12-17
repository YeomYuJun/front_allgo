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
import { createDfsLab } from '../lib/dfsLab.js'
import { search } from '../services/dfsApi.js'
import APP_CARDS from '../content/applications/dfs.js'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useTraceRunner } from '../composables/useTraceRunner.js'
import { LABS } from '../content/labs.js'

const content = LABS['/depth-first-search']

const TOOLS = [
  { value: 'wall', label: 'Wall' },
  { value: 'erase', label: 'Erase' },
  { value: 'start', label: 'Start' },
  { value: 'goal', label: 'Goal' },
]

const canvasRef = ref(null)
const tool = ref('wall')
const speed = ref(8)
const size = ref(24)
const ranOnce = ref(false)
const stat = ref({ depth: 0, visited: 0, back: 0, pathLen: '—', phase: 'idle', found: false })

let lab = null
let liveTimer = null, liveToken = 0

const runner = useTraceRunner({
  getLab: () => lab,
  solve: async (l) => {
    const trace = await search(l.getState())
    ranOnce.value = true
    return trace
  },
})
const { dirty, running, run, play, pause, step, reset } = runner

// 실행 이후의 편집은 디바운스 재탐색으로 경로를 실시간 우회시킨다 (결과 리셋 없음)
function scheduleLiveSearch() {
  clearTimeout(liveTimer)
  liveTimer = setTimeout(async () => {
    const token = ++liveToken
    try {
      const trace = await search(lab.getState())
      if (token !== liveToken || !lab) return
      lab.setTrace(trace, true)
      runner.markClean()
    } catch (e) {
      console.error('DFS live re-search failed:', e)
    }
  }, 130)
}

onMounted(() => {
  lab = createDfsLab(canvasRef.value, {
    onStat: (s) => { stat.value = s },
    onEdit: (live) => { if (live) scheduleLiveSearch(); else runner.markDirty() },
  })
})

onBeforeUnmount(() => { liveToken++; clearTimeout(liveTimer); if (lab) lab.dispose(); lab = null })

useLabHotkeys({
  onPlayPause: () => { if (!lab) return; lab.isPlaying() ? pause() : play() },
  onReset: () => reset(),
  onStepForward: () => step(),
})

function onTool(v) { tool.value = v; lab && lab.setTool(v) }
function onSpeed(v) { speed.value = v; lab && lab.setSpeed(v) }
function onSize(v) { size.value = v; lab && lab.setSize(v) }

const readoutItems = computed(() => [
  { k: 'depth', v: String(stat.value.depth), acc: true },
  { k: 'visited', v: String(stat.value.visited) },
  { k: 'phase', v: stat.value.phase },
])

function applyPreset(p) {
  if (!lab) return
  if (p.size != null) onSize(p.size)
  if (p.maze === 'random') lab.randomMaze()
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
      <AlgoViewport hint="끌면 벽이 그려집니다. Start나 Goal을 고르면 시작점과 도착점을 옮길 수 있습니다">
        <template #expr>stack-based DFS</template>
        <template #status>
          <div class="ln"><b>{{ stat.visited }}</b> visited · depth <b>{{ stat.depth }}</b></div>
        </template>
        <canvas ref="canvasRef" class="vp-host"></canvas>
      </AlgoViewport>
    </template>

    <template #controls>
      <ControlPanel number="01" title="Run">
        <Transport with-run :run-primary="dirty" :run-disabled="running"
          :speed="speed" :speed-min="1" :speed-max="30" :speed-step="1" @update:speed="onSpeed"
          @run="run" @play="play" @pause="pause" @step="step" @reset="reset" />
        <Hint v-if="!ranOnce">실행을 누르면 Start에서 Goal까지 가는 길을 찾습니다.</Hint>
        <Hint v-else-if="dirty">미로가 바뀌었습니다. 실행을 누르면 길을 다시 찾습니다.</Hint>
        <Hint v-else-if="ranOnce">이제 벽을 그리거나 지우면 바로 길을 다시 찾습니다.</Hint>
      </ControlPanel>

      <ControlPanel number="02" title="Maze">
        <SegControl :model-value="tool" :options="TOOLS" @update:model-value="onTool" />
        <RangeField :model-value="size" :min="12" :max="48" :step="2" label="Width" @update:model-value="onSize" />
        <div class="btnrow">
          <AppButton variant="ghost" @click="lab && lab.randomMaze()">Random</AppButton>
          <AppButton variant="ghost" @click="lab && lab.clearWalls()">Clear</AppButton>
        </div>
        <Hint>그림을 끌면 벽이 생깁니다. Start나 Goal을 고른 뒤 누르면 시작점이나 도착점이 옮겨집니다.</Hint>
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
