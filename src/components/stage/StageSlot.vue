<script setup>
import { ref } from 'vue'
import Readout from '../ui/Readout.vue'
import { stageState } from '../../stage/stage.js'

// 실험 페이지의 무대 자리. 그림은 뒤의 점 무대가 이 자리로 옮겨 와 그리고, flat 이면 ink 캔버스가 그린다.
// 쓰는 쪽은 ref 로 받은 slot(자리), surface(조작을 받는 층), ink(겹치는 2D 캔버스)를 useLabStage 에 넘긴다.
defineProps({
  eq: { type: String, default: '' }, // 정적 문자열만 넣는다(v-html)
  domain: { type: String, default: '' }, // 오른쪽 위: 범위
  hint: { type: String, default: '' }, // 오른쪽 위: 조작 안내
  reads: { type: Array, default: () => [] }, // 왼쪽 아래: [{k,v,acc?}]
  status: { type: String, default: '' }, // 오른쪽 아래 한 줄
  tone: { type: String, default: '', validator: (v) => ['', 'warn', 'danger'].includes(v) },
  label: { type: String, default: '' }, // 화면 낭독기에 읽힐 그림의 이름과 키보드 조작
  flat: { type: Boolean, default: false }, // 정면 그림. ink 캔버스가 무대를 덮는다. 글자가 차지하는 여백은 flat/cells.js 의 textRoom 과 맞춘다
  draws: { type: Boolean, default: false }, // 끌어서 그리는 실험. 손가락으로 끌 때 페이지가 스크롤되지 않는다
})
const slot = ref(null), surface = ref(null), ink = ref(null)
defineExpose({ slot, surface, ink })
</script>

<template>
  <div ref="slot" class="slot" :class="{ moving: stageState.moving, flat }">
    <div ref="surface" class="surface" :class="{ draws }" tabindex="0" role="application" :aria-label="label">
      <canvas ref="ink" aria-hidden="true"></canvas>
    </div>
    <p v-if="!stageState.ok && !flat" class="none">이 브라우저에서는 그림을 그릴 수 없습니다. WebGL2 를 켜거나 다른 브라우저로 열어 주세요</p>
    <span class="over tl agm-eq" v-html="eq"></span>
    <div class="over tr"><span class="dom">{{ domain }}</span><span>{{ hint }}</span></div>
    <div class="over bottom">
      <Readout :items="reads" inline />
      <p class="status" :class="tone" role="status">{{ status }}</p>
    </div>
  </div>
</template>

<style scoped>
.slot{position:relative;height:60dvh;min-height:420px;border-radius:var(--r-panel) var(--r-panel) 0 0;user-select:none;}
.surface{position:absolute;inset:0;cursor:grab;touch-action:pan-y;border-radius:inherit;}
.surface:active{cursor:grabbing;}
.surface.draws{cursor:crosshair;touch-action:none;}
.surface:focus-visible{outline-offset:-2px;}
canvas{position:absolute;inset:0;width:100%;height:100%;}
/* 정면 그림: 점이 자리를 잡은 뒤 캔버스가 나타난다(useLabStage 가 ready 를 붙인다) */
.flat canvas{border-radius:inherit;opacity:0;transition:opacity .3s;}
.flat canvas.ready{opacity:1;}
.over{position:absolute;pointer-events:none;transition:opacity .3s;}
.moving .over{opacity:0;}
.tl{left:24px;top:16px;}
.tr{right:24px;top:16px;display:grid;justify-items:end;gap:4px;font-size:14px;color:var(--fg-mute);}
@media (min-width:1064px){ .flat .tr{display:flex;flex-direction:row-reverse;gap:24px;} }
.dom{font-variant-numeric:tabular-nums;}
.tr span:empty{display:none;}
.bottom{left:24px;right:24px;bottom:16px;display:flex;align-items:flex-end;justify-content:space-between;gap:24px;}
.status{font-size:14px;color:var(--fg-dim);text-align:right;}
.status.warn{color:var(--warn);}
.status.danger{color:var(--danger);}
.none{position:absolute;inset:0;display:grid;place-content:center;padding:24px;font-size:16px;text-align:center;color:var(--fg-dim);background:var(--panel);border-radius:inherit;}
@media (max-width:860px){
  .slot{height:46dvh;min-height:340px;}
  .tl{left:16px;top:12px;}
  .tr{display:none;}
  .bottom{left:16px;right:16px;bottom:12px;flex-direction:column;align-items:flex-start;gap:8px;}
  .status{text-align:left;}
}
@media (prefers-reduced-motion:reduce){ .flat canvas{transition:none;} }
</style>
