<script setup>
import { computed, ref } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import SegControl from './ui/SegControl.vue'
import ToggleControl from './ui/ToggleControl.vue'
import Transport from './ui/Transport.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useTraceLab } from '../composables/useTraceLab.js'
import { queens } from '../services/backtrackingApi.js'
import { STEP, createQueensLab } from '../lib/queensLab.js'
import { fg } from '../lib/theme.js'
import { fitCells } from '../stage/flat/cells.js'
import { QUEENS_CELL, paintQueens } from '../stage/flat/queens.js'
import APP_CARDS from '../content/applications/backtracking.js'
import { LABS } from '../content/labs.js'

const content = LABS['/backtracking']
const SIZES = [4, 6, 8, 10, 12].map((n) => ({ value: n, label: `${n} × ${n}` }))
const MOVES = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }

const stageRef = ref(null)
const size = ref(8)
const attack = ref(true)

let at = null, hover = -1, cursor = -1 // at 은 칸의 자리
const focused = () => document.activeElement === stageRef.value?.surface
const pick = (x, y) => (x === null || page.opening ? -1 : at?.at(x, y) ?? -1)

const page = useTraceLab(stageRef, {
  key: 'backtracking', speed: 30, send: queens, createLab: createQueensLab,
  live: 130,
  marks: (l) => l.view,
  paint(c, w, h) {
    const board = page.lab.board
    at = fitCells(board.n, board.n, w, h, window.devicePixelRatio || 1, QUEENS_CELL)
    paintQueens(c, at, board, { attack: attack.value })
    if (hover >= 0) at.outline(c, hover, fg(), 2)
    if (cursor >= 0 && focused()) at.outline(c, cursor, fg(), 3)
  },
  stage: {
    inkKey: () => [hover, focused() ? cursor : -1, attack.value],
    press(x, y) { const u = pick(x, y); cursor = -1; if (u >= 0) page.lab.toggle(u) },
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
      if (!move && !e.repeat) page.lab.toggle(u)
      return true
    },
  },
})
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = page
const { dirty } = runner

function setSize(v) { size.value = v; hover = cursor = -1; lab.setSize(v) }
function clearQueens() { hover = cursor = -1; lab.clearQueens() }
async function nextSolution() { if (await runner.ensureTrace()) lab.nextSolution() }
function applyPreset(p) {
  setSpeed(p.speed)
  open(() => { size.value = p.n; hover = cursor = -1; lab.setBoard(p.n, p.queens) })
  toTop()
}

/* ---- 글 ---- */
const where = computed(() => {
  const u = stat.value.cell, n = size.value
  return u < 0 ? '' : `${Math.floor(u / n) + 1}행 ${u % n + 1}열`
})
const allFound = computed(() => stat.value.phase === 'done' && !stat.value.truncated)
const reads = computed(() => {
  const { tries, backs, found, solutions } = stat.value
  return [
    { k: '놓아 본 횟수', v: String(tries) },
    { k: '되돌아간 횟수', v: String(backs) },
    { k: '찾은 해', v: `${found} / ${solutions ?? '-'}`, acc: true },
  ]
})
const status = computed(() => {
  const { phase, playing, last, found, solutions, truncated, steps, clash } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (clash) return '서로 공격하는 퀸이 있습니다. 붉게 표시된 퀸을 떼면 탐색할 수 있습니다'
  if (dirty.value) return '판이 바뀌었습니다. 탐색 실행을 누르면 다시 찾습니다'
  if (solutions === null) return ''
  if (phase === 'idle') return solutions ? `탐색 실행을 누르면 빈 행에 퀸을 놓아 봅니다. 이 배치에서 가능한 해는 ${solutions}개입니다` : '이 배치에서는 가능한 해가 없습니다. 탐색 실행을 누르면 확인하는 과정을 봅니다'
  if (last === STEP.solution) return allFound.value ? `해 ${found}개를 모두 찾았습니다` : `${found}번째 해를 찾았습니다. 재생이나 다음 해를 누르면 이어서 찾습니다`
  if (phase === 'done') {
    if (truncated) return `단계가 많아 앞의 ${steps}단계까지만 재생합니다. 해는 모두 ${solutions}개입니다`
    return found ? `해 ${found}개를 모두 찾았습니다` : '놓을 수 있는 자리를 모두 확인했고 해가 없습니다'
  }
  if (playing) return `${where.value}을 확인하고 있습니다`
  if (last === STEP.place) return `${where.value}에 퀸을 놓았습니다`
  if (last === STEP.conflict) return `${where.value}은 다른 퀸이 공격하는 칸이라 놓지 못합니다`
  return `아래 행에 놓을 자리가 없어 ${where.value}의 퀸을 뗍니다`
})
const tone = computed(() => {
  if (failed.value) return 'danger'
  const { clash, solutions, phase } = stat.value
  return !slow.value && (clash || (solutions === 0 && (phase === 'idle' || phase === 'done'))) ? 'warn' : ''
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" flat :domain="`${size} × ${size} 판`" hint="칸을 누르면 퀸을 놓거나 뗍니다. 놓아 둔 퀸은 탐색이 옮기지 않습니다"
        :reads="reads" :status="status" :tone="tone" label="퀸을 놓는 판. 방향키로 칸을 옮기고 Space로 퀸을 놓거나 뗍니다" />
      <StageBar>
        <template #pick><SegControl :model-value="size" :options="SIZES" label="판의 크기" scroll @update:model-value="setSize" /></template>
        <template #acts>
          <AppButton variant="ghost" @click="clearQueens">퀸 모두 떼기</AppButton>
          <AppButton variant="ghost" @click="nextSolution">다음 해</AppButton>
          <AppButton @click="runner.run">{{ failed ? '다시 시도' : '탐색 실행' }}</AppButton>
        </template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="120"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #toggles><ToggleControl v-model="attack" label="공격받는 칸" /></template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
