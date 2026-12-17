<script setup>
import { computed, ref } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import Transport from './ui/Transport.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useMazeLab } from '../composables/useMazeLab.js'
import { search } from '../services/dfsApi.js'
import { createDfsLab } from '../lib/dfsLab.js'
import { MODE } from '../stage/shaders.js'
import { DFS_VIEW, createDfsPlot } from '../stage/plots/dfs.js'
import APP_CARDS from '../content/applications/dfs.js'
import { LABS } from '../content/labs.js'

const content = LABS['/depth-first-search']
const TOOLS = [
  { value: 'wall', label: '벽' },
  { value: 'erase', label: '지우기' },
  { value: 'start', label: '시작' },
  { value: 'goal', label: '도착' },
]

const stageRef = ref(null)

let tail = 0 // 찾은 길이 그려진 만큼
const { lab, runner, stat, tool, speed, size, slow, failed, ran, open, setSpeed, setSize, toTop } = useMazeLab(stageRef, {
  key: 'dfs', mode: MODE.backtrack, view: DFS_VIEW, createLab: createDfsLab, createPlot: createDfsPlot, send: search,
  progress(dt, { view: { head, phase } }, plot) {
    tail = phase === 'done' ? Math.min(1, tail + dt * 1.3) : 0
    return plot.progress(head, tail)
  },
  marks: ({ view: { phase, cell } }) => ({ cell: phase === 'search' ? cell : -1 }),
})
const { dirty } = runner

function applyPreset(p) {
  setSpeed(p.speed)
  open(() => { setSize(p.size); if (p.maze) lab.loadMaze(p.maze) })
  toTop()
}

/* ---- 글 ---- */
const domain = computed(() => { void size.value; const { cols, rows } = lab.maze; return `${cols} × ${rows} 격자, 4방향 이웃` })
const phaseName = computed(() => {
  const { phase, playing } = stat.value
  return { idle: '대기', done: '끝남' }[phase] || (playing ? '탐색 중' : '멈춤')
})
const blocked = computed(() => stat.value.phase === 'done' && !stat.value.found)
const reads = computed(() => [
  { k: '깊이', v: String(stat.value.depth), acc: true },
  { k: '들른 칸', v: String(stat.value.visited) },
  { k: '단계', v: phaseName.value },
])
const status = computed(() => {
  const { phase, playing, visited, depth, back, pathLen } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value) return '미로가 바뀌었습니다. 탐색 실행을 누르면 길을 다시 찾습니다'
  if (phase === 'idle') return '탐색 실행을 누르면 시작에서 도착까지 가는 길을 찾습니다'
  if (playing) return `깊이 ${depth}인 칸을 확인하고 있습니다`
  if (phase === 'search') return back ? `막다른 길에서 깊이 ${depth}까지 되돌아왔습니다` : `깊이 ${depth}인 칸에 들어갔습니다`
  if (blocked.value) return '벽에 막혀 도착점에 닿을 수 없습니다'
  return `길이 ${pathLen}인 길을 찾았습니다. 모두 ${visited}칸에 들렀습니다`
})
const tone = computed(() => (failed.value ? 'danger' : blocked.value && !slow.value ? 'warn' : ''))
const widthFmt = (v) => `${v}칸`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" draws :domain="domain" hint="끌면 벽이 그려집니다. 시작이나 도착을 고르면 시작점과 도착점을 옮길 수 있습니다"
        :reads="reads" :status="status" :tone="tone" label="미로와 깊이 우선 탐색. 방향키로 칸을 옮기고 Space로 벽을 그리거나 지웁니다" />
      <StageBar more-label="미로 설정">
        <template #pick><SegControl v-model="tool" :options="TOOLS" label="끌 때 하는 일" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '탐색 실행' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="30"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #more>
          <RangeField inline :model-value="size" :min="12" :max="48" :step="2" label="격자 너비" :format="widthFmt" @update:model-value="setSize" />
          <AppButton variant="plain" @click="open(lab.randomMaze)">새 미로</AppButton>
          <AppButton variant="plain" @click="lab.clearWalls">벽 모두 지우기</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
