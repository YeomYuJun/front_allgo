<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { ALL_LABS } from '../../lib/landingAlgorithms.js'

// 실험 페이지의 틀. #stage 슬롯을 쓰면 무대와 조작대가 한 줄에 쌓이고,
// 아직 옮기지 않은 실험은 #viewport 와 #controls 로 그림 열과 조작 열을 나란히 둔다.
defineProps({
  index: { type: String, default: '' }, // index 와 tags 는 받기만 하고 그리지 않는다
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  tags: { type: Array, default: () => [] },
  eq: { type: String, default: '' },
})

const route = useRoute()
const pos = computed(() => ALL_LABS.findIndex((a) => a.route === route.path))
const near = (d) => (pos.value < 0 ? null : ALL_LABS[(pos.value + d + ALL_LABS.length) % ALL_LABS.length])
const prevAlgo = computed(() => near(-1))
const nextAlgo = computed(() => near(1))
</script>

<template>
  <main class="lab">
    <header class="title">
      <h1>{{ title }}</h1>
      <p v-if="subtitle">{{ subtitle }}</p>
      <span v-if="eq && !$slots.stage" class="agm-eq eq">{{ eq }}</span>
    </header>

    <slot v-if="$slots.stage" name="stage" />
    <div v-else class="workspace">
      <div class="viewport"><slot name="viewport" /></div>
      <div class="controls"><slot name="controls" /></div>
    </div>

    <section v-if="$slots.explain"><slot name="explain" /></section>

    <nav v-if="prevAlgo && nextAlgo" class="pager" aria-label="다른 실험">
      <RouterLink :to="prevAlgo.route"><span>이전 실험</span><b>{{ prevAlgo.name }}</b></RouterLink>
      <RouterLink :to="nextAlgo.route" class="next"><span>다음 실험</span><b>{{ nextAlgo.name }}</b></RouterLink>
    </nav>
  </main>
</template>

<style scoped>
.lab{position:relative;z-index:2;margin:0 var(--side);padding-top:80px;}
.title{display:flex;align-items:baseline;gap:16px;min-height:32px;margin-bottom:12px;}
h1{font-size:24px;line-height:1.3;font-weight:600;white-space:nowrap;}
.title p{font-size:14px;color:var(--fg-dim);}
.eq{margin-left:auto;line-height:1.3;white-space:nowrap;}
.workspace{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:24px;align-items:start;}
.viewport{border-radius:var(--r-panel);background:var(--panel);overflow:hidden;position:relative;min-width:0;}
.controls{display:flex;flex-direction:column;gap:16px;min-width:0;}
.pager{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line-2);}
.pager a{display:block;min-width:0;padding:32px 0 64px;transition:padding .3s var(--ease);}
.pager a:hover{padding-left:16px;}
.pager span{font-size:14px;color:var(--fg-mute);}
.pager b{display:block;font-size:32px;line-height:1.4;letter-spacing:-.01em;font-weight:600;}
.pager .next{text-align:right;}
.pager .next:hover{padding-left:0;padding-right:16px;}
@media (max-width:1100px){ .eq{display:none;} }
@media (max-width:860px){
  .lab{padding-top:64px;}
  .title{flex-direction:column;gap:0;}
  h1{white-space:normal;}
  .workspace{grid-template-columns:minmax(0,1fr);gap:16px;}
  .pager b{font-size:18px;}
  .pager a{padding:24px 0 48px;}
}
</style>
