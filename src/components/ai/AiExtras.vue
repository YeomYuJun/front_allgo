<script setup>
// 결과의 부가 패널 자리. extras/*.vue 를 모두 모아 side 에 맞는 것만 그린다. 컴포넌트가 선언한 props 만 넘긴다.
// props: S 실행 상태, lab 재생 엔진, renderer, canvas 재생 캔버스, stat 재생 상태 줄 값, envelope 지금 재생 중인 봉투,
// playInput(input) 입력을 실행해 무대에서 재생, askMistake() 흔한 실수 요청, toStage() 무대로 스크롤, dock 조작대 안의 자리.
import { resolveMistake } from '../../composables/useAiPipeline.js'

const mods = import.meta.glob('./extras/*.vue', { eager: true })
const ALL = Object.fromEntries(Object.keys(mods).sort().map((k) => [k.slice(k.lastIndexOf('/') + 1, -4), mods[k].default]).filter(([, c]) => c))
// 공개하지 않은 패널. VITE_AI_MISTAKE=on 이나 개발 서버의 ?mistake=on 일 때만 보인다
const HELD = ['AiMistake', 'AiPredict']
const held = resolveMistake({ search: location.search, envValue: import.meta.env.VITE_AI_MISTAKE || null, dev: !!import.meta.env.DEV }) === 'off'
// 풀이 코드 아래에 두는 것과 그 순서. 나머지는 오른쪽 열(side)로 간다
const MAIN = ['AiMistake', 'AiChapters', 'AiClaims']

const props = defineProps({
  S: { type: Object, required: true },
  side: { type: Boolean, default: false },
  lab: { type: Object, default: null },
  renderer: { type: Object, default: null },
  canvas: { type: Object, default: null },
  stat: { type: Object, default: null },
  envelope: { type: Object, default: null },
  playInput: { type: Function, default: null },
  askMistake: { type: Function, default: null },
  toStage: { type: Function, default: null },
  dock: { type: Object, default: null },
})
const names = props.side ? Object.keys(ALL).filter((k) => !MAIN.includes(k)) : MAIN
const shown = names.filter((k) => ALL[k] && !(held && HELD.includes(k))).map((k) => ALL[k])

/* 컴포넌트 c 가 선언한 props 만 골라 넘긴다. 선언하지 않은 값이 DOM 속성으로 붙지 않게 한다 */
function propsFor(c) {
  const declared = c.props ? (Array.isArray(c.props) ? c.props : Object.keys(c.props)) : []
  return Object.fromEntries(Object.entries(props).filter(([k]) => k !== 'side' && declared.includes(k)))
}
</script>

<template>
  <component :is="c" v-for="(c, i) in shown" :key="i" v-bind="propsFor(c)" />
</template>
