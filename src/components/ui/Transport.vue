<script setup>
import { computed } from 'vue'
import AppButton from './AppButton.vue'
import RangeField from './RangeField.vue'

// 재생 조작 묶음(실행, 재생, 멈춤, 한 단계, 처음으로, 속도). 동작은 emit 으로만 넘긴다.
const props = defineProps({
  withRun: { type: Boolean, default: false },
  runDisabled: { type: Boolean, default: false },
  runPrimary: { type: Boolean, default: false }, // true 면 실행을, 아니면 재생을 강조한다
  withReset: { type: Boolean, default: true },
  toggle: { type: Boolean, default: false }, // 재생과 멈춤을 playing 에 따라 버튼 하나로 바꿔 보여 준다
  playing: { type: Boolean, default: false },
  stepDisabled: { type: Boolean, default: false },
  withBack: { type: Boolean, default: false }, // 이전 단계 버튼을 둔다
  speed: { type: Number, default: null },
  speedMin: { type: Number, default: 1 },
  speedMax: { type: Number, default: 30 },
  speedStep: { type: Number, default: 1 },
  speedLabel: { type: String, default: '속도' },
  bar: { type: Boolean, default: false },
  inline: { type: Boolean, default: false }, // 무대 조작대의 둘째 줄 모양. 버튼은 모두 보조 모양이다
})
const emit = defineEmits(['run', 'play', 'pause', 'back', 'step', 'reset', 'update:speed'])

const side = computed(() => (props.inline ? 'plain' : 'ghost'))
const runVariant = computed(() => (props.withRun && props.runPrimary ? 'primary' : 'ghost'))
const playVariant = computed(() => (props.inline || (props.withRun && props.runPrimary) ? side.value : 'primary'))
</script>

<template>
  <div class="transport" :class="{ bar, inline }">
    <div class="tp-btns">
      <span v-if="withRun" class="tp-run">
        <AppButton :variant="runVariant" :disabled="runDisabled" @click="emit('run')">실행</AppButton>
      </span>
      <template v-if="toggle">
        <AppButton v-if="!playing" :variant="playVariant" class="tp-play" @click="emit('play')">재생</AppButton>
        <AppButton v-else :variant="playVariant" class="tp-play" @click="emit('pause')">멈춤</AppButton>
      </template>
      <template v-else>
        <AppButton :variant="playVariant" class="tp-play" @click="emit('play')">재생</AppButton>
        <AppButton :variant="side" @click="emit('pause')">멈춤</AppButton>
      </template>
      <AppButton v-if="withBack" :variant="side" @click="emit('back')">이전 단계</AppButton>
      <AppButton :variant="side" :disabled="stepDisabled" @click="emit('step')">{{ withBack ? '다음 단계' : '한 단계' }}</AppButton>
      <AppButton v-if="withReset" :variant="side" @click="emit('reset')">처음으로</AppButton>
    </div>
    <!-- 프레임 스크러버 등 버튼과 속도 사이에 들어갈 요소 -->
    <slot name="scrubber" />
    <RangeField v-if="speed !== null" class="tp-speed" :inline="inline || bar" :model-value="speed" :min="speedMin" :max="speedMax"
      :step="speedStep" :label="speedLabel" @update:model-value="(v) => emit('update:speed', v)" />
  </div>
</template>

<style scoped>
.transport{display:flex;flex-direction:column;gap:12px;container:transport / inline-size;}
.tp-btns{display:flex;gap:8px;flex-wrap:wrap;}
.tp-btns :deep(.btn){padding:0 12px;}
.tp-run{display:contents;}
/* 다섯 버튼이 한 줄에 들어가지 않는 폭이면 실행을 첫 줄에 두고 재생 버튼 넷을 둘째 줄에 모은다 */
@container transport (max-width: 420px){
  .tp-run{display:flex;flex-basis:100%;}
}
/* 재생과 멈춤이 바뀔 때 옆 버튼이 밀리지 않게 한다 */
.tp-play{min-width:72px;}
.transport.bar,.transport.inline{flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px 24px;container:none;}
.transport.bar{padding:12px 24px;background:var(--panel-2);}
@media (max-width:860px){
  .inline,.inline .tp-btns{width:100%;}
  .inline .tp-btns :deep(.btn){flex:1;}
  .transport.bar{padding:8px 12px 12px;}
}
</style>
