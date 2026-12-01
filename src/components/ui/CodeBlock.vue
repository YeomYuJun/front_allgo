<script setup>
import { computed, nextTick, ref, watch } from 'vue'

const props = defineProps({
  code: { type: String, required: true },
  highlight: { type: Number, default: null }, // 강조할 줄 번호(화면에 보이는 번호 기준)
  startLine: { type: Number, default: 1 },
  label: { type: String, default: 'code' },
})

const box = ref(null)

const lines = computed(() => {
  const ls = props.code.replace(/\r/g, '').split('\n')
  if (ls.length > 1 && ls[ls.length - 1] === '') ls.pop()
  return ls.map((text, i) => ({ no: props.startLine + i, text }))
})

// 강조 줄이 박스 밖이면 박스 자신의 scrollTop 만 옮겨 가운데로 가져온다(창은 스크롤하지 않는다).
watch(() => props.highlight, async () => {
  await nextTick()
  const el = box.value?.querySelector('.l.hl')
  const b = box.value
  if (!el || !b) return
  const top = el.offsetTop
  const bottom = top + el.offsetHeight
  if (top < b.scrollTop || bottom > b.scrollTop + b.clientHeight) {
    b.scrollTop = Math.max(0, top - (b.clientHeight - el.offsetHeight) / 2)
  }
}, { flush: 'post' })
</script>

<template>
  <div ref="box" class="code" tabindex="0" role="region" :aria-label="label">
    <div class="rows">
      <div v-for="ln in lines" :key="ln.no" class="l" :class="{ hl: ln.no === highlight }"
           :aria-current="ln.no === highlight ? 'true' : undefined">
        <span class="n" aria-hidden="true">{{ ln.no }}</span><span class="t">{{ ln.text }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.code{position:relative;min-width:0;overflow:auto;border:1px solid var(--line);border-radius:var(--r-ctrl);background:var(--bg-2);padding:8px 0;font-family:var(--mono);font-size:12px;line-height:1.7;}
.code:focus-visible{outline:2px solid var(--acc);outline-offset:2px;}
.rows{display:inline-block;min-width:100%;}
.l{display:flex;white-space:pre;padding-right:12px;}
.n{width:38px;flex:none;text-align:right;padding-right:12px;color:var(--fg-mute);user-select:none;}
.t{color:var(--fg);}
.l.hl{background:var(--acc-ghost);}
.l.hl .n{color:var(--acc);}
</style>
