<script setup>
import { computed } from 'vue'
import AppButton from './AppButton.vue'
import RangeField from './RangeField.vue'

// 재생 컨트롤 묶음(Run / Play / Pause / Step / Reset + Speed). 동작은 emit 으로만 넘긴다.
// toggle 이면 playing 값에 따라 Play 와 Pause 를 버튼 하나로 바꿔 보여 준다.
// primary 는 한 번에 하나: runPrimary 가 true 면 Run, 아니면 Play.
// withBack 이면 Step 앞에 한 프레임 뒤로 가는 Back 버튼을 둔다.
const props = defineProps({
  withRun: { type: Boolean, default: false },
  runDisabled: { type: Boolean, default: false },
  runPrimary: { type: Boolean, default: false },
  withReset: { type: Boolean, default: true },
  toggle: { type: Boolean, default: false },
  playing: { type: Boolean, default: false },
  stepDisabled: { type: Boolean, default: false },
  withBack: { type: Boolean, default: false },
  speed: { type: Number, default: null },
  speedMin: { type: Number, default: 1 },
  speedMax: { type: Number, default: 30 },
  speedStep: { type: Number, default: 1 },
  speedLabel: { type: String, default: 'Speed (step/s)' },
  bar: { type: Boolean, default: false },
})
const emit = defineEmits(['run', 'play', 'pause', 'back', 'step', 'reset', 'update:speed'])

const runVariant = computed(() => (props.withRun && props.runPrimary ? 'primary' : 'ghost'))
const playVariant = computed(() => (props.withRun && props.runPrimary ? 'ghost' : 'primary'))
</script>

<template>
  <div class="transport" :class="{ bar }">
    <div class="tp-btns">
      <span v-if="withRun" class="tp-run">
        <AppButton :variant="runVariant" :disabled="runDisabled" @click="emit('run')">Run</AppButton>
      </span>
      <template v-if="toggle">
        <AppButton v-if="!playing" :variant="playVariant" class="tp-play" @click="emit('play')">Play</AppButton>
        <AppButton v-else :variant="playVariant" class="tp-play" @click="emit('pause')">Pause</AppButton>
      </template>
      <template v-else>
        <AppButton :variant="playVariant" class="tp-play" @click="emit('play')">Play</AppButton>
        <AppButton variant="ghost" @click="emit('pause')">Pause</AppButton>
      </template>
      <AppButton v-if="withBack" variant="ghost" @click="emit('back')">Back</AppButton>
      <AppButton variant="ghost" :disabled="stepDisabled" @click="emit('step')">Step</AppButton>
      <AppButton v-if="withReset" variant="ghost" @click="emit('reset')">Reset</AppButton>
    </div>
    <!-- 프레임 스크러버 등 버튼과 속도 사이에 들어갈 요소 -->
    <slot name="scrubber" />
    <RangeField v-if="speed !== null" class="tp-speed" :model-value="speed" :min="speedMin" :max="speedMax"
      :step="speedStep" :label="speedLabel" @update:model-value="(v) => emit('update:speed', v)" />
  </div>
</template>

<style scoped>
.transport{display:flex;flex-direction:column;gap:18px;container:transport / inline-size;}
.tp-btns{display:flex;gap:8px;flex-wrap:wrap;}
.tp-btns :deep(.btn){padding-left:12px;padding-right:12px;}
.tp-run{display:contents;}
/* 다섯 버튼이 한 줄에 들어가지 않는 폭이면 Run 을 첫 줄에 두고 재생 버튼 넷을 둘째 줄에 모은다 */
@container transport (max-width: 359px){
  .tp-run{display:flex;flex-basis:100%;}
}
.tp-play{min-width:92px;}
.transport.bar{flex-direction:row;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:12px 18px;border-top:1px solid var(--line);background:var(--panel);}
.transport.bar .tp-btns :deep(.btn){padding:9px 14px;}
.transport.bar .tp-speed{flex:0 1 200px;}
</style>
