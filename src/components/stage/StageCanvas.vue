<script setup>
import { onMounted, ref } from 'vue'
import { stage, stageState } from '../../stage/stage.js'

// 앱 전체에 하나만 두는 점 무대의 캔버스. 자리와 크기는 stage.js 가 이 요소의 style 과 class 를 직접 바꿔 정한다
const pin = ref(null), canvas = ref(null)
onMounted(() => stage.attach(pin.value, canvas.value))
</script>

<template>
  <div ref="pin" class="stage-pin" :data-shown="stageState.shown">
    <canvas ref="canvas" aria-hidden="true"></canvas>
    <div class="shade"></div>
  </div>
</template>

<style scoped>
.stage-pin{position:fixed;inset:0;z-index:0;overflow:hidden;background:var(--panel);}
.stage-pin[data-shown=false]{visibility:hidden;}
canvas{position:absolute;inset:0;width:100%;height:100%;display:block;}
.docked{border-radius:var(--r-panel) var(--r-panel) 0 0;}
.moving{transition:left var(--t-move) var(--ease),top var(--t-move) var(--ease),width var(--t-move) var(--ease),height var(--t-move) var(--ease),border-radius var(--t-move);}
/* 홈의 글이 놓이는 왼쪽과 아래를 어둡게 한다 */
.shade{position:absolute;inset:0;pointer-events:none;transition:opacity .3s;background:linear-gradient(90deg,rgba(12,22,24,.86),rgba(12,22,24,.5) 30%,rgba(12,22,24,0) 52%),linear-gradient(0deg,rgba(12,22,24,.7),rgba(12,22,24,0) 34%);}
.docked .shade,.window .shade{opacity:0;}
/* 소개 화면의 오른쪽 이름 목록 뒤 */
.shade::after{content:"";position:absolute;inset:0 0 0 auto;width:420px;background:linear-gradient(270deg,rgba(12,22,24,.94) 45%,rgba(12,22,24,0));opacity:0;transition:opacity .6s;}
.names .shade::after{opacity:1;}
@media (max-width:860px){
  .shade{background:linear-gradient(0deg,rgba(12,22,24,.94),rgba(12,22,24,.72) 34%,rgba(12,22,24,0) 58%);}
  .shade::after{display:none;}
}
@media (prefers-reduced-motion:reduce){ .moving{transition:none;} }
</style>
