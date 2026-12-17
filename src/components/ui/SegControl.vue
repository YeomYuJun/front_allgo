<script setup>
defineProps({
  modelValue: { type: [String, Number], required: true },
  options: { type: Array, required: true }, // [{value,label}]
  label: { type: String, default: '' }, // 묶음의 aria-label
  scroll: { type: Boolean, default: false }, // 좁은 화면에서 줄을 바꾸지 않고 가로로 민다
})
defineEmits(['update:modelValue'])
</script>

<template>
  <div class="seg" :class="{ scroll }" role="group" :aria-label="label || undefined">
    <button v-for="o in options" :key="o.value" type="button"
            :class="{ on: o.value === modelValue }" :aria-pressed="o.value === modelValue"
            @click="$emit('update:modelValue', o.value)">{{ o.label }}</button>
  </div>
</template>

<style scoped>
.seg{display:flex;gap:4px;flex-wrap:wrap;min-width:0;}
.seg button{min-height:44px;padding:0 12px;border-radius:var(--r-ctrl);background:var(--fill);color:var(--fg-dim);font-family:var(--sans);font-size:14px;white-space:nowrap;cursor:pointer;transition:background .2s,color .2s;}
.seg button:hover{color:var(--fg);}
.seg button.on{background:var(--fill-on);color:var(--fg);font-weight:600;}
@media (max-width:860px){
  /* 오른쪽 끝을 흐려 더 있음을 보인다 */
  .scroll{flex-wrap:nowrap;overflow-x:auto;padding-right:32px;scrollbar-width:none;mask-image:linear-gradient(90deg,#000 calc(100% - 32px),transparent);}
  .scroll::-webkit-scrollbar{display:none;}
}
</style>
