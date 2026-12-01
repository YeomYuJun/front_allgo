<script setup>
defineProps({
  tone: { type: String, default: 'neutral', validator: (v) => ['neutral', 'ok', 'warn', 'bad'].includes(v) },
})
</script>

<template>
  <span class="pill" :class="tone"><slot /></span>
</template>

<style scoped>
.pill{display:inline-block;font-size:12px;border-radius:var(--r-chip);padding:2px 10px;border:1px solid var(--line-2);color:var(--fg-dim);white-space:nowrap;}
.ok{color:var(--acc);border-color:color-mix(in srgb,var(--acc) 35%,transparent);}
.warn{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 35%,transparent);}
.bad{color:var(--danger);border-color:color-mix(in srgb,var(--danger) 35%,transparent);}
</style>
