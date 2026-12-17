<script setup>
// 입력 크기에 따른 실행 횟수. 검증된 풀이를 입력 크기를 바꿔 가며 sandbox 에서 실행해 반복 본문과 함수 호출 횟수를 재고
// 로그-로그 축에 크기-횟수 점을 그린다. 서버로 보내는 것은 없다.
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import AiPanel from '../AiPanel.vue'
import AppButton from '../../ui/AppButton.vue'
import { createSandboxRunner } from '../../../lib/sandbox/host.js'
import { measureGrowth } from '../../../lib/gates/growth.js'

const props = defineProps({
  S: { type: Object, required: true },
  lab: { type: Object, default: null },
  renderer: { type: Object, default: null },
})

// 그림의 좌표는 화면 px 와 같다. W 는 패널 폭을 따라가 좁은 화면에서도 글자 크기가 그대로다
const W = ref(440), H = 208, PAD_L = 48, PAD_B = 48, PAD_T = 12, PAD_R = 20
const chartRef = ref(null)
let watcher = null
watch(chartRef, (el) => {
  if (watcher) watcher.disconnect()
  watcher = null
  if (!el || typeof ResizeObserver !== 'function') return
  watcher = new ResizeObserver(() => { if (el.clientWidth) W.value = el.clientWidth })
  watcher.observe(el)
})

const state = ref('idle') // idle | running | done | fail
const result = ref(null)
const live = ref([])
let runner = null
let token = 0

const available = computed(() => props.S && props.S.phase === 'done' && props.S.solution && props.S.solution.code && props.S.ir)

const FAIL_TEXT = {
  instrument: '풀이에 실행 횟수를 세는 코드를 넣지 못했습니다.',
  run: '생성한 입력에서 풀이가 끝까지 실행되지 않았습니다.',
  output: '횟수를 세는 코드를 넣은 뒤 출력이 원래 풀이와 달라져 측정을 멈췄습니다.',
}

const STOP_TEXT = {
  enough: '늘어나는 정도가 일정해져 여기까지 쟀습니다.',
  timeout: '다음 크기에서 시간 제한을 넘어 여기까지 쟀습니다.',
  limit: '횟수가 측정 한도를 넘어 여기까지 쟀습니다.',
  generate: '문제 분석 결과로 더 큰 입력을 만들지 못해 여기까지 쟀습니다.',
  run: '다음 크기에서는 풀이가 끝까지 실행되지 않아 여기까지 쟀습니다.',
  output: '다음 크기에서는 횟수를 세는 코드를 넣은 뒤 출력이 달라져 여기까지 쟀습니다.',
}

async function measure() {
  if (!available.value || state.value === 'running') return
  const my = ++token
  state.value = 'running'
  live.value = []
  result.value = null
  if (!runner) runner = createSandboxRunner()
  try {
    const r = await measureGrowth({
      ir: props.S.ir, code: props.S.solution.code, run: runner.run, seed: `${props.S.hash}:G`,
      onPoint: (p) => { if (my === token) live.value = [...live.value, p] },
    })
    if (my !== token) return
    result.value = r
    state.value = r.ok && r.points.length ? 'done' : 'fail'
  } catch {
    if (my !== token) return
    result.value = { ok: false, error: { kind: 'run' }, points: [] }
    state.value = 'fail'
  }
}

onBeforeUnmount(() => {
  token++
  if (watcher) watcher.disconnect()
  if (runner) runner.dispose()
  runner = null
})

const points = computed(() => (result.value && result.value.points.length ? result.value.points : live.value.map((p) => ({ ...p, n: Math.max(0, ...Object.values(p.sizes)) }))).filter((p) => p.n > 0 && p.total > 0))

const log10 = (v) => Math.log10(v)

/* 로그 축 범위(10 의 거듭제곱으로 넓힌다) */
const axes = computed(() => {
  const ps = points.value
  if (!ps.length) return null
  const xs = ps.map((p) => log10(p.n)), ys = ps.map((p) => log10(p.total))
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.max(Math.ceil(Math.max(...xs)), x0 + 1)
  const y0 = Math.floor(Math.min(...ys)), y1 = Math.max(Math.ceil(Math.max(...ys)), y0 + 1)
  const sx = (v) => PAD_L + ((log10(v) - x0) / (x1 - x0)) * (W.value - PAD_L - PAD_R)
  const sy = (v) => H - PAD_B - ((log10(v) - y0) / (y1 - y0)) * (H - PAD_B - PAD_T)
  const ticks = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => 10 ** (a + i))
  return { sx, sy, xt: ticks(x0, x1), yt: ticks(y0, y1) }
})

const line = computed(() => (axes.value ? points.value.map((p) => `${axes.value.sx(p.n).toFixed(1)},${axes.value.sy(p.total).toFixed(1)}`).join(' ') : ''))

function tickText(v) {
  const e = Math.round(log10(v))
  return e <= 3 ? String(v) : `1e${e}`
}

/* 잰 기울기 k 로 "n 이 10배면 몇 배" 를 쓴다. 배수는 유효 숫자 두 자리로 줄인다 */
const growthText = computed(() => {
  const k = result.value && result.value.exponent
  if (k == null) return null
  if (k < 0.05) return `${varName.value} 값이 커져도 횟수는 거의 늘지 않습니다`
  return `${varName.value} 값이 10배가 되면 횟수는 약 ${Number((10 ** k).toPrecision(2)).toLocaleString('ko-KR')}배가 됩니다`
})
const exponentText = computed(() => {
  const k = result.value && result.value.exponent
  return k == null || k < 0.05 ? null : `잰 횟수는 대략 ${varName.value}^${k.toFixed(2)}에 비례합니다.`
})

const varName = computed(() => (result.value && result.value.name) || 'n')
</script>

<template>
  <AiPanel v-if="available" title="입력 크기에 따른 실행 횟수">
    <template #action><AppButton variant="ghost" :disabled="state === 'running'" @click="measure">{{ state === 'running' ? '측정하는 중' : state === 'idle' ? '측정하기' : '다시 측정' }}</AppButton></template>
    <p class="note">입력 크기를 바꿔 가며 풀이를 이 브라우저에서 실행하고, 반복문 본문과 함수가 실행된 횟수를 셉니다.</p>
    <div v-if="axes" ref="chartRef">
      <svg :viewBox="`0 0 ${W} ${H}`" :height="H" class="chart" role="img" :aria-label="`${varName} 에 따른 실행 횟수`">
        <g class="grid">
          <line v-for="t in axes.xt" :key="`x${t}`" :x1="axes.sx(t)" :x2="axes.sx(t)" :y1="PAD_T" :y2="H - PAD_B" />
          <line v-for="t in axes.yt" :key="`y${t}`" :x1="PAD_L" :x2="W - PAD_R" :y1="axes.sy(t)" :y2="axes.sy(t)" />
        </g>
        <g class="ticks">
          <text v-for="t in axes.xt" :key="`xt${t}`" :x="axes.sx(t)" :y="H - PAD_B + 20" text-anchor="middle">{{ tickText(t) }}</text>
          <text v-for="t in axes.yt" :key="`yt${t}`" :x="PAD_L - 8" :y="axes.sy(t) + 4" text-anchor="end">{{ tickText(t) }}</text>
          <text :x="(PAD_L + W - PAD_R) / 2" :y="H - 8" text-anchor="middle">{{ varName }}</text>
        </g>
        <polyline :points="line" class="ln" />
        <circle v-for="p in points" :key="p.n" :cx="axes.sx(p.n)" :cy="axes.sy(p.total)" r="4" class="pt">
          <title>{{ varName }} = {{ p.n }}, 반복 {{ p.loops }}, 호출 {{ p.calls }}</title>
        </circle>
      </svg>
    </div>
    <p v-if="growthText" class="sum">{{ growthText }}</p>
    <p v-if="state === 'done' && (exponentText || result.stopped)" class="note">{{ [exponentText, STOP_TEXT[result.stopped]].filter(Boolean).join(' ') }}</p>
    <p v-if="state === 'fail'" class="note" role="status">{{ FAIL_TEXT[result && result.error ? result.error.kind : 'run'] || FAIL_TEXT.run }}</p>
  </AiPanel>
</template>

<style scoped>
.note{font-size:14px;line-height:1.7;color:var(--fg-mute);}
.sum{font-variant-numeric:tabular-nums;font-size:16px;line-height:1.7;color:var(--fg-dim);}
.chart{display:block;width:100%;}
.grid line{stroke:var(--line);}
.ticks text{fill:var(--fg-mute);font-family:var(--num);font-size:13px;}
.ln{fill:none;stroke:var(--acc);stroke-width:2;}
.pt{fill:var(--acc);}
</style>
