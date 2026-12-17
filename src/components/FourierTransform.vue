<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import AppButton from './ui/AppButton.vue'
import ApplicationCards from './ui/ApplicationCards.vue'
import LabExplain from './ui/LabExplain.vue'
import RangeField from './ui/RangeField.vue'
import ToggleControl from './ui/ToggleControl.vue'
import StageBar from './stage/StageBar.vue'
import StageSlot from './stage/StageSlot.vue'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { useLabStage } from '../composables/useLabStage.js'
import { transform } from '../services/fourierApi.js'
import { FMAX, FMIN, MAX_COMPS, SWEEP, addComp, centerOfMass, firstComps, readSpectrum, sampleSignal } from '../lib/fourierLab.js'
import { POINTS, stage } from '../stage/stage.js'
import { MODE } from '../stage/shaders.js'
import { createTransformPlot } from '../stage/plots/fouriertransform.js'
import APP_CARDS from '../content/applications/fouriertransform.js'
import { LABS } from '../content/labs.js'

const content = LABS['/fourier-transform']
const TRACE = 5.2, REST = 1.6 // 신호를 처음부터 끝까지 따라가는 시간과 다 켜진 채로 두는 시간(초)

const stageRef = ref(null)
const comps = ref(firstComps())
const windF = ref(3)
const pathOn = ref(true)
const comOn = ref(true)
const sweeping = ref(false)
const spectrum = shallowRef(null)
const slow = ref(false)
const failed = ref(false)

const com = computed(() => centerOfMass(comps.value, windF.value))
const dist = computed(() => Math.hypot(...com.value))

/* ---- 그림 ---- */
const picture = createTransformPlot(POINTS)
picture.setSignal(comps.value)
let fontOn = false, clockAt = TRACE, dirty = false, morphNext = true
const traced = () => Math.min(1, clockAt / TRACE)

const plot = useLabStage(stageRef, {
  lab: 'fouriertransform',
  mode: MODE.order,
  get wide() { return picture.wide },
  view: () => [0, 0.02, 1, 0, 0, 1],
  tick(dt, calm) {
    if (fit()) draw(false)
    if (sweeping.value) {
      windF.value = Math.min(FMAX, windF.value + (FMAX - FMIN) * dt / SWEEP)
      if (windF.value >= FMAX) sweeping.value = false
    }
    if (dirty) { dirty = false; plot.patch(picture.live(windF.value, pathOn.value)) }
    // 훑는 동안에는 곡선 전체를 켜 두고 모양이 바뀌는 것을 보인다
    if (calm || sweeping.value) clockAt = TRACE
    else clockAt = (clockAt + dt) % (TRACE + REST)
    return calm || sweeping.value ? 1.7 : clockAt / TRACE
  },
  inkKey: () => [fontOn, windF.value, comOn.value, pathOn.value],
  ink(c, pr) {
    picture.ink(c, pr, { f: windF.value, t: traced(), path: pathOn.value, com: com.value })
    if (comOn.value) picture.inkCom(c, pr, com.value)
  },
  restore: () => draw(false),
})
const fit = () => stage.state.docked && picture.fit(...stage.size(), window.devicePixelRatio)
function draw(morph) { dirty = false; plot.redraw(picture.build(windF.value, pathOn.value), morph) }

/* ---- 응답 ---- */
let busy = false, again = false, editTimer = null, slowTimer = null, gone = false

// 한 번에 하나만 요청하고, 기다리는 동안 값이 또 바뀌면 끝난 뒤 마지막 값으로 한 번 더 요청한다
async function load() {
  clearTimeout(editTimer)
  if (busy) { again = true; return }
  busy = true
  if (!slowTimer) slowTimer = setTimeout(() => { slow.value = true }, 400)
  try {
    const r = await transform(sampleSignal(comps.value), { quiet: true })
    if (gone) return
    spectrum.value = readSpectrum(r)
    picture.setSpectrum(spectrum.value)
    failed.value = false
    draw(morphNext)
    morphNext = false
  } catch (e) {
    console.error('Fourier transform failed:', e)
    failed.value = true
    sweeping.value = false
  } finally {
    busy = false
    if (again && !gone) { again = false; load() } else { clearTimeout(slowTimer); slowTimer = null; slow.value = false }
  }
}
// 감긴 곡선과 신호는 바로 바꾸고, 스펙트럼은 손을 멈춘 뒤에 요청한다
watch(comps, (list) => {
  picture.setSignal(list)
  dirty = true
  clearTimeout(editTimer)
  editTimer = setTimeout(load, 150)
})
watch([windF, pathOn], () => { dirty = true })

onMounted(() => {
  load()
  // 겹친 글자의 글꼴이 늦게 오면 다시 그린다
  document.fonts?.load('500 14px Pretendard', '무게중심 (배 확대) 초 Hz').then(() => { fontOn = true })
})
onBeforeUnmount(() => { gone = true; clearTimeout(editTimer); clearTimeout(slowTimer) })

/* ---- 조작 ---- */
const edit = (i, part) => { comps.value = comps.value.map((c, k) => (k === i ? { ...c, ...part } : c)) }
const remove = (i) => { if (comps.value.length > 1) comps.value = comps.value.filter((_, k) => k !== i) }
function setWind(v) { sweeping.value = false; windF.value = v }
function reset() { comps.value = firstComps(); setWind(3) }

const runLabel = computed(() => (failed.value ? '다시 시도' : sweeping.value ? '멈춤' : '주파수 훑기'))
function sweep() {
  // 움직임 줄이기에서는 훑은 결과인 가장 큰 봉우리로 바로 간다
  if (plot.calm) { windF.value = spectrum.value?.main ?? FMAX; return }
  windF.value = FMIN
  sweeping.value = true
}
function run() {
  if (failed.value) { load(); return }
  if (sweeping.value) sweeping.value = false
  else sweep()
}
useLabHotkeys({ onPlayPause: run, onReset: reset })

function applyPreset(p) {
  morphNext = true
  comps.value = p.comps.map((c) => ({ ...c }))
  setWind(p.windF)
  pathOn.value = p.path
  comOn.value = p.com
  if (p.sweep) sweep()
  window.scrollTo({ top: 0, behavior: plot.calm ? 'auto' : 'smooth' })
}

/* ---- 글 ---- */
const hz = (v) => `${v.toFixed(1)} Hz`
const reads = computed(() => [
  { k: '감는 주파수', v: `${windF.value.toFixed(2)} Hz`, acc: true },
  { k: '봉우리', v: spectrum.value?.peaks.length ? `${spectrum.value.peaks.map((p) => p.toFixed(1)).join(', ')} Hz` : '-' },
  { k: '무게중심 크기', v: spectrum.value ? (dist.value / spectrum.value.top).toFixed(3) : '-' },
])
const status = computed(() => {
  if (failed.value) return '서버에서 결과를 받지 못했습니다'
  if (slow.value) return '계산하고 있습니다'
  if (!spectrum.value) return ''
  if (sweeping.value) return `훑는 중: ${hz(windF.value)}`
  const same = comps.value.find((c) => Math.abs(c.f - windF.value) < 0.05)
  if (same !== undefined) return `신호에 ${hz(same.f)} 성분이 있어 무게중심이 원점에서 벗어납니다`
  if (2 * dist.value / spectrum.value.top < 0.1) return '감는 주파수와 같은 성분이 없어 무게중심이 원점 가까이에 있습니다'
  return '감는 주파수가 성분과 가까워 무게중심이 조금 벗어납니다'
})
const tone = computed(() => (failed.value ? 'danger' : ''))
const ampFmt = (v) => v.toFixed(1)
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle">
    <template #stage>
      <StageSlot ref="stageRef" class="still" eq="X<sub>k</sub> = Σ x<sub>n</sub> e<sup>−2πikn/N</sup>" domain="감는 주파수 0.5 ~ 14 Hz" :reads="reads" :status="status" :tone="tone"
        label="원점 둘레에 감은 신호와 무게중심, 시간에 따른 신호, 주파수 스펙트럼" />
      <StageBar more-label="성분 설정">
        <template #pick>
          <div class="main">
            <RangeField :model-value="windF" inline :min="0.5" :max="14" :step="0.1" label="감는 주파수" :format="hz" @update:model-value="setWind" />
            <ToggleControl v-model="pathOn" label="감긴 곡선" />
            <ToggleControl v-model="comOn" label="무게중심" />
          </div>
        </template>
        <template #acts><AppButton class="run" @click="run">{{ runLabel }}</AppButton></template>
        <template #more>
          <div v-for="(c, i) in comps" :key="i" class="comp">
            <RangeField :model-value="c.f" inline :min="1" :max="14" :step="1" :label="`주파수 ${i + 1}`" :format="(v) => `${v} Hz`" @update:model-value="(v) => edit(i, { f: v })" />
            <RangeField :model-value="c.a" inline :min="0.1" :max="1" :step="0.1" :label="`크기 ${i + 1}`" :format="ampFmt" @update:model-value="(v) => edit(i, { a: v })" />
            <AppButton variant="plain" :disabled="comps.length <= 1" :aria-label="`성분 ${i + 1} 빼기`" @click="remove(i)">빼기</AppButton>
          </div>
          <div class="btns">
            <AppButton variant="plain" :disabled="comps.length >= MAX_COMPS" @click="comps = addComp(comps)">성분 추가</AppButton>
            <AppButton variant="plain" @click="reset">처음 값</AppButton>
          </div>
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
.run{min-width:112px;}
/* 끌어서 하는 조작이 없는 무대 */
.still :deep(.surface){cursor:default;}
.comp,.btns{display:flex;align-items:center;flex-wrap:wrap;gap:8px 32px;width:100%;}
.btns{gap:8px;}
.main{display:flex;align-items:center;flex-wrap:wrap;gap:4px 24px;}
@media (max-width:860px){ .main{order:1;width:100%;} .comp{padding-bottom:8px;border-bottom:1px solid var(--line);} }
</style>
