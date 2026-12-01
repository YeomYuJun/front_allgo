<script setup>
defineProps({
  steps: { type: Array, required: true }, // [{label, state}] state: 'done' | 'now' | 'fail' | ''
  label: { type: String, default: '' }, // ol aria-label
})
</script>

<template>
  <ol class="steps" :aria-label="label || undefined">
    <li v-for="(s, i) in steps" :key="i" :class="s.state || undefined"
        :aria-current="s.state === 'now' ? 'step' : undefined">
      <span class="dot" aria-hidden="true"></span>
      <span class="lbl">{{ s.label }}</span>
      <span v-if="i < steps.length - 1" class="bar" aria-hidden="true"></span>
    </li>
  </ol>
</template>

<style scoped>
.steps{list-style:none;display:flex;align-items:center;gap:12px;margin:0;padding:0;min-width:0;}
.steps li{display:flex;align-items:center;gap:10px;flex:1;min-width:0;}
.steps li:last-child{flex:none;}
.dot{width:10px;height:10px;border-radius:50%;border:1.5px solid var(--line-2);flex:none;}
.lbl{font-size:13px;color:var(--fg-mute);white-space:nowrap;}
.bar{flex:1;height:2px;border-radius:2px;background:var(--line);min-width:20px;}
.done .dot{background:var(--acc);border-color:var(--acc);}
.done .lbl{color:var(--fg-dim);}
.done .bar{background:color-mix(in srgb,var(--acc) 50%,transparent);}
.now .dot{border-color:var(--acc);box-shadow:0 0 0 4px var(--acc-ghost);}
.now .lbl{color:var(--acc);font-weight:600;}
.fail .dot{background:var(--danger);border-color:var(--danger);}
.fail .lbl{color:var(--danger);font-weight:600;}
</style>
