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
import { searchGraph } from '../services/pathfindingApi.js'
import { createBellmanLab, MAX_EDGES, MAX_NODES, WEIGHT } from '../lib/bellmanLab.js'
import { createGraphEditor, nameOf } from '../lib/graphLab.js'
import { paintBellman } from '../stage/flat/bellman.js'
import APP_CARDS from '../content/applications/bellman.js'
import { LABS } from '../content/labs.js'

const content = LABS['/bellman-ford-floyd-warshall']
const ALGOS = [
  { value: 'bellman', label: 'Bellman-Ford', eq: 'd(v) = min(d(v), d(u) + w)' },
  { value: 'floyd', label: 'Floyd-Warshall', eq: 'd(i, j) = min(d(i, j), d(i, k) + d(k, j))' },
]
const TOOLS = [
  { value: 'move', label: '옮기기와 추가' },
  { value: 'link', label: '잇기' },
  { value: 'erase', label: '지우기' },
]
const SCENES = [
  { value: 'negative', label: '음수 간선' },
  { value: 'cycle', label: '음수 사이클' },
  { value: 'plain', label: '양수 간선만' },
]
const FAST = 5 // 재생 속도가 이보다 빠르면 단계마다 문장을 바꾸지 않는다

const stageRef = ref(null)
const algo = ref('bellman')
const tool = ref('move')
const picked = ref(null)

let at = null // 그래프의 자리. 그릴 때마다 바뀐다
const page = useTraceLab(stageRef, {
  key: 'bellman', speed: 4, live: 200, createLab: createBellmanLab, send: searchGraph,
  marks: (l) => [l.algo, l.step, l.phase],
  paint: (c, w, h) => { at = paintBellman(c, w, h, window.devicePixelRatio || 1, lab, editor.marks()) },
  stage: {
    inkKey: () => editor.marks(),
    down: (x, y) => editor.down(x, y),
    drag: (x, y) => editor.drag(x, y),
    up: () => editor.up(),
    hover: (x, y) => editor.hover(x, y),
    key: (e) => editor.key(e),
  },
})
const { lab, runner, stat, speed, slow, failed, ran, open, setSpeed, toTop } = page
const { dirty } = runner
const editor = createGraphEditor(lab.graph, { at: () => at, locked: () => page.opening, onPick: (p) => { picked.value = p } })

// 응답에 두 기록이 다 있어 다시 요청하지 않는다
function setAlgo(v) { algo.value = v; lab.setAlgo(v) }
function setTool(v) { tool.value = v; editor.setTool(v) }
function swap(change) { return open(() => { editor.clear(); change() }) }
function applyPreset(p) {
  setSpeed(p.speed)
  setAlgo(p.algo)
  swap(() => lab.loadScene(p.scene))
  toTop()
}

/* ---- 고른 간선 ---- */
// 가중치가 바뀌어도 graphLab 은 같은 객체를 돌려주므로 복사해 둔다. 그래야 값의 표시가 따라 바뀐다
const edge = computed(() => {
  void stat.value
  const e = picked.value?.edge ? lab.graph.edge(...picked.value.edge) : null
  return e ? { ...e } : null
})
const edgeName = computed(() => (edge.value ? `${nameOf(edge.value.u)}에서 ${nameOf(edge.value.v)} 가중치` : ''))

/* ---- 글 ---- */
const show = (v) => (v === null || v === undefined ? '∞' : String(v))
const eq = computed(() => ALGOS.find((a) => a.value === algo.value).eq)
const domain = computed(() => `노드 ${stat.value.n}개, 간선 ${stat.value.edges}개, 가중치 ${WEIGHT[0]}~${WEIGHT[1]}`)
const sources = computed(() => Array.from({ length: stat.value.n }, (_, i) => ({ value: i, label: nameOf(i) })))
const reads = computed(() => {
  const s = stat.value, idle = s.phase === 'idle'
  const first = s.algo === 'bellman'
    ? { k: '라운드', v: idle ? '-' : s.check ? '확인' : `${s.round} / ${s.rounds}`, acc: true }
    : { k: '경유 노드', v: idle || s.k < 0 ? '-' : `${nameOf(s.k)} (${s.k + 1} / ${s.n})`, acc: true }
  return [
    first,
    { k: '완화 횟수', v: String(s.relaxations) },
    { k: '갱신된 횟수', v: String(s.updates) },
    { k: '음수 사이클', v: s.negative === null ? '-' : s.negative ? '있음' : '없음' },
  ]
})

// 숫자 뒤의 조사. 끝자리를 읽은 소리의 받침으로 고른다(1, 7, 8 은 ㄹ 받침이라 '로')
const ro = (v) => (/[036]$/.test(String(v)) ? '으로' : '로')
function bellmanStep({ u, v, check, candidate, updated, before }) {
  const U = nameOf(u), V = nameOf(v)
  if (candidate === null) return `${U}에 아직 닿지 못해 ${U}에서 ${V}로 가는 간선은 거리를 고치지 못합니다`
  if (check) {
    return updated
      ? `확인 라운드에서도 ${U}에서 ${V}로 가는 간선이 거리를 ${before}에서 ${candidate}${ro(candidate)} 줄입니다`
      : `확인 라운드: ${U}에서 ${V}로 가는 간선은 거리를 줄이지 않습니다`
  }
  return updated
    ? `${U}를 거치면 ${candidate}입니다. ${V}의 거리를 ${show(before)}에서 ${candidate}${ro(candidate)} 고칩니다`
    : `${U}를 거치면 ${candidate}입니다. ${V}의 거리 ${show(before)}보다 작지 않아 그대로 둡니다`
}
function floydStep(s) {
  const K = nameOf(s.k)
  if (!s.now) return `${K}를 거쳐 가는 길이 더 짧은 쌍을 찾습니다`
  const { i, j, value, before } = s.now
  return `${nameOf(i)}에서 ${K}를 거쳐 ${nameOf(j)}로 가면 ${value}입니다. 지금 값 ${show(before)}보다 작아 고칩니다`
}
function bellmanEnd(s) {
  if (s.negative) return '노드 수보다 하나 적은 라운드를 돈 뒤에도 거리를 줄이는 간선이 있습니다. 음수 사이클이 있어 최단 거리가 정해지지 않습니다'
  if (s.wrong.length) {
    const list = s.wrong.map((x) => `${nameOf(x.v)} ${show(x.got)}`).join(', ')
    const right = s.wrong.map((x) => `${nameOf(x.v)} ${show(x.right)}`).join(', ')
    return `Dijkstra는 확정한 노드를 다시 고치지 않아 ${list}${ro(show(s.wrong.at(-1).got))} 답합니다. 최단 거리는 ${right}입니다`
  }
  return s.check
    ? `${s.rounds}라운드를 모두 돌았고 확인 라운드에서 거리를 줄이는 간선이 없습니다`
    : `${s.round}라운드에서 고칠 거리가 없어 끝났습니다`
}
const status = computed(() => {
  const s = stat.value
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!ran.value) return ''
  if (dirty.value) return '그래프가 바뀌었습니다. 최단 거리 계산을 누르면 다시 계산합니다'
  if (s.phase === 'idle') {
    return s.algo === 'bellman'
      ? `최단 거리 계산을 누르면 ${nameOf(s.source)}에서 시작해 모든 간선을 라운드마다 한 번씩 완화합니다`
      : '최단 거리 계산을 누르면 경유 노드를 하나씩 늘리며 모든 쌍의 거리를 고칩니다'
  }
  if (s.phase === 'done') {
    if (s.algo === 'bellman') return bellmanEnd(s)
    return s.negative
      ? '자기 자신까지의 거리가 음수인 노드가 있습니다. 음수 사이클이 있어 최단 거리가 정해지지 않습니다'
      : `모든 쌍의 거리를 구했습니다. 칸을 ${s.updates}번 고쳤습니다`
  }
  // 빠르게 재생할 때는 문장을 읽을 수 없어 단계 설명을 쓰지 않는다
  if (s.playing && speed.value > FAST) return s.algo === 'bellman' ? '간선을 완화하고 있습니다' : '거리 행렬을 고치고 있습니다'
  if (s.algo === 'floyd') return floydStep(s)
  return s.now ? bellmanStep(s.now) : ''
})
const tone = computed(() => (failed.value ? 'danger' : stat.value.negative && !slow.value ? 'warn' : ''))
const label = computed(() => `노드 ${stat.value.n}개의 방향 그래프와 거리 표. N으로 노드, E로 간선을 고릅니다. 방향키로 고른 노드를 옮기거나 고른 간선의 가중치를 바꿉니다. Enter로 노드를 더하고 C를 두 노드에서 한 번씩 눌러 잇습니다. Delete로 지웁니다`)
const hint = `빈 곳을 누르면 노드가 생깁니다. 노드 ${MAX_NODES}개, 간선 ${MAX_EDGES}개까지 만들 수 있습니다`
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="bf-slot" draws flat :eq="eq" :domain="domain" :hint="hint" :reads="reads" :status="status" :tone="tone" :label="label" />
      <StageBar more-label="그래프 설정">
        <template #pick><SegControl :model-value="algo" :options="ALGOS" label="알고리즘" @update:model-value="setAlgo" /></template>
        <template #acts><AppButton @click="runner.run">{{ failed ? '다시 시도' : '최단 거리 계산' }}</AppButton></template>
        <template #fields>
          <SegControl :model-value="tool" :options="TOOLS" label="끌 때 하는 일" scroll @update:model-value="setTool" />
          <Transport inline toggle :playing="stat.playing" :speed="speed" :speed-min="1" :speed-max="30"
            @play="runner.play" @pause="runner.pause" @step="runner.step" @reset="runner.reset" @update:speed="setSpeed" />
          <RangeField v-if="edge" inline :model-value="edge.w" :min="WEIGHT[0]" :max="WEIGHT[1]" :label="edgeName" @update:model-value="editor.setWeight" />
          <AppButton v-if="picked" variant="plain" @click="editor.removePicked">고른 것 지우기</AppButton>
        </template>
        <template #more>
          <SegControl :model-value="stat.source" :options="sources" label="시작 노드" scroll @update:model-value="lab.setSource" />
          <AppButton v-for="s in SCENES" :key="s.value" variant="plain" @click="swap(() => lab.loadScene(s.value))">{{ s.label }}</AppButton>
          <AppButton variant="plain" @click="swap(lab.randomGraph)">새 그래프</AppButton>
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
/* 좁은 화면에서는 그래프와 표를 위아래로 놓으므로 무대를 높인다 */
@media (max-width:860px){ .slot.bf-slot{height:78dvh;min-height:560px;} }
</style>
