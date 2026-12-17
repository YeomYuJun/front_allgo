<script setup>
defineProps({
  items: { type: Array, required: true }, // [{k,v,acc?}]
  inline: { type: Boolean, default: false }, // 한 줄로 늘어놓는다(무대 위)
})
</script>

<template>
  <dl class="readout" :class="{ inline }">
    <div v-for="(it, i) in items" :key="i" class="it">
      <dt class="k">{{ it.k }}</dt>
      <dd class="v" :class="{ acc: it.acc }">{{ it.v }}</dd>
    </div>
  </dl>
</template>

<style scoped>
.readout{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;}
.k{font-size:13px;line-height:1.4;color:var(--fg-mute);}
.v{font-family:var(--num);font-variant-numeric:tabular-nums;font-size:18px;font-weight:600;line-height:1.4;color:var(--fg);}
.v.acc{color:var(--acc);}
.inline{display:flex;flex-wrap:wrap;gap:8px 24px;}
.inline .v{white-space:nowrap;}
@media (max-width:860px){ .inline{gap:4px 16px;} .inline .v{font-size:14px;} }
</style>
