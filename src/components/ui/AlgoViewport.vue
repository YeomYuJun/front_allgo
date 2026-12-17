<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'

const props = defineProps({
  // 첫 방문 시 캔버스 위에 한 번 보여 줄 조작 안내 (없으면 그리지 않음)
  hint: { type: String, default: '' },
  ariaLabel: { type: String, default: '인터랙티브 수학 시각화 캔버스' },
  // 'default'(540px) | 'tall'(뷰포트 높이 기반 확대)
  size: { type: String, default: 'default' },
})

const canvasHost = ref(null)
const showHint = ref(false)
const route = useRoute()

const hintKey = () => `agm-hint:${route.path}`

onMounted(() => {
  if (!props.hint) return
  try {
    if (!localStorage.getItem(hintKey())) showHint.value = true
  } catch { /* storage unavailable: skip hint */ }
  // 누르지 않아도 8초 뒤에는 안내를 걷어 그림을 가리지 않게 한다
  if (showHint.value) setTimeout(() => { showHint.value = false }, 8000)
})

function dismissHint() {
  if (!showHint.value) return
  showHint.value = false
  try { localStorage.setItem(hintKey(), '1') } catch { /* ignore */ }
}

defineExpose({ canvasHost })
</script>

<template>
  <div class="vp">
    <div class="vp-bar">
      <div class="expr"><slot name="expr" /></div>
      <div class="right"><slot name="bar-right" /></div>
    </div>
    <slot name="notice" />
    <div ref="canvasHost" class="vp-canvas grab" :class="{ tall: size === 'tall' }" role="img" :aria-label="ariaLabel" @pointerdown.capture="dismissHint">
      <slot />
      <transition name="hintfade">
        <div v-if="showHint" class="vp-hint-overlay" aria-hidden="true">
          <span class="pill">{{ hint }}</span>
        </div>
      </transition>
    </div>
    <div v-if="$slots.status || $slots.legend" class="vp-foot">
      <div class="vp-status"><slot name="status" /></div>
      <div class="vp-legend"><slot name="legend" /></div>
    </div>
  </div>
</template>

<style scoped>
.vp-bar{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 24px;}
.expr{font-family:var(--serif);font-style:italic;font-size:18px;line-height:1.4;color:var(--fg);}
.right{display:flex;align-items:center;gap:16px;}
.vp-canvas{position:relative;height:540px;background:var(--panel);}
.vp-canvas.tall{height:min(72vh,760px);}
.vp-canvas.grab{cursor:grab;}
.vp-canvas.grab:active{cursor:grabbing;}
.vp-canvas :deep(canvas){position:absolute;inset:0;width:100%;height:100%;}
.vp-foot{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;padding:12px 24px;}
.vp-status{font-family:var(--num);font-variant-numeric:tabular-nums;font-size:14px;color:var(--fg-dim);display:grid;gap:4px;min-width:0;}
.vp-status :deep(b){font-weight:600;color:var(--fg);}
.vp-legend{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;}
.vp-hint-overlay{position:absolute;inset:auto 0 24px;z-index:3;display:grid;place-items:center;padding:0 16px;pointer-events:none;}
.vp-hint-overlay .pill{font-size:14px;color:var(--fg);background:var(--glass-strong);border-radius:var(--r-ctrl);padding:8px 16px;}
.hintfade-enter-active,.hintfade-leave-active{transition:opacity .35s;}
.hintfade-enter-from,.hintfade-leave-to{opacity:0;}
@media (max-width:860px){ .vp-canvas{height:420px;} .vp-bar,.vp-foot{padding:12px 16px;} }
</style>
