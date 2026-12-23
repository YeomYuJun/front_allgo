<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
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
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { build as fetchBuild, nearest as fetchNearest } from '../services/octreeApi.js'
import { boxesOf, createOctreeLab, planePick } from '../lib/octreeLab.js'
import { POINTS, stage } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { octreeInk, octreePoints, octreeProgress, octreeView, toStage } from '../stage/plots/octree.js'
import APP_CARDS from '../content/applications/octree.js'
import { LABS } from '../content/labs.js'

const content = LABS['/octree']
const KINDS = [
  { value: 'uniform', label: '고르게' },
  { value: 'clustered', label: '뭉치게' },
  { value: 'surface', label: '표면에만' },
]
// 좁은 화면은 무대 점이 절반이라 자료 점 하나에 쓰는 무대 점이 모자라지 않게 상한을 낮춘다
const COUNT_MAX = POINTS < 84000 ? 1000 : 2000
const MOVES = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

const stageRef = ref(null)
const distribution = ref('uniform')
const count = ref(400)
const capacity = ref(4)
const flat = ref(true)
const seed = ref(7)
const qx = ref(0.62)
const qy = ref(0.41)
const qz = ref(0.5)
const speed = ref(8)

const data = shallowRef(null) // 지금 그림의 응답과 그때의 값: { dims, points, nodes, boxes, flat, count, capacity }
const stat = ref({})
const slow = ref(false)
const failed = ref(false)

const lab = createOctreeLab({ onStat: (s) => { stat.value = s } })
lab.setSpeed(speed.value)

/* ---- 그림 ---- */
const sizeOf = () => stage.size()
const viewNow = () => octreeView(data.value ? data.value.flat : flat.value, ...sizeOf())
let drawnScale = 0

const plot = useLabStage(stageRef, {
  lab: 'octree',
  mode: MODE.order,
  // 평면에서는 끌기가 찾을 위치를 옮기고 입체에서는 회전한다. 포인터가 움직일 때마다 읽히므로 getter 로 둔다
  get orbit() { return !!data.value && !data.value.flat },
  // 평면의 크기는 octreeView 가 무대에 맞춰 정하므로 폭에 따라 다시 줄이지 않는다
  get wide() { return data.value && !data.value.flat ? 1.5 : 0.01 },
  view: viewNow,
  tick(dt, calm) {
    const d = data.value
    if (!d) return null
    // 평면의 점은 시점의 크기로 깊이를 정한다. 무대의 크기가 바뀌면 점을 다시 올린다
    if (d.flat && Math.abs(viewNow()[2] - drawnScale) > 1e-6) draw(false)
    // 점이 자리를 잡은 뒤에 재생한다
    if (stage.state.m >= 1 && stage.state.docked) lab.tick(dt, calm)
    const { phase, built } = lab.view
    return octreeProgress(built, d.points.length, phase !== 'build')
  },
  inkKey: () => { const { phase, built, step } = lab.view; return [lab.version, phase, Math.floor(built), Math.floor(step), shownQuery.value] },
  ink(c, pr) {
    const d = data.value
    if (!d || !lab.nodes) return
    octreeInk(c, pr, { ...d, scale: drawnScale, steps: lab.steps, query: shownQuery.value, view: lab.view }, sizeOf()[0])
  },
  down(x, y, pr) { pick(x, y, pr) },
  drag(x, y, pr) { pick(x, y, pr) },
  key(e) {
    const move = MOVES[e.key]
    if (!move) return false
    // 같은 키를 쓰는 페이지 단축키(다음 단계)가 함께 눌리지 않게 한다
    e.stopPropagation()
    if (!data.value?.flat) return false // 입체에서는 useLabStage 가 회전시킨다
    const by = e.shiftKey ? 0.05 : 0.01
    qx.value = clampQ(qx.value + move[0] * by)
    qy.value = clampQ(qy.value + move[1] * by)
    return true
  },
  restore: () => draw(false),
})

const clampQ = (v) => Number(Math.max(0, Math.min(1, v)).toFixed(3))
function pick(x, y, pr) {
  const d = data.value
  if (!d?.flat) return
  const [u, v] = planePick(pr(toStage([0, 0], 2, drawnScale)), pr(toStage([1, 1], 2, drawnScale)), x, y)
  qx.value = u
  qy.value = v
}
function draw(morph) {
  const d = data.value
  if (!d) return
  drawnScale = viewNow()[2]
  plot.redraw(octreePoints(POINTS, d.points, d.dims, drawnScale), morph)
}

/* ---- 응답 ---- */
// 겹침에 그리는 찾을 위치는 탐색 응답과 같은 때의 값이다. 응답이 오기 전의 값으로 구를 그리면 중심과 반지름이 어긋난다
const shownQuery = shallowRef([qx.value, qy.value, qz.value])
let busy = false, again = false, needTree = true, morphNext = false, thenNext = null, turnBack = false, timer = null, slowTimer = null, gone = false

// 한 번에 하나만 요청하고, 기다리는 동안 값이 또 바뀌면 끝난 뒤 마지막 값으로 한 번 더 요청한다
async function load() {
  clearTimeout(timer)
  if (busy) { again = true; return }
  busy = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  const withTree = needTree || !data.value, morph = morphNext, then = thenNext
  needTree = morphNext = false
  thenNext = null
  const dims = flat.value ? 2 : 3, at = [qx.value, qy.value, qz.value]
  const tree = { distribution: distribution.value, count: count.value, capacity: capacity.value, dims, seed: seed.value }
  try {
    const [built, found] = await Promise.all([
      withTree ? fetchBuild(tree, { quiet: true }) : null,
      fetchNearest({ ...tree, query: at.slice(0, dims) }, { quiet: true }),
    ])
    if (gone) return
    shownQuery.value = at
    if (withTree) {
      data.value = { dims, points: built.points, nodes: built.nodes, boxes: boxesOf(built.nodes, dims), flat: dims === 2, count: tree.count, capacity: tree.capacity }
      lab.setBuild(built)
      lab.setSearch(found)
      if (then === 'build') lab.showBuild()
      else if (then === 'find') lab.run()
      // 앞 그림은 돌려 본 각도에 둔 채 보내고 새 그림은 처음 각도에서 시작한다
      if (turnBack) plot.resetOrbit()
      turnBack = false
      draw(morph)
    } else lab.setSearch(found, true)
    failed.value = false
  } catch (e) {
    console.error('Octree request failed:', e)
    failed.value = true
    needTree = needTree || withTree
    morphNext = morphNext || morph
    thenNext = thenNext || then
  } finally {
    busy = false
    if (again && !gone) { again = false; load() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}

// 같은 순간에 바뀐 값들은 요청 하나로 묶는다
let queued = false
function loadTree(morph, then) {
  needTree = true
  morphNext = morphNext || morph
  thenNext = then || thenNext
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; if (!gone) load() })
}
function scheduleSearch() { clearTimeout(timer); timer = setTimeout(load, 130) }

// 사례를 적용하는 동안에는 값마다 따로 요청하지 않는다. applyPreset 이 한 번 요청한다
let applying = false
watch([distribution, seed], () => { if (!applying) loadTree(true) })
watch([count, capacity], () => { if (!applying) loadTree(false) })
watch(flat, () => { if (!applying) { turnBack = true; loadTree(true) } })
watch([qx, qy, qz], () => { if (!applying) scheduleSearch() })
watch(speed, (v) => lab.setSpeed(v))

// 들어오면 만드는 과정을 재생하고 이어서 찾는 과정을 재생한다
onMounted(() => loadTree(false, 'build'))
onBeforeUnmount(() => { gone = true; clearTimeout(timer); clearTimeout(slowTimer) })

/* ---- 실행 ---- */
function run() {
  if (failed.value) { load(); return }
  lab.run()
}
const toggle = () => (lab.isPlaying() ? lab.pause() : lab.play())
useLabHotkeys({ onPlayPause: toggle, onReset: lab.reset, onStepForward: lab.step })

function applyPreset(p) {
  applying = true
  distribution.value = p.distribution
  count.value = Math.min(p.count, COUNT_MAX)
  capacity.value = p.capacity
  flat.value = p.flat
  seed.value = p.seed
  ;[qx.value, qy.value, qz.value] = p.query
  speed.value = p.speed
  nextTick(() => { applying = false })
  turnBack = true
  loadTree(true, 'find')
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const isFlat = computed(() => (data.value ? data.value.flat : flat.value))
const domain = computed(() => {
  const d = data.value
  return `점 ${d ? d.points.length : count.value}개, 상자당 ${d ? d.capacity : capacity.value}개, ${isFlat.value ? '평면' : '입체'}`
})
const hint = computed(() => (isFlat.value ? '끌면 찾을 위치가 옮겨집니다' : '끌면 회전합니다. 깊이는 아래 슬라이더로 옮깁니다'))
const label = computed(() => (isFlat.value
  ? '점과 쿼드트리의 상자, 찾을 위치와 원. 방향키로 찾을 위치를 옮깁니다'
  : '점과 옥트리의 상자, 찾을 위치와 구. 방향키로 회전합니다'))
const found = computed(() => stat.value.phase === 'find' || stat.value.phase === 'done')
const reads = computed(() => [
  { k: '거리 계산', v: String(found.value ? stat.value.measured : 0), acc: true },
  { k: '전부 비교', v: String(stat.value.count || 0) },
  { k: '열어 본 상자', v: String(found.value ? stat.value.opened : 0) },
  { k: '트리 깊이', v: data.value ? String(stat.value.depth) : '-' },
])
const near = (v) => v.toFixed(3)
const status = computed(() => {
  const s = stat.value, d = data.value, now = s.now
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!d || s.phase === 'idle') return ''
  if (s.phase === 'build') return `점 ${s.built}개를 넣었습니다. 상자는 ${s.boxes}개입니다`
  if (s.phase === 'done') {
    if (s.truncated) return '단계가 많아 4,000번째까지만 재생합니다. 결과와 횟수는 끝까지 계산한 값입니다'
    return `가장 가까운 점까지의 거리는 ${near(s.distance)}입니다. 거리를 ${s.distanceCount}번 쟀습니다. 전부 비교하면 ${s.count}번입니다`
  }
  if (!now) return '가장 가까운 점 찾기를 누르면 찾을 위치가 든 상자부터 봅니다'
  if (now.type === 'open') return `깊이 ${d.boxes[now.node].depth}의 상자를 열어 가까운 쪽 상자부터 봅니다`
  if (now.type === 'scan') {
    return now.points.length
      ? `상자 안의 점 ${now.points.length}개와 거리를 쟀습니다. 지금까지 가장 가까운 거리는 ${near(now.radius)}입니다`
      : '빈 상자입니다'
  }
  return `상자 ${now.nodes.length}개는 반지름 ${near(now.radius)}의 ${d.flat ? '원' : '구'}과 겹치지 않아 열지 않습니다`
})
const tone = computed(() => (failed.value ? 'danger' : ''))
const countFmt = (v) => `${v}개`
const posFmt = (v) => v.toFixed(2)
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" :draws="isFlat" :eq="content.eq" :domain="domain" :hint="hint"
        :reads="reads" :status="status" :tone="tone" :label="label" />
      <StageBar more-label="점 설정">
        <template #pick><SegControl v-model="distribution" :options="KINDS" label="점의 분포" /></template>
        <template #acts><AppButton @click="run">{{ failed ? '다시 시도' : '가장 가까운 점 찾기' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="!!stat.playing" :speed="speed" :speed-min="1" :speed-max="60"
            @play="lab.play" @pause="lab.pause" @step="lab.step" @reset="lab.reset" @update:speed="speed = $event" />
          <RangeField v-if="!flat" v-model="qz" inline :min="0" :max="1" :step="0.01" label="깊이 z" :format="posFmt" />
        </template>
        <template #toggles>
          <ToggleControl v-model="flat" label="평면으로 보기" />
        </template>
        <template #more>
          <RangeField v-model="count" inline :min="50" :max="COUNT_MAX" :step="50" label="점 수" :format="countFmt" />
          <RangeField v-model="capacity" inline :min="1" :max="16" :step="1" label="상자당 점 수" :format="countFmt" />
          <RangeField v-model="qx" inline :min="0" :max="1" :step="0.01" label="찾을 위치 x" :format="posFmt" />
          <RangeField v-model="qy" inline :min="0" :max="1" :step="0.01" label="찾을 위치 y" :format="posFmt" />
          <AppButton variant="plain" @click="seed = Math.floor(Math.random() * 1e6)">새 점</AppButton>
          <AppButton variant="plain" @click="lab.showBuild">만드는 과정 보기</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
