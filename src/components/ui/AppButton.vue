<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

const props = defineProps({
  // primary 는 실행 버튼(화면에 하나), ghost 는 테두리, plain 은 보조
  variant: { type: String, default: 'primary', validator: (v) => ['primary', 'ghost', 'plain'].includes(v) },
  disabled: { type: Boolean, default: false },
  // 주면 버튼 모양의 링크가 된다
  to: { type: [String, Object], default: null },
})
const tag = computed(() => (props.to ? RouterLink : 'button'))
const attrs = computed(() => (props.to ? { to: props.to } : { type: 'button', disabled: props.disabled }))
</script>

<template>
  <component :is="tag" v-bind="attrs" class="btn" :class="`btn-${variant}`"><slot /></component>
</template>

<style scoped>
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 16px;border:1px solid transparent;border-radius:var(--r-ctrl);font-family:var(--sans);font-size:16px;font-weight:600;line-height:1.4;white-space:nowrap;cursor:pointer;transition:background .2s,color .2s;}
.btn:disabled{cursor:not-allowed;color:var(--fg-mute);}
.btn-primary{background:var(--acc);color:var(--panel);}
.btn-primary:hover:not(:disabled){background:var(--acc-hover);}
.btn-primary:active:not(:disabled){background:var(--acc-deep);}
.btn-primary:disabled{background:rgba(160,210,210,.1);}
.btn-ghost{border-color:var(--line-2);color:var(--fg);}
.btn-ghost:hover:not(:disabled),.btn-ghost[aria-expanded=true]{background:var(--panel-2);}
.btn-plain{background:var(--fill);color:var(--fg);font-size:14px;font-weight:500;padding:0 12px;}
.btn-plain:hover:not(:disabled){background:var(--fill-2);}
.btn-plain[aria-pressed=true]{background:var(--fill-on);}
</style>
