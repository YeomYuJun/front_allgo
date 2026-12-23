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
import { run as runSegTree } from '../services/segTreeApi.js'
import { SEG_SIZE, createSegTreeLab } from '../lib/segTreeLab.js'
import { fitSegTree, paintSegTree } from '../stage/flat/segtree.js'
import APP_CARDS from '../content/applications/segtree.js'
import { LABS } from '../content/labs.js'

const content = LABS['/segment-tree']
const OPS = [
  { value: 'sum', label: '합', eq: 'node = left + right' },
  { value: 'min', label: '최솟값', eq: 'node = min(left, right)' },
  { value: 'max', label: '최댓값', eq: 'node = max(left, right)' },
]

const stageRef = ref(null)
const op = ref('sum')
const size = ref(8)

let at = null, hover = -1, cursor = -1, anchor = -1 // at 은 칸의 자리, anchor 는 구간을 끌기 시작한 칸
let grabbed = -1, swept = false // 누른 칸과, 다른 칸까지 끌었는지
const focused = () => document.activeElement === stageRef.value?.surface
const pick = (x, y) => (x === null || page.opening ? -1 : at?.at(x, y) ?? -1)
const leave = () => { hover = cursor = anchor = grabbed = -1; swept = false }

const page = useTraceLab(stageRef, {
  key: 'segtree', speed: 3, live: 160, replay: true, send: runSegTree, createLab: createSegTreeLab,
  marks: ({ view: { step, phase } }) => ({ step, phase }),
  paint(c, w, h) {
    const { view } = page.lab
    at = fitSegTree(w, h, window.devicePixelRatio || 1, view.values.length, view.nodes)
    paintSegTree(c, at, view, { hover, cursor: focused() ? cursor : -1 })
  },
  stage: {
    inkKey: () => [hover, focused() ? cursor : -1],
    down(x, y) { grabbed = pick(x, y); swept = false; cursor = -1 },
    // 누른 칸에서 다른 칸까지 끌면 그 사이가 묻는 구간이 된다
    drag(x) {
      if (grabbed < 0 || page.opening || !at) return
      const to = at.col(x)
      if (to === grabbed && !swept) return
      swept = true
      page.lab.setQuery(grabbed, to)
    },
    press(x, y) { const i = pick(x, y); if (i >= 0 && !swept) page.lab.bump(i) },
    up() { grabbed = -1; swept = false },
    hover(x, y) { hover = pick(x, y) },
    key(e) {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!move && e.code !== 'Space') return false
      // 같은 키를 쓰는 페이지 단축키(재생, 다음 단계)가 함께 눌리지 않게 한다
      e.stopPropagation()
      if (page.opening) return true
      hover = -1
      if (cursor < 0) { cursor = page.lab.view.range[0]; anchor = cursor; return true }
      if (!move) { if (!e.repeat) page.lab.bump(cursor); return true }
      cursor = Math.max(0, Math.min(size.value - 1, cursor + move))
      if (e.shiftKey) page.lab.setQuery(anchor, cursor)
      else anchor = cursor
      return true
    },
  },
})
const { lab, runner, stat, speed, slow, failed, ran, setSpeed, toTop } = page
const { dirty } = runner

// 배열이나 연산을 통째로 바꿀 때는 응답이 온 뒤에 그림을 한 번에 바꾼다
function open(change) { leave(); return page.open(change) }
function setOp(v) { op.value = v; open(() => lab.setOp(v)) }
function setSize(v) { size.value = v; open(() => lab.setSize(v)) }
function ask() { if (lab.view.action.kind !== 'query') lab.query(); runner.run() }
function applyPreset(p) {
  setSpeed(p.speed)
  op.value = p.op
  size.value = p.values.length
  open(() => { lab.setOp(p.op); lab.load(p.values, p.left, p.right) })
  toTop()
}

/* ---- 글 ---- */
const picked = computed(() => OPS.find((o) => o.value === op.value))
const span = (lo, hi) => (lo === hi ? `${lo + 1}번째 칸` : `${lo + 1}~${hi + 1}번째 칸`)
const range = computed(() => { void stat.value; return lab.view.range })
const domain = computed(() => `원소 ${size.value}개, 노드 ${stat.value.nodes || 0}개`)
const reads = computed(() => {
  const { visited, used, acc, result, kind, phase, playing } = stat.value
  const asks = kind === 'query', [lo, hi] = range.value
  return [
    { k: '방문한 노드', v: String(visited ?? 0), acc: true },
    { k: '배열로 훑으면', v: asks ? `${hi - lo + 1}칸` : '-' },
    { k: asks ? '질의 결과' : '뿌리의 값', v: phase === 'done' ? String(result) : asks && used ? String(acc) : '-' },
    { k: '단계', v: { idle: '대기', done: '끝남' }[phase] || (playing ? '진행 중' : '멈춤') },
  ]
})
function describe({ type, lo, hi, value }) {
  const where = `${span(lo, hi)}을 맡은 노드`
  if (type === 'inside') return `${where}는 구간에 완전히 포함되어 값을 그대로 씁니다. 지금까지 모은 값은 ${value}입니다`
  if (type === 'partial') return `${where}는 구간과 일부만 겹쳐 두 자식으로 내려갑니다`
  if (type === 'outside') return `${where}는 구간과 겹치지 않아 더 내려가지 않습니다`
  if (type === 'descend') return `${where}에서 바꿀 칸이 있는 쪽 자식으로 내려갑니다`
  if (type === 'set') return `${span(lo, hi)}의 잎에 새 값을 적습니다. 새 값은 ${value}입니다`
  if (type === 'pull') return `${where}를 두 자식의 값으로 다시 계산합니다`
  return lo === hi ? `${span(lo, hi)}의 값을 잎에 담습니다` : `${where}에 두 자식의 ${picked.value.label}을 담습니다`
}
const status = computed(() => {
  const { visited, used, result, kind, phase, now, playing } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value || phase === 'idle') return '질의 실행을 누르면 고른 구간의 값을 트리에서 구합니다'
  if (phase === 'done') {
    if (kind === 'query') return `${span(...range.value)}의 ${picked.value.label}은 ${result}입니다. 노드 ${visited}개를 방문해 ${used}개의 값을 썼습니다`
    if (kind === 'update') return `잎에서 뿌리까지 노드 ${visited}개만 고쳐 갱신을 마쳤습니다`
    return `노드 ${visited}개에 값을 담아 트리를 만들었습니다`
  }
  // 빠르게 재생할 때는 문장을 읽을 수 없어 단계 설명을 쓰지 않는다
  if (!now || (playing && speed.value > 6)) return { query: '구간을 덮는 노드를 찾고 있습니다', update: '바뀐 값을 뿌리까지 올리고 있습니다', build: '트리를 만들고 있습니다' }[kind]
  return describe(now)
})
const label = computed(() => `원소 ${size.value}개의 배열과 세그먼트 트리. 좌우 방향키로 칸을 옮기고 Shift와 함께 누르면 구간을 정합니다. Space로 고른 칸의 값을 올립니다`)
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" draws flat :eq="picked.eq" :domain="domain" hint="배열을 끌면 그 구간을 묻고, 칸을 누르면 값이 1 커집니다"
        :reads="reads" :status="status" :tone="failed ? 'danger' : ''" :label="label" />
      <StageBar more-label="배열 설정">
        <template #pick><SegControl :model-value="op" :options="OPS" label="연산" @update:model-value="setOp" /></template>
        <template #acts><AppButton @click="ask">{{ failed ? '다시 시도' : '질의 실행' }}</AppButton></template>
        <template #fields>
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="20"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
        </template>
        <template #more>
          <RangeField inline :model-value="size" :min="SEG_SIZE.min" :max="SEG_SIZE.max" label="배열 크기" :format="(v) => `${v}칸`" @update:model-value="setSize" />
          <AppButton variant="plain" @click="open(lab.randomize)">새 배열</AppButton>
          <AppButton variant="plain" @click="lab.build">만드는 과정 보기</AppButton>
        </template>
      </StageBar>
    </template>

    <template #explain>
      <LabExplain :text="content.explain" />
      <ApplicationCards :cards="APP_CARDS" @apply="applyPreset" />
    </template>
  </AlgorithmLayout>
</template>
