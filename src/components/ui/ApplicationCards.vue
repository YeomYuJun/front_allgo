<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppButton from './AppButton.vue'

defineProps({
  // { title, body, preset?, presetLabel? }[]
  cards: { type: Array, required: true },
})
defineEmits(['apply'])

// 화면에 들어온 사례를 아래에서 올린다
const root = ref(null)
let seen = null
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') { for (const el of root.value.children) el.classList.add('seen'); return }
  seen = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) { e.target.classList.add('seen'); seen.unobserve(e.target) }
  }, { threshold: 0.15 })
  for (const el of root.value.children) seen.observe(el)
})
onBeforeUnmount(() => seen?.disconnect())
</script>

<template>
  <div ref="root" class="cases">
    <article v-for="(c, i) in cards" :key="i" class="case" :style="{ '--i': i }">
      <h2>{{ c.title }}</h2>
      <p>{{ c.body }}</p>
      <AppButton v-if="c.preset" variant="ghost" @click="$emit('apply', c.preset)">{{ c.presetLabel }}</AppButton>
    </article>
  </div>
</template>

<style scoped>
.cases{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:32px;padding-bottom:96px;}
.case{display:grid;grid-template-rows:auto 1fr auto;justify-items:start;border-top:1px solid var(--line-2);padding-top:24px;opacity:0;transform:translateY(24px);transition:opacity .4s,transform var(--t-line) var(--ease);transition-delay:calc(var(--i)*60ms);}
.case.seen{opacity:1;transform:none;}
h2{font-size:24px;line-height:1.35;font-weight:600;}
p{margin:12px 0 24px;font-size:16px;line-height:1.7;color:var(--fg-dim);text-wrap:pretty;}
@media (max-width:860px){
  .cases{grid-template-columns:1fr;gap:24px;padding-bottom:48px;}
  h2{font-size:18px;}
}
@media (prefers-reduced-motion:reduce){ .case{opacity:1;transform:none;} }
</style>
