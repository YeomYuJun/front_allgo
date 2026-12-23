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
import { useTraceLab } from '../composables/useTraceLab.js'
import { runMst } from '../services/mstApi.js'
import { createGraphEditor, nameOf } from '../lib/graphLab.js'
import { MOST_EDGES, MOST_NODES, createMstLab, layoutForest } from '../lib/mstLab.js'
import { paintMst } from '../stage/flat/mst.js'
import APP_CARDS from '../content/applications/mst.js'
import { LABS } from '../content/labs.js'

const content = LABS['/kruskal-prim']
const ALGOS = [
  { value: 'kruskal', label: 'Kruskal' },
  { value: 'prim', label: 'Prim' },
]
const TOOLS = [
  { value: 'move', label: '옮기기' },
  { value: 'link', label: '잇기' },
  { value: 'erase', label: '지우기' },
]
const EQ = { kruskal: content.eq, prim: 'min w(u, v), u ∈ T, v ∉ T' }

const stageRef = ref(null)
const algo = ref('kruskal')
const tool = ref('move')
const compress = ref(true)
const picked = ref(null) // 고른 노드나 간선
const full = ref(false) // 더 만들 수 없는데 만들려고 했다

let at = null // 그래프의 자리
let spots = [] // 포레스트의 노드마다 지금 놓인 [가로, 깊이]

const page = useTraceLab(stageRef, {
  key: 'mst', speed: 2, live: 130, send: runMst, createLab: createMstLab,
  // 트리가 합쳐지면 노드가 새 자리로 옮겨 간다
  frame(dt, calm, l) {
    const target = layoutForest(l.view().parent).at, k = calm ? 1 : 1 - Math.exp(-dt * 10)
    spots = target.map(([x, d], i) => {
      const p = target.length === spots.length ? spots[i] : null
      if (!p) return [x, d]
      const nx = p[0] + (x - p[0]) * k, nd = p[1] + (d - p[1]) * k
      return Math.abs(x - nx) < 0.002 && Math.abs(d - nd) < 0.01 ? [x, d] : [nx, nd]
    })
  },
  marks: (l) => ({ ...l.key, edit: editor.marks(), spots }),
  paint(c, w, h, marks) { at = paintMst(c, w, h, page.lab, marks || {}) },
  stage: {
    down(x, y) { editor.down(x, y); full.value = editor.full },
    drag: (x, y) => editor.drag(x, y),
    up() { editor.up(); full.value = editor.full },
    hover: (x, y) => editor.hover(x, y),
    key(e) { const used = editor.key(e); full.value = editor.full; return used },
  },
})
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = page
const { dirty } = runner
const editor = createGraphEditor(lab.graph, {
  at: () => at,
  locked: () => page.opening,
  onPick: (p) => { picked.value = p },
})

// 응답에 두 기록이 다 있어 다시 요청하지 않는다
function setAlgo(v) { algo.value = v; lab.setAlgo(v) }
function setTool(v) { tool.value = v; editor.setTool(v) }
function setCompress(v) { compress.value = v; lab.setCompress(v) }
function swap(change) { editor.clear(); full.value = false; return open(change) }
function applyPreset(p) {
  setSpeed(p.speed)
  setAlgo(p.algo)
  compress.value = p.compress
  swap(() => { lab.setCompress(p.compress); lab.loadScene(p.scene) })
  toTop()
}

/* 고른 간선의 가중치. 간선을 고르지 않았으면 null */
const weight = computed(() => {
  void stat.value
  const e = picked.value?.edge && lab.graph.edge(...picked.value.edge)
  return e ? e.w : null
})
const pickedName = computed(() => (picked.value?.edge ? picked.value.edge.map(nameOf).join(' - ') : ''))

/* ---- 글 ---- */
const edgeName = (e) => (e ? `${nameOf(e.u)} - ${nameOf(e.v)}` : '')
const forest = computed(() => stat.value.phase === 'done' && stat.value.components > 1)
const reads = computed(() => {
  const { accepted, rejected, total, height } = stat.value
  return [
    { k: '채택한 간선', v: String(accepted ?? 0), acc: true },
    { k: '기각한 간선', v: rejected === null || rejected === undefined ? '-' : String(rejected) },
    { k: '가중치 합', v: String(total ?? 0) },
    { k: '포레스트 최대 높이', v: height === null || height === undefined ? '-' : String(height) },
  ]
})
const status = computed(() => {
  const { phase, now, accepted, total, components } = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (full.value) return `노드는 ${MOST_NODES}개, 간선은 ${MOST_EDGES}개까지 만들 수 있습니다`
  if (dirty.value) return '그래프가 바뀌었습니다. 트리 만들기를 누르면 다시 고릅니다'
  if (phase === 'idle' || !now) {
    return algo.value === 'kruskal'
      ? '트리 만들기를 누르면 가벼운 간선부터 하나씩 살펴봅니다'
      : `트리 만들기를 누르면 ${nameOf(stat.value.start)}에서 시작해 가장 가벼운 간선을 따라 넓혀 갑니다`
  }
  if (phase === 'done') {
    return forest.value
      ? `그래프가 ${components}덩어리로 나뉘어 있어 덩어리마다 트리를 만들었습니다. 가중치 합은 ${total}입니다`
      : `간선 ${accepted}개로 모든 노드를 이었습니다. 가중치 합은 ${total}입니다`
  }
  if (now.stage === 'find') {
    const { u, v, w } = now.edge || {}
    return now.edge ? `가중치 ${w}인 ${edgeName(now.edge)}: ${nameOf(u)}의 대표는 ${nameOf(now.a)}, ${nameOf(v)}의 대표는 ${nameOf(now.b)}입니다` : ''
  }
  if (now.stage === 'decide') {
    return now.accepted
      ? `${edgeName(now.edge)}는 두 대표가 달라 채택하고 두 트리를 합쳤습니다`
      : `${edgeName(now.edge)}는 두 대표가 같아 사이클이 생기므로 기각했습니다`
  }
  return now.edge
    ? `트리에서 나가는 간선 ${now.candidates}개 중 가장 가벼운 ${edgeName(now.edge)}(${now.edge.w})를 골랐습니다`
    : `${nameOf(now.node)}에서 새 트리를 시작합니다`
})
const tone = computed(() => (failed.value ? 'danger' : forest.value && !slow.value && !dirty.value ? 'warn' : ''))
const countFmt = (v) => `${v}개`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="mst-slot" draws flat :eq="EQ[algo]" :domain="`노드 ${stat.nodes}개, 간선 ${stat.edges}개`"
        hint="빈 곳을 누르면 노드가 생기고, 간선을 누르면 가중치를 바꿀 수 있습니다" :reads="reads" :status="status" :tone="tone"
        label="가중치 그래프와 Union-Find 포레스트. N으로 노드를, E로 간선을 고릅니다. 방향키로 고른 노드를 옮기거나 간선의 가중치를 바꾸고, Enter로 노드를 만들고, C를 두 노드에서 한 번씩 눌러 잇고, Delete로 지웁니다" />
      <StageBar more-label="그래프 설정">
        <template #pick><SegControl :model-value="algo" :options="ALGOS" label="알고리즘" @update:model-value="setAlgo" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '트리 만들기' }}</AppButton></template>
        <template #fields>
          <SegControl :model-value="tool" :options="TOOLS" label="끌 때 하는 일" scroll @update:model-value="setTool" />
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="10"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
          <RangeField v-if="weight !== null" inline :model-value="weight" :min="lab.graph.weightMin" :max="lab.graph.weightMax"
            :label="`${pickedName} 가중치`" @update:model-value="editor.setWeight" />
        </template>
        <template #toggles>
          <ToggleControl :model-value="compress" label="경로 압축" @update:model-value="setCompress" />
        </template>
        <template #more>
          <AppButton variant="plain" @click="swap(() => lab.loadScene('roads'))">도로망</AppButton>
          <AppButton variant="plain" @click="swap(() => lab.loadScene('deep'))">긴 경로</AppButton>
          <AppButton variant="plain" @click="swap(() => lab.loadScene('islands'))">두 덩어리</AppButton>
          <AppButton variant="plain" @click="swap(lab.randomScene)">새 그래프</AppButton>
          <RangeField inline :model-value="stat.nodes" :min="4" :max="MOST_NODES" label="노드 수" :format="countFmt"
            @update:model-value="(v) => swap(() => lab.setCount(v))" />
          <RangeField inline :model-value="stat.start" :min="0" :max="Math.max(1, stat.nodes - 1)" label="Prim 시작 노드" :format="nameOf"
            @update:model-value="lab.setStart" />
          <AppButton variant="plain" :disabled="!picked" @click="editor.removePicked">고른 것 지우기</AppButton>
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
/* 좁은 화면에서는 그래프와 포레스트를 위아래로 놓으므로 무대를 높인다 */
@media (max-width:860px){ .slot.mst-slot{height:78dvh;min-height:560px;} }
</style>
