<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import SegControl from './ui/SegControl.vue'
import ToggleControl from './ui/ToggleControl.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { createFractalLab } from '../lib/fractalEscape.js'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { POINTS, stage, stageState } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { num } from '../stage/points.js'
import { FRACTAL_VIEW, fractalPoints } from '../stage/plots/fractal.js'
import APP_CARDS from '../content/applications/fractal.js'
import { LABS } from '../content/labs.js'

const content = LABS['/fractal']

const TYPES = [
  { value: 'mandelbrot', label: 'Mandelbrot' },
  { value: 'julia', label: 'Julia' },
  { value: 'burningship', label: 'Burning Ship' },
]
const EQS = { mandelbrot: 'z² + c', julia: 'z² + c', burningship: '(|x| + i|y|)² + c' }

const SCHEMES = [
  { value: 'lime', label: '라임' },
  { value: 'classic', label: '클래식' },
  { value: 'fire', label: '불꽃' },
  { value: 'ice', label: '얼음' },
  { value: 'mono', label: '흑백' },
  { value: 'ultra', label: '자외선' },
]

const RES = window.innerWidth < 860 ? 520 : 800 // 무대 폭에 맞춘 처음 해상도

const stageRef = ref(null)
const canvasRef = ref(null)

const type = ref('mandelbrot')
const maxIter = ref(120)
const baseRes = ref(RES)
const scheme = ref('lime')
const smooth = ref(true)
const axes = ref(false)
const autoQ = ref(true)
const jRe = ref(-0.745)
const jIm = ref(0.113)

const stat = ref(null)

/* ---- 무대: 점 그림이 자리를 잡으면 그 위로 2D 캔버스가 나타난다 ---- */
const ready = ref(false)
let waited = 0
function show() { if (!ready.value) { ready.value = true; lab.resume() } }
const plot = useLabStage(stageRef, {
  lab: 'fractal',
  mode: MODE.order,
  wide: 0.01,
  view: () => FRACTAL_VIEW,
  tick(dt) {
    waited += dt
    if (!ready.value && waited > 0.2 && stage.state.docked && stage.state.m >= 1) show()
    return 9
  },
  key: onStageKey,
  restore: () => drawPoints(false),
})
const drawPoints = (morph) => plot.redraw(fractalPoints(POINTS, { type: type.value, jRe: jRe.value, jIm: jIm.value, maxIter: maxIter.value }, lab.getView()), morph)

// 방향키로 옮기고 + 와 - 로 확대하고 축소한다
const PAN = { ArrowLeft: [-0.08, 0], ArrowRight: [0.08, 0], ArrowUp: [0, -0.08], ArrowDown: [0, 0.08] }
const ZOOM = { '+': 1 / 1.4, '=': 1 / 1.4, '-': 1.4 }
function onStageKey(e) {
  if (PAN[e.key]) lab.pan(...PAN[e.key])
  else if (ZOOM[e.key]) lab.zoom(ZOOM[e.key])
  else return false
  return true
}

/* ---- 주소로 화면 나누기: t(종류) c(색) it(반복) cx cy s(세로 폭) jr ji(Julia 의 c) ---- */
let lab = null
let urlTimer = null, noteTimer = null, fallback = null
const route = useRoute()
const router = useRouter()
const note = ref('')

function restoreFromUrl() {
  const q = route.query
  const read = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null }
  if (typeof q.t === 'string' && TYPES.some((t) => t.value === q.t)) { type.value = q.t; lab.setType(q.t) }
  if (typeof q.c === 'string' && SCHEMES.some((s) => s.value === q.c)) { scheme.value = q.c; lab.setScheme(q.c) }
  const it = read(q.it)
  if (it != null) { maxIter.value = Math.min(800, Math.max(50, Math.round(it))); lab.setIter(maxIter.value) }
  const jr = read(q.jr), ji = read(q.ji)
  if (jr != null || ji != null) {
    if (jr != null) jRe.value = Math.min(2, Math.max(-2, jr))
    if (ji != null) jIm.value = Math.min(2, Math.max(-2, ji))
    lab.setJulia(jRe.value, jIm.value)
  }
  const cx = read(q.cx), cy = read(q.cy), span = read(q.s)
  if (cx != null || cy != null || span != null) lab.setView(cx, cy, span)
}

function scheduleUrlSync() {
  clearTimeout(urlTimer)
  urlTimer = setTimeout(() => {
    if (!lab) return
    const v = lab.getView()
    const query = {
      t: type.value, c: scheme.value, it: String(maxIter.value),
      cx: v.cx.toPrecision(12), cy: v.cy.toPrecision(12), s: v.span.toPrecision(6),
    }
    if (isJulia.value) { query.jr = jRe.value.toFixed(3); query.ji = jIm.value.toFixed(3) }
    router.replace({ query }).catch(() => {})
  }, 400)
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(window.location.href)
    note.value = '주소를 복사했습니다'
  } catch (e) {
    console.error('clipboard copy failed:', e)
    note.value = '주소를 복사하지 못했습니다'
  }
  clearTimeout(noteTimer)
  noteTimer = setTimeout(() => { note.value = '' }, 2500)
}

onMounted(() => {
  lab = createFractalLab(canvasRef.value, {
    surface: stageRef.value.surface, baseRes: RES, scheme: scheme.value, paused: true,
    onStat: (s) => { stat.value = s; scheduleUrlSync() },
  })
  restoreFromUrl()
  if (!stageState.ok) { show(); return }
  drawPoints(true)
  // 점 그림이 자리를 잡지 못해도 캔버스는 보인다
  fallback = setTimeout(show, 3000)
})
onBeforeUnmount(() => { clearTimeout(urlTimer); clearTimeout(noteTimer); clearTimeout(fallback); lab?.dispose() })

/* ---- 조작 ---- */
function onType(v) { type.value = v; lab.setType(v) }
function onIter(v) { maxIter.value = v; lab.setIter(v) }
function onRes(v) { baseRes.value = v; lab.setRes(v) }
function onScheme(v) { scheme.value = v; lab.setScheme(v) }
function onJRe(v) { jRe.value = v; lab.setJulia(v, null) }
function onJIm(v) { jIm.value = v; lab.setJulia(null, v) }
function onSmooth(v) { smooth.value = v; lab.toggle('smooth', v) }
function onAxes(v) { axes.value = v; lab.toggle('axes', v) }
function onAutoQ(v) { autoQ.value = v; lab.toggle('autoQ', v) }

const isJulia = computed(() => type.value === 'julia')

function applyPreset(p) {
  onType(p.type)
  onScheme(p.scheme)
  onIter(p.maxIter)
  onRes(RES)
  onSmooth(p.smooth)
  onAxes(p.axes)
  onJRe(p.jRe)
  onJIm(p.jIm)
  if (p.view) lab.setView(p.view.cx, p.view.cy, p.view.span)
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

useLabHotkeys({ onReset: () => lab.reset() })

/* ---- 글 ---- */
const reads = computed(() => {
  if (!stat.value) return [{ k: '배율', v: '-', acc: true }, { k: '계산 시간', v: '-' }, { k: '반복', v: maxIter.value }]
  const z = stat.value.zoom
  return [
    { k: '배율', v: z < 1e6 ? `${z.toFixed(2)}배` : `${z.toExponential(2)}배`, acc: true },
    { k: '계산 시간', v: `${stat.value.ms}ms` },
    { k: '반복', v: stat.value.iter },
  ]
})
const domain = computed(() => {
  if (!stat.value) return ''
  const { x0, x1 } = stat.value, d = Math.max(2, Math.min(12, Math.ceil(-Math.log10(x1 - x0 || 1)) + 2))
  return `실수부 ${num(x0, d)} ~ ${num(x1, d)}`
})
const cFmt = (v) => num(v, 3)
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <div class="scene">
        <canvas ref="canvasRef" class="picture" :class="{ ready }" aria-hidden="true"></canvas>
        <StageSlot ref="stageRef" draws :eq="EQS[type]" :domain="domain" hint="끌면 이동하고, 휠로 확대하거나 축소합니다. 두 번 누르면 그 자리가 확대됩니다"
          :reads="reads" :status="note" label="프랙탈 그림. 방향키로 옮기고 더하기와 빼기 키로 확대하거나 축소합니다" />
      </div>
      <StageBar more-label="그리기 설정">
        <template #pick><SegControl :model-value="type" :options="TYPES" label="집합" scroll @update:model-value="onType" /></template>
        <template #acts>
          <AppButton variant="ghost" @click="lab.reset()">처음 위치</AppButton>
          <AppButton variant="ghost" @click="copyLink">주소 복사</AppButton>
        </template>
        <template #fields>
          <RangeField :model-value="maxIter" inline :min="50" :max="800" :step="10" label="반복" @update:model-value="onIter" />
          <template v-if="isJulia">
            <RangeField :model-value="jRe" inline :min="-2" :max="2" :step="0.001" label="실수부" :format="cFmt" @update:model-value="onJRe" />
            <RangeField :model-value="jIm" inline :min="-2" :max="2" :step="0.001" label="허수부" :format="cFmt" @update:model-value="onJIm" />
          </template>
        </template>
        <template #toggles>
          <ToggleControl :model-value="smooth" label="부드러운 색" @update:model-value="onSmooth" />
          <ToggleControl :model-value="axes" label="좌표축" @update:model-value="onAxes" />
          <ToggleControl :model-value="autoQ" label="자동 화질" @update:model-value="onAutoQ" />
        </template>
        <template #more>
          <RangeField :model-value="baseRes" inline :min="200" :max="1000" :step="20" label="해상도" @update:model-value="onRes" />
          <SegControl :model-value="scheme" :options="SCHEMES" label="색" @update:model-value="onScheme" />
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
.scene{position:relative;}
.picture{position:absolute;inset:0;width:100%;height:100%;border-radius:var(--r-panel) var(--r-panel) 0 0;opacity:0;transition:opacity .5s;}
.ready{opacity:1;}
/* 밝은 그림 위에서도 글이 읽히게 글 뒤에만 무대의 면을 깐다 */
.scene :deep(:is(.tl,.tr,.readout,.status:not(:empty))){padding:4px 12px;border-radius:var(--r-ctrl);background:rgba(12,22,24,.88);}
.scene :deep(.tl){left:12px;top:12px;}
.scene :deep(.tr){right:12px;top:12px;}
.scene :deep(.bottom){left:12px;right:12px;bottom:12px;}
.scene :deep(.surface){cursor:grab;}
.scene :deep(.surface:active){cursor:grabbing;}
/* WebGL2 가 없어도 2D 캔버스는 그린다 */
.scene :deep(.none){display:none;}
@media (prefers-reduced-motion:reduce){ .picture{transition:none;} }
</style>
