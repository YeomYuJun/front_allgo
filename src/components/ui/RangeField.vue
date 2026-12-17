<script setup>
import { computed, useId } from 'vue'

const props = defineProps({
  modelValue: { type: Number, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  step: { type: Number, default: 1 },
  label: { type: String, default: '' },
  format: { type: Function, default: null },
  inline: { type: Boolean, default: false }, // 이름, 막대, 값을 한 줄에 둔다(조작대)
  warn: { type: Boolean, default: false }, // 이 값 때문에 결과가 어긋남을 이름과 값의 색으로 알린다
})
const emit = defineEmits(['update:modelValue'])
const id = useId()
const part = computed(() => `${Math.max(0, Math.min(1, (props.modelValue - props.min) / (props.max - props.min || 1))) * 100}%`)
function onInput(e) { emit('update:modelValue', Number(e.target.value)) }
</script>

<template>
  <div class="field" :class="{ inline, warn }">
    <label :for="id">{{ label }}</label>
    <input :id="id" type="range" :min="min" :max="max" :step="step" :value="modelValue" :style="{ '--p': part }" @input="onInput" />
    <output class="val" :for="id">{{ format ? format(modelValue) : modelValue }}</output>
  </div>
</template>

<style scoped>
.field{display:grid;grid-template-columns:1fr auto;align-items:baseline;}
.field label{font-size:14px;color:var(--fg-dim);white-space:nowrap;}
.field .val{grid-area:1/2;font-family:var(--num);font-variant-numeric:tabular-nums;font-size:14px;color:var(--fg);white-space:nowrap;}
.field input{grid-column:1/-1;}
.inline{grid-template-columns:auto 120px 64px;align-items:center;gap:8px;}
.inline .val,.inline input{grid-area:auto;}
.warn label,.warn .val{color:var(--warn);}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:44px;margin:0;background:transparent;cursor:pointer;}
input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:linear-gradient(90deg,var(--fg-dim) var(--p),var(--line-2) var(--p));}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;margin-top:-6px;border-radius:50%;background:var(--fg);border:0;}
input[type=range]::-moz-range-track{height:4px;border-radius:4px;background:var(--line-2);}
input[type=range]::-moz-range-progress{height:4px;border-radius:4px;background:var(--fg-dim);}
input[type=range]::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:var(--fg);border:0;}
input[type=range]:hover::-webkit-slider-thumb{background:#fff;}
@media (max-width:860px){ .inline{width:100%;grid-template-columns:88px minmax(0,1fr) 64px;} }
</style>
