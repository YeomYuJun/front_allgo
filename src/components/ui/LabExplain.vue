<script setup>
// 랩 하단 설명 섹션. text 는 본문 문단, link 슬롯은 관련 페이지로 가는 링크 줄.
defineProps({
  text: { type: String, default: '' },
})
</script>

<template>
  <div class="ex-head">
    <p>{{ text }}</p>
    <p v-if="$slots.link" class="ex-link"><slot name="link" /></p>
  </div>
</template>

<style scoped>
.ex-head p{color:var(--fg-dim);font-size:15px;line-height:1.7;}
.ex-link{font-family:var(--mono);}
.ex-link :slotted(a){color:var(--acc);}
</style>
