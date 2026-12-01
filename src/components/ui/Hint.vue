<script setup>
// 패널과 뷰포트 바에 붙는 보조 안내 문장. 한글이 들어가므로 sans 로 그린다.
defineProps({
  tag: { type: String, default: 'p' },
})
</script>

<template>
  <component :is="tag" class="hint"><slot /></component>
</template>

<style scoped>
.hint{font-family:var(--sans);font-size:12px;line-height:1.6;color:var(--fg-mute);}
</style>
