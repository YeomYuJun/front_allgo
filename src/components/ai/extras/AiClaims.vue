<script setup>
// 불변식. 키트 게이트가 예제와 무작위 입력의 모든 rec 프레임에서 평가해 한 번도 거짓이 아니었던 식만 보인다.
// 목록은 게이트 결과(S.gates.C.claims)에서 읽는다. 모델 호출과 sandbox 실행이 없다.
import { computed } from 'vue'

const props = defineProps({
  S: { type: Object, required: true },
})

const result = computed(() => {
  const S = props.S
  const c = S && S.record === 'kit' && S.gates && S.gates.C ? S.gates.C.claims : null
  return c && Array.isArray(c.kept) && c.kept.length ? c : null
})

/* 검사한 입력 설명. 예: 예제 2개와 무작위 입력 30개 */
const inputsText = computed(() => {
  const n = (result.value && result.value.inputs) || {}
  const parts = []
  if (n.examples) parts.push(`예제 ${n.examples}개`)
  if (n.random) parts.push(`무작위 입력 ${n.random}개`)
  return parts.join('와 ')
})
</script>

<template>
  <section v-if="result" class="ap-claims" aria-label="불변식">
    <div class="row">
      <b>불변식</b>
      <span class="muted">검사한 모든 입력에서 성립<template v-if="inputsText"> ({{ inputsText }})</template></span>
    </div>
    <ul>
      <li v-for="c in result.kept" :key="c.index">
        <p>{{ c.text }}</p>
        <code>{{ c.expr }}</code>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.ap-claims { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.row b { font-family: var(--mono); font-size: 12px; letter-spacing: .04em; }
.muted { font-family: var(--mono); font-size: 12px; color: var(--fg-mute); }
ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
li { border-left: 3px solid var(--acc); padding-left: 10px; color: var(--fg-dim); }
code { font-family: var(--mono); font-size: 12px; color: var(--fg-mute); }
</style>
