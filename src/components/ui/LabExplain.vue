<script setup>
import { computed } from 'vue'

// 실험 아래의 설명. text 의 첫 문장을 크게 왼쪽에, 나머지를 오른쪽 본문에 둔다. link 슬롯은 관련 페이지로 가는 링크 줄
const props = defineProps({
  text: { type: String, default: '' },
})
const split = computed(() => {
  const m = /^(.*?[.!?])\s+(.*)$/s.exec(props.text)
  return m ? [m[1], m[2]] : [props.text, '']
})
</script>

<template>
  <div class="about">
    <p class="lead">{{ split[0] }}</p>
    <div>
      <p v-if="split[1]">{{ split[1] }}</p>
      <p v-if="$slots.link" class="ex-link"><slot name="link" /></p>
    </div>
  </div>
</template>

<style scoped>
.about{display:grid;grid-template-columns:5fr 7fr;gap:32px;padding:96px 0 64px;}
p{font-size:18px;line-height:1.8;color:var(--fg-dim);max-width:34em;text-wrap:pretty;}
.lead{font-size:32px;line-height:1.4;letter-spacing:-.01em;font-weight:600;color:var(--fg);text-wrap:balance;}
.ex-link{margin-top:16px;}
.ex-link :slotted(a){display:inline-flex;align-items:center;min-height:44px;color:var(--fg);text-decoration:underline;text-underline-offset:4px;}
@media (max-width:860px){
  .about{grid-template-columns:1fr;gap:24px;padding:48px 0 32px;}
  p{font-size:16px;}
  .lead{font-size:24px;}
}
</style>
