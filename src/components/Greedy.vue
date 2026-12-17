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
import { MOST, createGreedyLab } from '../lib/greedyLab.js'
import { fitLanes, paintGreedy, pickTask } from '../stage/flat/greedy.js'
import APP_CARDS from '../content/applications/greedy.js'
import { LABS } from '../content/labs.js'

const content = LABS['/greedy']
const STRATEGIES = [
  { value: 'finish', label: 'Finish', rule: '먼저 끝나는 순' },
  { value: 'start', label: 'Start', rule: '먼저 시작하는 순' },
  { value: 'shortest', label: 'Shortest', rule: '짧은 순' },
]

const stageRef = ref(null)
const strategy = ref('finish')
const picked = ref(-1) // 고른 작업의 번호
const full = ref(false) // 작업을 더 만들 수 없는데 빈 자리를 눌렀다

const NEW = 12 // 새 작업의 길이
let at = null, over = null, grab = null // 막대의 자리, 가리킨 것, 끌고 있는 것
const row = new Map() // 작업의 key -> 지금 놓인 줄

const page = useTraceLab(stageRef, {
  key: 'greedy', speed: 2, live: 130, send: schedule, createLab: createGreedyLab,
  // 줄의 순서가 바뀌면 막대가 새 줄로 옮겨 간다
  frame(dt, calm, l) {
    const { tasks, lanes } = l.plan, k = calm ? 1 : 1 - Math.exp(-dt * 12)
    lanes.forEach((i, r) => { const { key } = tasks[i], d = r - (row.get(key) ?? r); row.set(key, Math.abs(d) < 0.01 ? r : r - d * (1 - k)) })
  },
  marks: (l) => ({ ...l.view, picked: picked.value, over: grab ? -1 : over?.i ?? -1, rows: l.plan.tasks.map((t) => row.get(t.key) ?? 0) }),
  paint(c, w, h, marks) {
    const { tasks } = page.lab.plan
    at = fitLanes(tasks.length, w, h, window.devicePixelRatio || 1)
    paintGreedy(c, at, { tasks, ...marks })
  },
  stage: {
    down(x, y) {
      if (page.opening || !at) return
      const { lab } = page, { tasks } = lab.plan
      let hit = pickTask(at, x, y, lab.plan)
      full.value = false
      lab.hold(true)
      if (!hit) {
        const i = lab.add(at.time(x), NEW, at.row(y))
        full.value = i < 0
        if (i >= 0) hit = { i, part: 'new' }
      }
      picked.value = hit ? hit.i : -1
      grab = hit && { ...hit, x, far: false, s: tasks[hit.i].s, e: tasks[hit.i].e }
      point(hit)
    },
    drag(x) {
      if (!grab) return
      // 누르기만 한 것과 끈 것을 가른다
      grab.far ||= Math.abs(x - grab.x) > 4
      if (!grab.far) return
      const by = at.time(x) - at.time(grab.x), { lab } = page
      if (grab.part === 'm') lab.move(grab.i, grab.s + by)
      else if (grab.part === 'new') lab.resize(grab.i, 'e', at.time(x))
      else lab.resize(grab.i, grab.part, grab[grab.part] + by)
    },
    up() { grab = null; page.lab.hold(false) },
    hover(x, y) {
      if (grab) return
      over = x === null || page.opening || !at ? null : pickTask(at, x, y, page.lab.plan)
      point(over)
    },
    key: onKey,
  },
})
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = page
const { dirty } = runner

/* 손 모양으로 할 수 있는 일을 알린다 */
function point(hit) { stageRef.value.surface.style.cursor = !hit ? 'copy' : hit.part !== 'm' ? 'ew-resize' : grab ? 'grabbing' : 'grab' }

// 위아래로 고르고, 좌우로 옮기고, Shift 와 좌우로 길이를 바꾼다. Enter 로 만들고 Delete 로 지운다
const KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Delete', 'Backspace', 'Escape']
function onKey(e) {
  if (!KEYS.includes(e.key)) return false
  // 같은 키를 쓰는 페이지 단축키(다음 단계)가 함께 눌리지 않게 한다
  e.stopPropagation()
  if (page.opening) return true
  const { tasks, lanes } = lab.plan, i = picked.value, r = lanes.indexOf(i), by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  full.value = false
  if (e.key === 'Escape') picked.value = -1
  else if (e.key === 'Enter') { const made = lab.add(i < 0 ? 0 : tasks[i].e, NEW, r + 1); full.value = made < 0; if (made >= 0) picked.value = made }
  else if (e.key === 'Delete' || e.key === 'Backspace') removePicked()
  else if (by && i >= 0) { if (e.shiftKey) lab.resize(i, 'e', tasks[i].e + by); else lab.move(i, tasks[i].s + by) }
  else picked.value = lanes[i < 0 ? 0 : Math.max(0, Math.min(lanes.length - 1, r + (e.key === 'ArrowUp' ? -1 : 1)))]
  return true
}
function removePicked() { if (picked.value >= 0 && stat.value.count > 1) { lab.remove(picked.value); picked.value = -1; over = null } }

function setCount(v) { picked.value = -1; lab.setCount(v) }
function setStrategy(v) { strategy.value = v; lab.setStrategy(v) }
function renew() { picked.value = -1; open(lab.randomize) }
function applyPreset(p) {
  setSpeed(p.speed)
  picked.value = -1
  open(() => { lab.setTasks(p.tasks); setStrategy(p.strategy) })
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
  if (full.value) return `작업은 ${MOST}개까지 만들 수 있습니다`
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
      <StageSlot ref="stageRef" draws flat eq="s<sub>i</sub> ≥ f<sub>j</sub>" :domain="`작업 ${stat.count}개, 시간 0 ~ 100`" hint="막대를 끌면 시간이 옮겨지고, 양 끝을 끌면 길이가 바뀝니다. 빈 자리를 누르면 작업이 생깁니다"
        :reads="reads" :status="status" :tone="tone" label="시간 축 위에 놓인 작업 막대. 위아래 방향키로 작업을 고르고, 좌우로 옮기고, Shift와 좌우로 길이를 바꿉니다. Enter로 작업을 만들고 Delete로 지웁니다" />
      <StageBar more-label="작업 설정">
        <template #pick><SegControl :model-value="strategy" :options="STRATEGIES" label="고르는 기준" @update:model-value="setStrategy" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '일정 짜기' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="10"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
          <AppButton variant="plain" :disabled="picked < 0 || stat.count < 2" @click="removePicked">고른 작업 지우기</AppButton>
        </template>
        <template #more>
          <RangeField inline :model-value="stat.count" :min="1" :max="MOST" label="작업 수" :format="(v) => `${v}개`" @update:model-value="setCount" />
          <AppButton variant="plain" @click="renew">새 작업</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
