<script setup>
const props = defineProps({
  modelValue: { type: Boolean, required: true },
  label: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <button type="button" role="switch" :aria-checked="modelValue" class="toggle" :class="{ on: modelValue }"
          @click="emit('update:modelValue', !modelValue)">
    <span class="box" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M4 8.2l2.6 2.6L12 5.4" /></svg></span>
    <span>{{ label }}</span>
  </button>
</template>

<style scoped>
.toggle{display:inline-flex;align-items:center;gap:8px;min-height:44px;border-radius:var(--r-ctrl);font-size:14px;color:var(--fg-dim);text-align:left;white-space:nowrap;cursor:pointer;transition:color .2s;}
.toggle:hover,.toggle.on{color:var(--fg);}
.box{width:16px;height:16px;flex:none;border:1px solid var(--fg-mute);border-radius:var(--r-ctrl);overflow:hidden;}
.box svg{display:block;width:16px;height:16px;margin:-1px;fill:none;stroke:var(--panel-2);stroke-width:2;visibility:hidden;}
.on .box{border-color:var(--fg);background:var(--fg);}
.on .box svg{visibility:visible;}
</style>
