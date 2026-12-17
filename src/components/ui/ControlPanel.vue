<script setup>
defineProps({
  number: { type: String, default: '' }, // 받기만 하고 그리지 않는다
  title: { type: String, default: '' },
})
</script>

<template>
  <div class="panel">
    <h2>{{ title }}</h2>
    <div class="pb"><slot /></div>
  </div>
</template>

<style scoped>
.panel{border-radius:var(--r-panel);background:var(--panel-2);padding:16px 24px 24px;}
h2{font-size:18px;font-weight:600;line-height:1.5;margin-bottom:12px;}
.pb{display:flex;flex-direction:column;gap:12px;}
@media (max-width:860px){ .panel{padding:12px 16px 16px;} }
</style>
