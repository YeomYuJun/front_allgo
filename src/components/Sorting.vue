<script setup>
import { computed, nextTick, ref, watch } from 'vue'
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
import { run as runSort } from '../services/sortApi.js'
import { createSortLab } from '../lib/sortLab.js'
import { paintSort } from '../stage/flat/sorting.js'
import APP_CARDS from '../content/applications/sorting.js'
import { LABS } from '../content/labs.js'

const content = LABS['/sorting']
const ALGOS = [
  { value: 'bubble', label: 'Bubble', eq: 'O(n<sup>2</sup>)' },
  { value: 'merge', label: 'Merge', eq: 'O(n log n)' },
  { value: 'quick', label: 'Quick', eq: 'O(n log n)', note: ', 평균 복잡도' },
]
const PRESETS = [
  { value: 'random', label: 'Random' },
  { value: 'nearly', label: 'Nearly sorted' },
  { value: 'reversed', label: 'Reversed' },
  { value: 'few', label: 'Few unique' },
]

const stageRef = ref(null)
const algorithm = ref('bubble')
const preset = ref('random')
const size = ref(12)

function generate() {
  const n = size.value
  let v = Array.from({ length: n }, (_, i) => i + 1)
  if (preset.value === 'random') {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = v[i]; v[i] = v[j]; v[j] = t }
  } else if (preset.value === 'nearly') {
    for (let k = 0; k < Math.max(1, Math.floor(n / 8)); k++) {
      const i = Math.floor(Math.random() * (n - 1)); const t = v[i]; v[i] = v[i + 1]; v[i + 1] = t
    }
  } else if (preset.value === 'reversed') {
    v.reverse()
  } else {
    const pool = [2, 5, 8, 11, 14]
    v = Array.from({ length: n }, () => pool[Math.floor(Math.random() * pool.length)])
  }
  return v
}

let step = 0, moved = 1 // 그린 단계와, 그 단계에서 막대가 움직인 만큼
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = useTraceLab(stageRef, {
  key: 'sorting', speed: 4, live: 160, replay: true, send: runSort,
  createLab(on) { const l = createSortLab(on); l.setData(generate()); return l },
  // 막대는 한 단계에 주어진 시간의 앞쪽 60% 안에 움직임을 마친다
  frame(dt, calm, l) {
    if (l.view.step !== step) { step = l.view.step; moved = 0 }
    moved = calm ? 1 : Math.min(1, moved + dt / Math.min(0.24, 0.6 / speed.value))
  },
  marks: ({ view: { step, phase } }) => ({ step, phase, moved }),
  paint: (c, w, h) => paintSort(c, w, h, window.devicePixelRatio || 1, lab.view, moved),
})
const { dirty } = runner

// 값이나 정렬을 바꾸면 잠시 뒤 스스로 다시 실행한다
const reseed = () => lab.setData(generate())
watch([size, preset], reseed)
watch(algorithm, lab.setAlgorithm)

async function applyPreset(p) {
  setSpeed(p.speed)
  algorithm.value = p.algorithm
  preset.value = p.preset
  size.value = p.size
  toTop()
  await nextTick()
  open(reseed)
}

/* ---- 글 ---- */
const algo = computed(() => ALGOS.find((a) => a.value === algorithm.value))
const domain = computed(() => `원소 ${size.value}개${algo.value.note || ''}`)
const reads = computed(() => {
  const s = stat.value
  return [
    { k: '비교', v: String(s.comparisons), acc: true },
    { k: '교환과 쓰기', v: String(s.swaps + s.writes) },
    { k: '진행', v: s.total ? `${s.progress} / ${s.total}` : '-' },
    { k: '단계', v: { idle: '대기', done: '끝남' }[s.phase] || (s.playing ? '정렬 중' : '멈춤') },
  ]
})
// 쓰기는 병합 정렬에서만 나온다
function describe({ type, a, b }) {
  if (type === 'compare') return `${a + 1}번째 값과 ${b + 1}번째 값을 비교합니다`
  if (type === 'swap') return `${a + 1}번째 값과 ${b + 1}번째 값을 바꿉니다`
  if (type === 'write') return `${a + 1}번째 자리에 합친 값을 씁니다`
  if (type === 'pivot') return `${a + 1}번째 값을 피벗으로 정합니다`
  return `${a + 1}번째 값의 자리가 정해졌습니다`
}
const status = computed(() => {
  const s = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value || s.phase === 'idle') return '정렬 실행을 누르면 정렬 과정을 한 단계씩 재생합니다'
  if (s.phase === 'done') return `비교 ${s.comparisons}번, ${s.writes ? `쓰기 ${s.writes}` : `교환 ${s.swaps}`}번으로 정렬을 마쳤습니다`
  // 빠르게 재생할 때는 문장을 읽을 수 없어 단계 설명을 쓰지 않는다
  return !s.now || (s.playing && speed.value > 5) ? '정렬하고 있습니다' : describe(s.now)
})
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" flat :eq="algo.eq" :domain="domain" hint="정렬이나 데이터를 바꾸면 자동으로 다시 실행됩니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" :label="`${algo.label} 정렬의 값 막대 ${size}개`" />
      <StageBar more-label="데이터 설정">
        <template #pick><SegControl v-model="algorithm" :options="ALGOS" label="정렬" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '정렬 실행' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="120"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #more>
          <SegControl v-model="preset" :options="PRESETS" label="데이터" />
          <RangeField v-model="size" inline :min="8" :max="96" :step="4" label="원소" :format="(v) => `${v}개`" />
          <AppButton variant="plain" @click="open(reseed)">섞기</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explains[algorithm]" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
