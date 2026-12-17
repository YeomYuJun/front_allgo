<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppButton from '../ui/AppButton.vue'
import RangeField from '../ui/RangeField.vue'
import { useHomeDemo } from '../../composables/useHomeDemo.js'
import CASES from '../../content/applications/plotter.js'

// 이용 방법. 면에 창을 내어 뒤의 점 무대가 그 안에 보이고, 항목마다 실험 하나를 실제로 움직여 보인다.
const STEPS = [
  { title: '값 바꾸기', text: '그림 아래의 조작대에서 값을 바꾸면 그림이 바로 다시 그려집니다.' },
  { title: '단계별로 보기', text: '대표 알고리즘은 실행한 뒤 멈추고 한 단계씩 넘겨 볼 수 있습니다.' },
  { title: '설명과 사례', text: '그림 아래에 원리 설명과 실제로 쓰이는 사례가 이어집니다. 사례를 누르면 그 값으로 그림이 바뀝니다.' },
]

const emit = defineEmits(['hole'])
const hole = ref(null), ink = ref(null)
const demo = useHomeDemo(hole, ink)
const { at, eq, status, tone, terms, playing, chosen } = demo
const canHover = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches
const playLabel = computed(() => (playing.value ? '멈춤' : '재생'))

// 면에서 창 자리를 도려낼 모양. 창의 윗모서리만 둥글다
const R = 8
let watcher = null
function cut() {
  const sheet = hole.value.closest('.sheet'), a = sheet.getBoundingClientRect(), b = hole.value.getBoundingClientRect()
  if (!b.width) return
  const x = b.left - a.left, y = b.top - a.top, w = b.width, h = b.height
  emit('hole', `path(evenodd,"M0 0H${a.width}V${a.height}H0ZM${x} ${y + R}a${R} ${R} 0 0 1 ${R} ${-R}H${x + w - R}a${R} ${R} 0 0 1 ${R} ${R}V${y + h}H${x}Z")`)
}
onMounted(() => {
  watcher = new ResizeObserver(cut)
  watcher.observe(hole.value)
  watcher.observe(hole.value.closest('.sheet'))
})
onBeforeUnmount(() => watcher?.disconnect())

defineExpose({ demo })
</script>

<template>
  <section class="how">
    <h2 class="rise"><span>이용 방법</span></h2>
    <div class="steps">
      <button v-for="(s, i) in STEPS" :key="i" type="button" :aria-pressed="at === i" @click="demo.select(i)" @mouseenter="canHover && demo.select(i)">
        <b>{{ s.title }}</b><span>{{ s.text }}</span>
      </button>
    </div>
    <div class="win">
      <div ref="hole" class="hole">
        <canvas ref="ink" aria-hidden="true"></canvas>
        <span class="agm-eq eq" v-html="eq"></span>
        <p class="status" :class="tone">{{ status }}</p>
      </div>
      <div class="bar">
        <RangeField v-if="at <= 0" :model-value="terms" inline class="terms" :min="1" :max="40" label="항의 수 N" @update:model-value="demo.setTerms" />
        <template v-else-if="at === 1">
          <AppButton variant="plain" @click="demo.run">탐색 실행</AppButton>
          <AppButton variant="plain" @click="demo.toggle">{{ playLabel }}</AppButton>
          <AppButton variant="plain" @click="demo.step">한 단계</AppButton>
        </template>
        <template v-else>
          <AppButton v-for="(c, i) in CASES" :key="i" variant="plain" :aria-pressed="chosen === i" @click="demo.runCase(i)">{{ c.presetLabel }}</AppButton>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.how{display:grid;grid-template:auto 1fr/minmax(0,5fr) minmax(0,7fr);gap:24px 64px;padding:80px 0 64px;}
h2{font-size:36px;line-height:1.25;letter-spacing:-.02em;font-weight:700;}
.steps{display:grid;align-content:start;gap:4px;margin-left:-16px;}
.steps button{display:block;width:100%;padding:16px;border-radius:var(--r-ctrl);text-align:left;transition:background .2s;}
.steps b{display:block;font-size:18px;line-height:1.5;font-weight:600;color:var(--fg-dim);transition:color .2s;}
.steps span{display:block;margin-top:4px;max-width:26em;font-size:14px;line-height:1.7;color:var(--fg-dim);text-wrap:pretty;}
.steps button:hover b,.steps [aria-pressed=true] b{color:var(--fg);}
.steps [aria-pressed=true]{background:var(--row-on);}
.win{grid-area:1/2/3/3;min-width:0;}
.hole{position:relative;height:clamp(320px,42dvh,440px);}
canvas{position:absolute;inset:0;width:100%;height:100%;}
.eq{position:absolute;left:24px;top:12px;font-size:18px;}
.status{position:absolute;left:24px;right:24px;bottom:12px;font-size:14px;color:var(--fg-dim);}
.status.warn{color:var(--warn);}
.status.danger{color:var(--danger);}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:68px;padding:12px 24px;background:var(--panel-2);border-radius:0 0 var(--r-panel) var(--r-panel);}
.bar .terms{flex:1;grid-template-columns:auto minmax(0,1fr) 32px;gap:16px;}
@media (max-width:860px){
  .how{display:flex;flex-direction:column;gap:16px;padding:48px 0;}
  h2{font-size:24px;}
  .win{order:1;}
  .steps{order:2;margin:0 -12px;}
  .steps button{padding:12px;}
  .hole{height:280px;}
  .eq,.status{left:16px;right:16px;}
  .bar{padding:8px 12px 12px;}
  .bar .btn{flex:1 1 auto;}
}
</style>
