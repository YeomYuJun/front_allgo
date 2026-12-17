<script setup>
import { ref, useId } from 'vue'
import AppButton from '../ui/AppButton.vue'

// 무대 아랫변에 붙는 조작대.
// 첫 줄: #pick(여럿 중 하나 고르기), 설정 펼치기, #acts(실행). 둘째 줄: #fields(자주 쓰는 값), #toggles(표시 켜고 끄기).
// #more 는 moreLabel 버튼을 눌러야 펼쳐진다. 값은 RangeField inline 으로 넣는다.
defineProps({ moreLabel: { type: String, default: '설정' } })
const open = ref(false), id = useId()
</script>

<template>
  <div class="bar">
    <div class="line">
      <slot name="pick" />
      <span class="sp"></span>
      <div class="acts">
        <AppButton v-if="$slots.more" variant="ghost" :aria-expanded="open" :aria-controls="id" @click="open = !open">{{ moreLabel }}</AppButton>
        <slot name="acts" />
      </div>
    </div>
    <div v-if="$slots.fields || $slots.toggles" class="line">
      <div class="fields"><slot name="fields" /></div>
      <span class="sp"></span>
      <div v-if="$slots.toggles" class="toggles" role="group" aria-label="표시"><slot name="toggles" /></div>
    </div>
    <div v-if="$slots.more" v-show="open" :id="id" class="line"><div class="fields"><slot name="more" /></div></div>
  </div>
</template>

<style scoped>
.bar{padding:12px 24px;background:var(--panel-2);border-radius:0 0 var(--r-panel) var(--r-panel);}
.line{display:flex;align-items:center;gap:16px;}
.line+.line{margin-top:8px;padding-top:8px;border-top:1px solid var(--line);}
.sp{flex:1;}
.acts{display:flex;gap:8px;}
.fields{display:flex;align-items:center;flex-wrap:wrap;gap:8px 32px;}
.toggles{display:flex;flex-wrap:wrap;gap:4px 24px;}
@media (max-width:1100px){ .line{flex-wrap:wrap;} .sp{display:none;} }
@media (max-width:860px){
  .bar{padding:8px 12px 12px;}
  .acts,.fields{width:100%;}
  .acts :deep(.btn){flex:1;}
}
</style>
