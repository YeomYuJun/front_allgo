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
import { searchGrid } from '../services/pathfindingApi.js'
import { createPathLab } from '../lib/pathLab.js'
import { paintPathfinding } from '../stage/flat/pathfinding.js'
import APP_CARDS from '../content/applications/pathfinding.js'
import { LABS } from '../content/labs.js'

const content = LABS['/dijkstra-a-star']
const ALGOS = [
  { value: 'dijkstra', label: 'Dijkstra' },
  { value: 'astar', label: 'A*' },
]
const NAME = { dijkstra: 'Dijkstra', astar: 'A*' }
const TOOLS = [
  { value: 'wall', label: '벽' },
  { value: 'mud', label: '진흙' },
  { value: 'water', label: '물' },
  { value: 'erase', label: '지우기' },
  { value: 'start', label: '시작' },
  { value: 'goal', label: '도착' },
]

const stageRef = ref(null)
const algo = ref('dijkstra')
const numbers = ref(false)
const compare = ref(true)

const { lab, runner, stat, tool, speed, size, slow, failed, ran, open, setSpeed, setSize, toTop } = useMazeLab(stageRef, {
  key: 'pathfinding', createLab: createPathLab, send: searchGrid, speed: 30,
  marks: ({ view: { head, pathHead, phase } }) => ({
    seen: Math.floor(head), grown: pathHead, phase, numbers: numbers.value, compare: compare.value, astar: algo.value === 'astar',
  }),
  paint: (c, at, { maze, terrain, trace, other }, marks) => paintPathfinding(c, at, maze, terrain, trace, other, marks),
})
const { dirty } = runner

// 응답에 두 기록이 다 있어 다시 요청하지 않는다
function setAlgo(v) { algo.value = v; lab.setAlgo(v) }
function applyPreset(p) {
  numbers.value = p.numbers
  compare.value = p.compare
  setSpeed(p.speed)
  setAlgo(p.algo)
  open(() => { lab.loadScene(p.scene); size.value = lab.maze.cols })
  toTop()
}

/* ---- 글 ---- */
const eq = computed(() => (algo.value === 'astar' ? 'f(v) = g(v) + h(v)' : 'f(v) = g(v)'))
const domain = computed(() => { void size.value; void stat.value; const { cols, rows } = lab.maze; return `${cols} × ${rows} 격자, 4방향 이웃` })
const phaseName = computed(() => {
  const { phase, playing } = stat.value
  if (phase === 'idle' || phase === 'done') return phase === 'idle' ? '대기' : '끝남'
  return !playing ? '멈춤' : phase === 'search' ? '탐색 중' : '경로 표시 중'
})
const blocked = computed(() => stat.value.phase === 'done' && !stat.value.found)
const reads = computed(() => [
  { k: '확인한 칸', v: String(stat.value.visited), acc: true },
  { k: '경로 비용', v: blocked.value ? '닿지 않음' : stat.value.phase === 'done' ? String(stat.value.pathCost) : '-' },
  { k: '단계', v: phaseName.value },
])
const status = computed(() => {
  const { phase, visited, otherVisited, g, h, pathCost } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value) return '지형이 바뀌었습니다. 탐색 실행을 누르면 길을 다시 찾습니다'
  if (phase === 'idle') return '탐색 실행을 누르면 시작에서 도착까지 비용이 가장 적은 길을 찾습니다'
  if (phase === 'search') {
    return algo.value === 'astar'
      ? `지나온 비용 ${g}에 남은 거리 추정 ${h}를 더해 ${g + h}인 칸을 확인하고 있습니다`
      : `시작점에서 비용 ${g}인 칸을 확인하고 있습니다`
  }
  if (blocked.value) return '벽에 막혀 도착점에 닿을 수 없습니다'
  if (phase === 'path') return '찾은 길을 그리고 있습니다'
  const rest = algo.value === 'astar' ? 'dijkstra' : 'astar'
  return `경로 비용은 ${pathCost}입니다. ${NAME[algo.value]}는 ${visited}칸, ${NAME[rest]}는 ${otherVisited}칸을 확인했습니다`
})
const tone = computed(() => (failed.value ? 'danger' : blocked.value && !slow.value ? 'warn' : ''))
const widthFmt = (v) => `${v}칸`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" draws flat :eq="eq" :domain="domain" hint="끌면 고른 지형이 그려집니다. 시작이나 도착을 고르면 옮길 수 있습니다"
        :reads="reads" :status="status" :tone="tone" label="이동 비용이 있는 미로와 최단 경로 탐색. 방향키로 칸을 옮기고 Space로 고른 지형을 그리거나 지웁니다" />
      <StageBar more-label="지형 설정">
        <template #pick><SegControl :model-value="algo" :options="ALGOS" label="알고리즘" @update:model-value="setAlgo" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '탐색 실행' }}</AppButton></template>
        <template #fields>
          <SegControl v-model="tool" :options="TOOLS" label="끌 때 하는 일" scroll />
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="60"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #toggles>
          <ToggleControl v-model="numbers" label="비용 숫자" />
          <ToggleControl v-model="compare" label="차이 표시" />
        </template>
        <template #more>
          <RangeField inline :model-value="size" :min="12" :max="48" :step="2" label="격자 너비" :format="widthFmt" @update:model-value="setSize" />
          <AppButton variant="plain" @click="open(lab.randomScene)">새 지형</AppButton>
          <AppButton variant="plain" @click="lab.clearWalls">모두 지우기</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
