<script setup>
defineProps({
  modelValue: { type: [String, Number], required: true },
  items: { type: Array, required: true }, // [{key,label,eq?}]
})
defineEmits(['update:modelValue'])
</script>

<template>
  <div class="fnlist" role="group">
    <button v-for="it in items" :key="it.key" type="button" class="fnrow"
            :class="{ on: it.key === modelValue }" :aria-pressed="it.key === modelValue"
            @click="$emit('update:modelValue', it.key)">
      <span class="nm">{{ it.label }}</span>
      <span v-if="it.eq" class="ex">{{ it.eq }}</span>
    </button>
  </div>
</template>

<style scoped>
.fnlist{display:flex;flex-direction:column;gap:4px;}
.fnrow{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:0 12px;border-radius:var(--r-ctrl);width:100%;text-align:left;color:var(--fg-dim);transition:background .2s,color .2s;}
.fnrow:hover{color:var(--fg);}
.fnrow.on{background:var(--fill-on);color:var(--fg);}
.nm{font-size:14px;}
.on .nm{font-weight:600;}
.ex{font-size:14px;color:var(--fg-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46%;text-align:right;}
</style>
