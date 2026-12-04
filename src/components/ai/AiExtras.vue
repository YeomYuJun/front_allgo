<script setup>
// 재생 아래 부가 화면 자리. extras/*.vue 를 모두 모아 차례로 그린다. 각 컴포넌트는 props { S, lab, renderer, canvas, stat } 를 받는다.
// canvas 는 재생 캔버스 요소, stat 은 재생 상태 줄 값(frame, total 등)이다. 컴포넌트가 선언한 props 만 넘긴다.
// 선택 props: runInput(input) 은 입력을 직접 입력 실행으로 돌려 재생 목록 끝에 넣는 함수, envelope 는 지금 재생 중인 봉투다.
const mods = import.meta.glob('./extras/*.vue', { eager: true })
const EXTRAS = Object.keys(mods).sort().map((k) => mods[k].default).filter(Boolean)

const props = defineProps({
  S: { type: Object, required: true },
  lab: { type: Object, default: null },
  renderer: { type: Object, default: null },
  canvas: { type: Object, default: null },
  stat: { type: Object, default: null },
  runInput: { type: Function, default: null },
  envelope: { type: Object, default: null },
})

/* 컴포넌트 c 가 선언한 props 만 골라 넘긴다. 선언하지 않은 값이 DOM 속성으로 붙지 않게 한다 */
function propsFor(c) {
  const declared = c.props ? (Array.isArray(c.props) ? c.props : Object.keys(c.props)) : null
  const all = { S: props.S, lab: props.lab, renderer: props.renderer, canvas: props.canvas, stat: props.stat, runInput: props.runInput, envelope: props.envelope }
  return declared ? Object.fromEntries(Object.entries(all).filter(([k]) => declared.includes(k))) : all
}
</script>

<template>
  <div v-if="EXTRAS.length" class="ai-extras">
    <component :is="c" v-for="(c, i) in EXTRAS" :key="i" v-bind="propsFor(c)" />
  </div>
</template>

<style scoped>
.ai-extras { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; }
</style>
