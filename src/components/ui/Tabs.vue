<script setup>
import { ref, useId } from 'vue'

const props = defineProps({
  modelValue: { type: [String, Number], required: true },
  options: { type: Array, required: true }, // [{value,label,count?}]
  label: { type: String, default: '' }, // tablist aria-label
  variant: { type: String, default: 'line', validator: (v) => ['line', 'seg'].includes(v) },
})
const emit = defineEmits(['update:modelValue'])

const base = useId()
const tabEls = ref([])
const tabId = (i) => `${base}-tab-${i}`
const panelId = `${base}-panel`

function select(i, focus) {
  const o = props.options[i]
  if (!o) return
  if (o.value !== props.modelValue) emit('update:modelValue', o.value)
  if (focus) tabEls.value[i]?.focus()
}

// 좌우 화살표는 양 끝에서 반대쪽으로 넘어가고, Home/End 는 처음/끝 탭으로 이동한다.
function onKeydown(e, i) {
  const n = props.options.length
  let next = -1
  if (e.key === 'ArrowRight') next = (i + 1) % n
  else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = n - 1
  if (next < 0) return
  e.preventDefault()
  select(next, true)
}
</script>

<template>
  <div class="tabs" :class="`tabs-${variant}`">
    <div class="tabs-head">
      <div class="tabs-list" role="tablist" :aria-label="label || undefined">
        <button v-for="(o, i) in options" :key="o.value" ref="tabEls" type="button" role="tab"
                :id="tabId(i)" :aria-selected="o.value === modelValue" :aria-controls="panelId"
                :tabindex="o.value === modelValue ? 0 : -1" :class="{ on: o.value === modelValue }"
                @click="select(i, false)" @keydown="onKeydown($event, i)">
          {{ o.label }}<span v-if="o.count != null && o.count !== ''" class="cnt">{{ o.count }}</span>
        </button>
      </div>
      <slot name="end" />
    </div>
    <div class="tabs-panel" role="tabpanel" :id="panelId"
         :aria-labelledby="tabId(Math.max(0, options.findIndex((o) => o.value === modelValue)))">
      <slot :value="modelValue" />
    </div>
  </div>
</template>

<style scoped>
.tabs{min-width:0;}
.tabs-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;min-width:0;}
.tabs-list{display:flex;min-width:0;}
.tabs-panel{min-width:0;}
.tabs-list button{cursor:pointer;white-space:nowrap;transition:color .2s,border-color .2s,background .2s;}
.tabs-list button:focus-visible{outline:2px solid var(--acc);outline-offset:-2px;}
.cnt{font-family:var(--mono);font-size:11px;color:var(--fg-mute);margin-left:6px;}

.tabs-line .tabs-head{border-bottom:1px solid var(--line);padding:0 14px;}
.tabs-line .tabs-list{gap:4px;overflow-x:auto;}
.tabs-line .tabs-list button{font-family:var(--sans);font-size:13px;font-weight:500;color:var(--fg-dim);background:transparent;border:0;border-bottom:2px solid transparent;padding:13px 12px 12px;}
.tabs-line .tabs-list button:hover{color:var(--fg);}
.tabs-line .tabs-list button.on{color:var(--fg);border-bottom-color:var(--acc);}

.tabs-seg .tabs-list{gap:6px;flex-wrap:wrap;}
.tabs-seg .tabs-list button{font-family:var(--mono);font-size:12px;color:var(--fg-dim);background:transparent;border:1px solid var(--line);border-radius:7px;padding:9px 12px;}
.tabs-seg .tabs-list button:hover{color:var(--fg);}
.tabs-seg .tabs-list button.on{color:var(--acc);border-color:color-mix(in srgb,var(--acc) 40%,transparent);background:var(--acc-ghost);}
</style>
