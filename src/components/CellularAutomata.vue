<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import Hint from './ui/Hint.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { useSimulation } from '../composables/useSimulation.js'
import { simulate } from '../services/automataApi.js'
import { createEmpty, randomGrid, countPopulation, placeGlider } from '../lib/lifeGrid.js'
import { POINTS } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { automataView, createAutomataPlot } from '../stage/plots/automata.js'
import { planeFromScreen } from '../stage/plots/plane.js'
import APP_CARDS from '../content/applications/automata.js'
import { LABS } from '../content/labs.js'

const content = LABS['/cellular-automata']

const GRID = 50
const BATCH = 30

const PATTERNS = [
  { value: 'random', label: 'Random' },
  { value: 'glider', label: 'Glider' },
  { value: 'empty', label: 'Empty' },
]
const RULE_PRESETS = [
  { value: 'life', label: 'Life', birth: [3], survive: [2, 3] },
  { value: 'highlife', label: 'HighLife', birth: [3, 6], survive: [2, 3] },
  { value: 'seeds', label: 'Seeds', birth: [2], survive: [] },
  { value: 'daynight', label: 'Day&Night', birth: [3, 6, 7, 8], survive: [3, 4, 6, 7, 8] },
]

const stageRef = ref(null)
const pattern = ref('random')
const population = ref(0)
const birth = ref([3])
const survive = ref([2, 3])
const cursor = ref(null) // 가리키거나 방향키로 고른 칸: { row, col }
const slow = ref(false)
const failed = ref(false)

/* ---- 그림 ---- */
const board = createAutomataPlot(POINTS, GRID, GRID)
let dirty = false, drawing = false, byKey = false
const plot = useLabStage(stageRef, {
  lab: 'life',
  mode: MODE.order,
  wide: 0.01, // 크기는 automataView 가 무대에 맞춘다
  view: automataView,
  tick() {
    if (dirty) { dirty = false; plot.patch(board.paint()) }
    return 9
  },
  inkKey: () => [cursor.value?.row, cursor.value?.col],
  ink: (c, pr) => board.ink(c, pr, cursor.value),
  down(x, y, pr) { drawing = byKey = false; const at = cellAt(x, y, pr); if (at) { drawing = true; paintCell(at, true) } },
  drag(x, y, pr) { const at = drawing && cellAt(x, y, pr); if (at) paintCell(at, false) },
  hover(x, y, pr) { if (x !== null) cursor.value = cellAt(x, y, pr); else if (!byKey) cursor.value = null },
  key: onStageKey,
  restore: () => plot.redraw(board.paint(), false),
})

/* ---- 세대 ---- */
const sim = useSimulation({
  async fetchBatch(grid, n) {
    const timer = setTimeout(() => { slow.value = true }, 400)
    try {
      const r = await simulate({ grid, steps: n, birth: birth.value, survive: survive.value }, { quiet: true })
      failed.value = false
      return r.steps
    } catch (e) {
      failed.value = true
      throw e
    } finally {
      clearTimeout(timer)
      slow.value = false
    }
  },
  onStep(grid) {
    if (sim.count.value) board.next(grid); else board.set(grid)
    population.value = countPopulation(grid)
    dirty = true
  },
  batch: BATCH,
  initialSpeed: 10,
})
const playing = sim.playing
const generation = sim.count
const speed = sim.speed

// 움직임 줄이기에서는 재생하지 않고 한 묶음 뒤의 세대를 바로 보인다
let jumping = false
async function play() {
  if (!plot.calm) { sim.play(); return }
  if (jumping) return
  jumping = true
  for (let i = 0; i < BATCH && !failed.value; i++) await sim.step()
  jumping = false
}
function togglePlay() {
  if (failed.value) { failed.value = false; play(); return }
  if (playing.value) sim.pause(); else play()
}

function applyPattern() {
  let g
  if (pattern.value === 'random') g = randomGrid(GRID, GRID, 0.28)
  else if (pattern.value === 'glider') { g = createEmpty(GRID, GRID); placeGlider(g, 1, 1) }
  else g = createEmpty(GRID, GRID)
  failed.value = false
  sim.reset(g)
}
function randomize() { pattern.value = 'random'; applyPattern() }
function clearGrid() { pattern.value = 'empty'; applyPattern() }

/* ---- 규칙: 바뀌면 받아 둔 세대만 버려 다음 세대부터 새 규칙으로 간다 ---- */
const ruleString = computed(() => `B${birth.value.join('') || '–'}/S${survive.value.join('') || '–'}`)
// 제목 옆의 설명은 지금 고른 규칙을 말로 푼 것이다
const ruleText = computed(() => {
  if (ruleString.value === 'B3/S23') return content.subtitle
  const b = birth.value.join(', '), v = survive.value.join(', ')
  return `${b ? `빈 칸은 이웃이 ${b}칸이면 태어나고` : '빈 칸은 태어나지 않고'}, ${v ? `산 칸은 이웃이 ${v}칸이면 살아남습니다` : '산 칸은 다음 세대에 모두 죽습니다'}`
})
const currentPreset = computed(() => {
  const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
  const hit = RULE_PRESETS.find((p) => eq(p.birth, birth.value) && eq(p.survive, survive.value))
  return hit ? hit.value : 'custom'
})
function applyRulePreset(v) {
  const p = RULE_PRESETS.find((x) => x.value === v)
  if (!p) return
  birth.value = p.birth.slice()
  survive.value = p.survive.slice()
  sim.invalidate()
}
function toggleRule(list, n) {
  const set = new Set(list.value)
  if (set.has(n)) set.delete(n); else set.add(n)
  list.value = [...set].sort((a, b) => a - b)
  sim.invalidate()
}
const RULE_ROWS = [{ label: '태어남(B)', list: birth }, { label: '살아남음(S)', list: survive }]

/* ---- 칸 그리기 ---- */
function cellAt(x, y, pr) {
  const [u, v] = planeFromScreen(pr, board.at)(x, y)
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null
  return { row: Math.floor(v * GRID), col: Math.floor(u * GRID) }
}
function paintCell({ row, col }, toggle) {
  const g = sim.current
  if (!g) return
  g[row][col] = toggle ? !g[row][col] : true
  board.mark(row, col, g[row][col])
  sim.count.value = 0
  sim.invalidate()
  population.value = countPopulation(g)
  dirty = true
}

// 방향키로 칸을 고르고 Space 로 켜거나 끈다. 방향키를 쓰기 전의 Space 는 재생에 남긴다
const MOVE = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }
function onStageKey(e) {
  const to = MOVE[e.key], clip = (v) => Math.max(0, Math.min(GRID - 1, v))
  if (to) {
    const at = cursor.value || { row: GRID / 2, col: GRID / 2 }
    byKey = true
    cursor.value = { row: clip(at.row + to[0]), col: clip(at.col + to[1]) }
  } else if (e.key === ' ' && byKey && cursor.value) paintCell(cursor.value, true)
  else return false
  e.stopPropagation()
  return true
}

onMounted(() => { sim.reset(randomGrid(GRID, GRID, 0.28)); plot.redraw(board.paint(), true) })
onBeforeUnmount(() => { jumping = true })

useLabHotkeys({
  onPlayPause: togglePlay,
  onReset: applyPattern,
  onStepForward: () => { if (!playing.value) sim.step() },
})

function applyPreset(p) {
  applyRulePreset(p.rule)
  pattern.value = p.pattern
  speed.value = p.speed
  applyPattern()
  play()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const runLabel = computed(() => (failed.value ? '다시 시도' : playing.value ? '멈춤' : '재생'))
const reads = computed(() => [
  { k: '세대', v: generation.value, acc: true },
  { k: '살아 있는 칸', v: population.value },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (playing.value) return `실행 중: ${generation.value}세대`
  return generation.value ? `멈춤: ${generation.value}세대` : ''
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="ruleText">
    <template #stage>
      <StageSlot ref="stageRef" draws :eq="ruleString" :domain="`${GRID} × ${GRID} 격자`" hint="누르거나 끌어서 칸을 채웁니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" label="세포 자동자 격자. 방향키로 칸을 고르고 Space 로 켜거나 끕니다" />
      <StageBar more-label="규칙과 무늬">
        <template #pick><SegControl :model-value="currentPreset" :options="RULE_PRESETS" label="규칙" scroll @update:model-value="applyRulePreset" /></template>
        <template #acts><AppButton class="go" @click="togglePlay">{{ runLabel }}</AppButton></template>
        <template #fields>
          <AppButton variant="plain" :disabled="playing" @click="sim.step">다음 단계</AppButton>
          <RangeField v-model="speed" inline :min="1" :max="30" label="속도" />
        </template>
        <template #more>
          <div v-for="r in RULE_ROWS" :key="r.label" class="rule" role="group" :aria-label="r.label">
            <span>{{ r.label }}</span>
            <button v-for="n in 9" :key="n" type="button" :class="{ on: r.list.value.includes(n - 1) }" :aria-pressed="r.list.value.includes(n - 1)"
              @click="toggleRule(r.list, n - 1)">{{ n - 1 }}</button>
          </div>
          <Hint class="note">B는 죽은 칸이 살아나는 이웃 수, S는 산 칸이 살아남는 이웃 수입니다. 재생 중에 바꿔도 바로 적용됩니다.</Hint>
          <div class="pattern">
            <SegControl v-model="pattern" :options="PATTERNS" label="무늬" />
            <AppButton variant="plain" @click="applyPattern">적용</AppButton>
            <AppButton variant="plain" @click="randomize">무작위</AppButton>
            <AppButton variant="plain" @click="clearGrid">모두 지우기</AppButton>
          </div>
          <Hint class="note">그림을 누르면 칸이 켜지거나 꺼지고, 끌면 지나간 칸이 켜집니다.</Hint>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>

<style scoped>
/* 글이 바뀌어도 옆 버튼이 밀리지 않게 한다 */
.go{min-width:104px;}
.rule{display:flex;align-items:center;gap:4px;font-size:14px;color:var(--fg-dim);}
.rule span{width:80px;flex:none;}
.rule button{width:36px;min-height:44px;border-radius:var(--r-ctrl);background:var(--fill);color:var(--fg-dim);font-variant-numeric:tabular-nums;cursor:pointer;transition:background .2s,color .2s;}
.rule button:hover{color:var(--fg);}
.rule button.on{background:var(--fill-on);color:var(--fg);font-weight:600;}
.note{width:100%;max-width:none;}
.pattern{display:flex;flex-wrap:wrap;gap:8px;}
@media (max-width:860px){
  .rule{width:100%;flex-wrap:wrap;}
  .rule span{width:100%;}
  .rule button{flex:1;width:auto;min-width:0;}
}
</style>
