<script setup>
import { computed, ref } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import ToggleControl from './ui/ToggleControl.vue'
import Transport from './ui/Transport.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useMazeLab } from '../composables/useMazeLab.js'
import { search } from '../services/bfsApi.js'
import { createBfsLab } from '../lib/bfsLab.js'
import { MODE } from '../stage/shaders.js'
import { BFS_VIEW, createBfsPlot } from '../stage/plots/bfs.js'
import APP_CARDS from '../content/applications/bfs.js'
import { LABS } from '../content/labs.js'

const content = LABS['/breadth-first-search']
const TOOLS = [
  { value: 'wall', label: '벽' },
  { value: 'erase', label: '지우기' },
  { value: 'start', label: '시작' },
  { value: 'goal', label: '도착' },
]

const stageRef = ref(null)
const diag = ref(false)
const numbers = ref(false)

let tail = 0 // 경로를 다 그린 뒤 빛이 가라앉는 정도
const { lab, runner, stat, tool, speed, size, slow, failed, ran, open, setSpeed, setSize, toTop } = useMazeLab(stageRef, {
  key: 'bfs', mode: MODE.order, view: BFS_VIEW, createLab: createBfsLab, createPlot: createBfsPlot, send: search,
  progress(dt, { trace, view: { head, pathHead, phase } }, plot) {
    const n = trace.order.length, m = trace.path.length
    tail = phase === 'done' ? Math.min(1, tail + dt * 1.3) : phase === 'path' ? 0.04 + 0.4 * pathHead / m : 0
    return plot.progress(head && head < n ? Math.max(0.001, head - 0.999) : head, tail)
  },
  marks: ({ view: { head, phase } }) => ({ seen: Math.floor(head), done: phase === 'done', layers: numbers.value }),
  // 시작과 도착의 이름이 놓이는 칸과, 다 찾은 뒤의 경로 위에는 숫자를 쓰지 않는다
  under(c, pr, { seen, done, layers }, grid) {
    if (!layers) return
    const { order, dist, path } = lab.trace, { cols, start, goal } = lab.maze
    const hide = new Set([...(done ? path : []), goal, start - cols, goal - cols])
    grid.numbers(c, pr, order.slice(1, seen).filter((u) => !hide.has(u)), (u) => dist[u])
  },
})
const { dirty } = runner

function setDiag(v) { diag.value = v; lab.setDiag(v) }
function applyPreset(p) {
  numbers.value = p.numbers
  setSpeed(p.speed)
  open(() => { setDiag(p.diag); setSize(p.size) })
  toTop()
}

/* ---- 글 ---- */
const domain = computed(() => { void size.value; const { cols, rows } = lab.maze; return `${cols} × ${rows} 격자, ${diag.value ? 8 : 4}방향 이웃` })
const phaseName = computed(() => {
  const { phase, playing } = stat.value
  if (phase === 'idle' || phase === 'done') return phase === 'idle' ? '대기' : '끝남'
  return !playing ? '멈춤' : phase === 'search' ? '탐색 중' : '경로 표시 중'
})
const blocked = computed(() => stat.value.phase === 'done' && !stat.value.found)
const reads = computed(() => [
  { k: '확인한 칸', v: String(stat.value.visited), acc: true },
  { k: '경로 길이', v: blocked.value ? '닿지 않음' : stat.value.phase === 'done' ? String(stat.value.pathLen) : '-' },
  { k: '단계', v: phaseName.value },
])
const status = computed(() => {
  const { phase, visited, far, pathLen } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value) return '미로가 바뀌었습니다. 탐색 실행을 누르면 길을 다시 찾습니다'
  if (phase === 'idle') return '탐색 실행을 누르면 시작에서 도착까지 가는 길을 찾습니다'
  if (phase === 'search') return `시작점에서 거리 ${far}인 칸을 확인하고 있습니다`
  if (blocked.value) return '벽에 막혀 도착점에 닿을 수 없습니다'
  return `도착점까지 거리는 ${pathLen}입니다. 모두 ${visited}칸을 확인했습니다`
})
const tone = computed(() => (failed.value ? 'danger' : blocked.value && !slow.value ? 'warn' : ''))
const widthFmt = (v) => `${v}칸`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" draws :eq="content.eq" :domain="domain" hint="끌면 벽이 그려집니다. 시작이나 도착을 고르면 시작점과 도착점을 옮길 수 있습니다"
        :reads="reads" :status="status" :tone="tone" label="미로와 너비 우선 탐색. 방향키로 칸을 옮기고 Space로 벽을 그리거나 지웁니다" />
      <StageBar more-label="미로 설정">
        <template #pick><SegControl v-model="tool" :options="TOOLS" label="끌 때 하는 일" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '탐색 실행' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="30"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #toggles>
          <ToggleControl :model-value="diag" label="대각선 이동" @update:model-value="setDiag" />
          <ToggleControl v-model="numbers" label="거리 숫자" />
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
