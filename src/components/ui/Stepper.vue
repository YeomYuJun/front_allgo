<script setup>
defineProps({
  steps: { type: Array, required: true }, // [{label, state, part?}] state: 'done' | 'now' | 'fail' | ''. part 는 지금 단계가 진행된 만큼(0~1). 없으면 막대 대신 원이 깜박인다
  label: { type: String, default: '' }, // ol aria-label
})
</script>

<template>
  <ol class="steps" :aria-label="label || undefined">
    <li v-for="(s, i) in steps" :key="i" :class="[s.state, { wait: s.state === 'now' && s.part == null }]"
        :aria-current="s.state === 'now' ? 'step' : undefined">
      <span class="dot" aria-hidden="true"></span>
      <span class="lbl">{{ s.label }}</span>
      <span v-if="i < steps.length - 1" class="bar" :style="{ '--part': s.state === 'done' ? 1 : (s.state === 'now' && s.part) || 0 }" aria-hidden="true"></span>
    </li>
  </ol>
</template>

<style scoped>
.steps{list-style:none;display:flex;align-items:center;gap:12px;margin:0;padding:0;min-width:0;font-size:14px;color:var(--fg-mute);}
.steps li{display:flex;align-items:center;gap:12px;flex:1;min-width:0;}
.steps li:last-child{flex:none;}
.dot{width:12px;height:12px;border-radius:50%;border:2px solid var(--fg-mute);flex:none;transition:background .3s,border-color .3s;}
.lbl{white-space:nowrap;}
.bar{position:relative;flex:1;min-width:16px;height:2px;background:var(--line-2);overflow:hidden;}
.bar::before{content:"";position:absolute;inset:0;background:var(--acc);transform:scaleX(var(--part));transform-origin:0 50%;transition:transform .4s linear;}
.done{color:var(--fg-dim);}
.done .dot{background:var(--acc);border-color:var(--acc);}
.now{color:var(--fg);font-weight:600;}
.now .dot{background:var(--acc);border-color:var(--acc);}
.wait .dot{animation:beat 1.2s infinite;}
.fail{color:var(--danger);font-weight:600;}
.fail .dot{background:var(--danger);border-color:var(--danger);}
@keyframes beat{50%{background:transparent;}}
@media (prefers-reduced-motion:reduce){ .wait .dot{animation:none;} .bar::before{transition:none;} }
</style>
