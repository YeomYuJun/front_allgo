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
.tabs-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0;}
.tabs-list{display:flex;gap:4px;min-width:0;overflow-x:auto;scrollbar-width:none;}
.tabs-panel{min-width:0;}
.tabs-list button{min-height:44px;padding:0 12px;border-radius:var(--r-ctrl);white-space:nowrap;font-weight:500;color:var(--fg-mute);cursor:pointer;transition:background .2s,color .2s;}
.tabs-list button:hover{color:var(--fg);}
.tabs-list button.on{background:var(--row-on);color:var(--fg);font-weight:600;}
.tabs-list button:focus-visible{outline-offset:-2px;}
.cnt{font-variant-numeric:tabular-nums;font-size:13px;color:var(--fg-mute);margin-left:8px;}
.tabs-line .tabs-head{padding:12px 12px 0;}
.tabs-line .tabs-list button{font-size:16px;}
.tabs-seg .tabs-list button{font-size:14px;background:var(--fill);}
.tabs-seg .tabs-list button.on{background:var(--fill-on);}
</style>
