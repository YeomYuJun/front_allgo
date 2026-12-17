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
import { useTraceLab } from '../composables/useTraceLab.js'
import { solve } from '../services/dpApi.js'
import { createDpLab } from '../lib/dpLab.js'
import { fg } from '../lib/theme.js'
import { fitCells } from '../stage/flat/cells.js'
import { DP_CELL, paintDp } from '../stage/flat/dp.js'
import APP_CARDS from '../content/applications/dp.js'
import { LABS } from '../content/labs.js'

const content = LABS['/dynamic-programming']
const MODES = [
  { value: 'max', label: 'Max' },
  { value: 'min', label: 'Min' },
]
const MOVES = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }

const stageRef = ref(null)
const size = ref(6)
const mode = ref('max')

let at = null, hover = -1, cursor = -1 // at 은 칸의 자리
const focused = () => document.activeElement === stageRef.value?.surface
const pick = (x, y) => (x === null || page.opening ? -1 : at?.at(x, y) ?? -1)

const page = useTraceLab(stageRef, {
  key: 'dp', speed: 4, send: solve, createLab: createDpLab,
  marks: (l) => l.view,
  paint(c, w, h, marks) {
    const { table } = page.lab
    at = fitCells(table.n, table.n, w, h, window.devicePixelRatio || 1, DP_CELL)
    paintDp(c, at, table, marks)
    if (hover >= 0) at.outline(c, hover, fg(), 2)
    if (cursor >= 0 && focused()) at.outline(c, cursor, fg(), 3)
  },
  stage: {
    inkKey: () => [hover, focused() ? cursor : -1],
    press(x, y) { const u = pick(x, y); cursor = -1; if (u >= 0) page.lab.bump(Math.floor(u / size.value), u % size.value) },
    hover(x, y) { hover = pick(x, y) },
    key(e) {
      const move = MOVES[e.key]
      if (!move && e.code !== 'Space') return false
      // 같은 키를 쓰는 페이지 단축키(재생, 다음 단계)가 함께 눌리지 않게 한다
      e.stopPropagation()
      if (page.opening) return true
      const n = size.value, u = Math.max(0, cursor), r = Math.floor(u / n), c = u % n, to = (v, d) => Math.max(0, Math.min(n - 1, v + d))
      hover = -1
      cursor = move ? to(r, move[0]) * n + to(c, move[1]) : u
      if (!move) page.lab.bump(r, c)
      return true
    },
  },
})
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = page
const { dirty } = runner

function setSize(v) { size.value = v; hover = cursor = -1; lab.setSize(v) }
function setMode(v) { mode.value = v; lab.setMode(v) }
function applyPreset(p) {
  setSpeed(p.speed)
  open(() => { setMode(p.mode); setSize(p.size) })
  toTop()
}

/* ---- 글 ---- */
const eq = computed(() => `d<sub>r,c</sub> = a<sub>r,c</sub> + ${mode.value}(d<sub>r−1,c</sub>, d<sub>r,c−1</sub>)`)
const reads = computed(() => {
  const { filled, total, best, phase, playing } = stat.value
  return [
    { k: '채운 칸', v: `${filled} / ${total}` },
    { k: '최적값', v: best === null ? '-' : String(best), acc: true },
    { k: '단계', v: { idle: '대기', done: '끝남' }[phase] || (!playing ? '멈춤' : phase === 'fill' ? '채우는 중' : '되짚는 중') },
  ]
})
const status = computed(() => {
  const { filled, best, phase } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value) return '격자나 설정이 바뀌었습니다. 표 채우기를 누르면 다시 계산합니다'
  if (phase === 'idle') return '표 채우기를 누르면 표를 채우고 최적 경로를 찾습니다'
  if (phase === 'fill') return `${Math.max(1, Math.ceil(filled / size.value))}번째 줄을 채우고 있습니다`
  if (phase === 'path') return '오른쪽 아래 칸에서 거꾸로 따라가고 있습니다'
  return `최적 경로의 합은 ${best}입니다`
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" flat :eq="eq" :domain="`${size} × ${size} 표`" hint="칸을 누르면 값이 1씩 커지고, 9 다음은 1입니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" label="값을 채우는 표. 방향키로 칸을 옮기고 Space로 값을 올립니다" />
      <StageBar more-label="표 설정">
        <template #pick><SegControl :model-value="mode" :options="MODES" label="고르는 값" @update:model-value="setMode" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '표 채우기' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="20"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #more>
          <RangeField inline :model-value="size" :min="4" :max="10" label="크기" :format="(v) => `${v} × ${v}`" @update:model-value="setSize" />
          <AppButton variant="plain" @click="open(lab.randomize)">새 값</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
