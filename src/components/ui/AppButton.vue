<script setup>
defineProps({
  variant: { type: String, default: 'primary' }, // 'primary' | 'ghost'
  disabled: { type: Boolean, default: false },
})
</script>

<template>
  <button type="button" class="btn" :class="variant === 'ghost' ? 'btn-ghost' : 'btn-primary'" :disabled="disabled">
    <slot />
  </button>
</template>

<style scoped>
.btn{font-family:var(--mono);font-size:12px;letter-spacing:.02em;padding:13px 18px;border-radius:8px;cursor:pointer;border:1px solid transparent;display:inline-flex;align-items:center;gap:9px;transition:transform .15s,background .2s,border-color .2s,box-shadow .2s;justify-content:center;}
.btn:disabled{opacity:.5;cursor:not-allowed;}
.btn-primary{background:var(--acc);color:var(--bg);font-weight:700;max-width:200px;}
.btn-primary:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 8px 26px color-mix(in srgb,var(--acc) 22%,transparent);}
.btn-ghost{border-color:var(--line-2);color:var(--fg-dim);}
.btn-ghost:hover:not(:disabled){border-color:var(--acc);color:var(--acc);}
</style>
