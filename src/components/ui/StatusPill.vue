<script setup>
defineProps({
  tone: { type: String, default: 'neutral', validator: (v) => ['neutral', 'ok', 'warn', 'bad'].includes(v) },
})
</script>

<template>
  <span class="pill" :class="tone"><slot /></span>
</template>

<style scoped>
/* 상태를 글자색과 같은 색의 옅은 면으로 알린다 */
.pill{display:inline-block;font-size:14px;line-height:1.6;border-radius:var(--r-chip);padding:0 8px;color:var(--fg-dim);background:var(--fill);white-space:nowrap;}
.ok{color:var(--fg);}
.warn{color:var(--warn);background:var(--warn-ghost);}
.bad{color:var(--danger);background:var(--danger-ghost);}
</style>
