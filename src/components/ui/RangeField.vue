<script setup>
import { useId, ref, watch, onBeforeUnmount } from 'vue'

// commit: 'live'는 매 input마다 emit(로컬 렌더 전용 슬라이더),
// 'debounce'/'change'는 표시만 즉시 갱신하고 emit을 드래그 끝으로 미뤄 백엔드 발사를 줄인다.
const props = defineProps({
  modelValue: { type: Number, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  step: { type: Number, default: 1 },
  label: { type: String, default: '' },
  format: { type: Function, default: null },
  commit: { type: String, default: 'live' },
  debounceMs: { type: Number, default: 150 },
})
const emit = defineEmits(['update:modelValue'])
const id = useId()
const display = ref(props.modelValue)
let timer = null

watch(() => props.modelValue, (v) => { display.value = v })

function flush(v) {
  clearTimeout(timer)
  timer = null
  if (v !== props.modelValue) emit('update:modelValue', v)
}

function onInput(e) {
  const v = Number(e.target.value)
  display.value = v
  if (props.commit === 'live') { emit('update:modelValue', v); return }
  if (props.commit === 'debounce') {
    clearTimeout(timer)
    timer = setTimeout(() => flush(v), props.debounceMs)
  }
}

function onChange(e) {
  if (props.commit === 'live') return
  flush(Number(e.target.value))
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="field">
    <div class="top">
      <label :for="id">{{ label }}</label>
      <span class="val">{{ format ? format(display) : display }}</span>
    </div>
    <input :id="id" type="range" :min="min" :max="max" :step="step" :value="display" @input="onInput" @change="onChange" />
  </div>
</template>

<style scoped>
.field{display:flex;flex-direction:column;gap:9px;}
.top{display:flex;justify-content:space-between;align-items:baseline;}
.top label{font-size:13px;color:var(--fg-dim);white-space:nowrap;}
.top .val{font-family:var(--mono);font-size:13px;color:var(--acc);white-space:nowrap;}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:3px;border-radius:3px;background:var(--line-2);outline:none;cursor:pointer;}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:15px;height:15px;border-radius:50%;background:var(--acc);border:2px solid var(--bg);box-shadow:0 0 0 1px var(--acc);}
input[type=range]::-moz-range-thumb{width:13px;height:13px;border-radius:50%;background:var(--acc);border:2px solid var(--bg);}
input[type=range]:focus-visible{outline:2px solid var(--acc);outline-offset:4px;}
</style>
