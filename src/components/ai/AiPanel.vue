<script setup>
// AI Problem Lab 의 패널 하나. #action 은 제목 오른쪽의 버튼 자리다
defineProps({
  title: { type: String, required: true },
  lang: { type: String, default: null },
})
</script>

<template>
  <section class="pn">
    <header class="hd"><h2 :lang="lang || undefined">{{ title }}</h2><slot name="action" /></header>
    <slot />
  </section>
</template>

<style scoped>
.pn{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0;padding:24px;border-radius:var(--r-panel);background:var(--panel-2);}
.hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;}
h2{font-size:18px;font-weight:600;line-height:1.5;}
@media (max-width:860px){ .pn{padding:16px;} }
</style>
