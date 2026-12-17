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
import { schedule } from '../services/greedyApi.js'
import { createGreedyLab } from '../lib/greedyLab.js'
import { POINTS } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { GREEDY_VIEW, createGreedyPlot } from '../stage/plots/greedy.js'
import APP_CARDS from '../content/applications/greedy.js'
import { LABS } from '../content/labs.js'

const content = LABS['/greedy']
const STRATEGIES = [
  { value: 'finish', label: 'Finish', rule: '먼저 끝나는 순' },
  { value: 'start', label: 'Start', rule: '먼저 시작하는 순' },
  { value: 'shortest', label: 'Shortest', rule: '짧은 순' },
]

const stageRef = ref(null)
const count = ref(9)
const strategy = ref('finish')

const plot = createGreedyPlot(POINTS)
let shown = -1 // 그림에 반영한 판단 수
const page = useTraceLab(stageRef, {
  key: 'greedy', speed: 2, send: schedule, createLab: createGreedyLab,
  build(l) { const { seen } = l.view; shown = seen.length; plot.setPlan(l.plan); return plot.build(seen) },
  frame(dt, calm, l) {
    const { seen } = l.view
    if (seen.length !== shown) { shown = seen.length; page.patch(plot.build(seen)) }
    return 1.7
  },
  marks: (l) => l.view,
  ink: plot.ink,
  // 멈춘 상태에서 누르면 한 단계 나아간다. 응답이 없으면 받은 뒤에 나아간다
  stage: { mode: MODE.order, view: () => GREEDY_VIEW, wide: 2, press: () => { if (!page.lab.isPlaying()) page.runner.step() } },
})
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = page
const { dirty } = runner

function setCount(v) { count.value = v; lab.setCount(v) }
function setStrategy(v) { strategy.value = v; lab.setStrategy(v) }
function applyPreset(p) {
  setSpeed(p.speed)
  open(() => { count.value = p.tasks.length; lab.setTasks(p.tasks); setStrategy(p.strategy) })
  toTop()
}

/* ---- 글 ---- */
const rule = computed(() => STRATEGIES.find((s) => s.value === strategy.value).rule)
const reads = computed(() => {
  const { selected, optimal, phase, playing } = stat.value
  return [
    { k: '고른 수', v: String(selected), acc: true },
    { k: '최댓값', v: optimal === null ? '-' : String(optimal) },
    { k: '기준', v: rule.value },
    { k: '단계', v: { idle: '대기', done: '끝남' }[phase] || (playing ? '고르는 중' : '멈춤') },
  ]
})
const short = computed(() => stat.value.phase === 'done' && stat.value.selected < stat.value.optimal)
const status = computed(() => {
  const { selected, optimal, now, phase } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value) return '작업이나 전략이 바뀌었습니다. 일정 짜기를 누르면 다시 고릅니다'
  if (phase === 'idle') return '일정 짜기를 누르면 선택한 전략에 따라 겹치지 않는 작업을 고릅니다'
  if (phase === 'scan') return now?.accepted ? `t${now.idx} 작업을 골랐습니다` : now ? `t${now.idx} 작업은 마지막으로 고른 작업이 끝나기 전에 시작합니다` : '첫 작업부터 살펴봅니다'
  return short.value ? `${selected}개를 골랐습니다. 최댓값 ${optimal}개보다 적습니다` : `${selected}개를 골랐습니다. 고를 수 있는 최댓값입니다`
})
const tone = computed(() => (failed.value ? 'danger' : short.value && !slow.value && !dirty.value ? 'warn' : ''))
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" eq="s<sub>i</sub> ≥ f<sub>j</sub>" :domain="`작업 ${count}개, 시간 0 ~ 100`" hint="멈춘 상태에서 그림을 누르면 한 단계씩 진행합니다"
        :reads="reads" :status="status" :tone="tone" label="시간 축 위에 놓인 작업 막대와 고른 작업" />
      <StageBar more-label="작업 설정">
        <template #pick><SegControl :model-value="strategy" :options="STRATEGIES" label="고르는 기준" @update:model-value="setStrategy" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '일정 짜기' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="10"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #more>
          <RangeField inline :model-value="count" :min="4" :max="20" label="작업 수" :format="(v) => `${v}개`" @update:model-value="setCount" />
          <AppButton variant="plain" @click="open(lab.randomize)">새 작업</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
