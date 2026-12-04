<script setup>
// 틀린 변형과 반례. 풀이에 흔한 실수 하나를 넣은 변형의 바뀐 줄, 정답 풀이와 출력이 다른 가장 작은 입력, 두 출력을 보인다.
// 값은 파이프라인이 sandbox 에서 찾은 결과(S.mistake)다. 반례를 못 찾았으면 보이지 않는다.
import { computed, ref } from 'vue'
import AppButton from '../../ui/AppButton.vue'

const props = defineProps({
  S: { type: Object, required: true },
  // 입력 문자열을 직접 입력 실행으로 돌려 재생 목록에 넣는 함수(AiProblemLab). 없으면 단추를 숨긴다
  runInput: { type: Function, default: null },
})

const STATUS = {
  error: '실행 중 오류로 멈춤',
  timeout: '시간 안에 끝나지 않음',
  recursion: '재귀 한도를 넘음',
  'output-limit': '출력이 1MB 를 넘음',
}

const m = computed(() => (props.S && props.S.mistake) || null)
const shown = computed(() => (m.value && m.value.state === 'ok' && m.value.gate && m.value.gate.ok ? m.value : null))
const ce = computed(() => (shown.value ? shown.value.gate.counterexample : null))

/* 바뀐 줄과 그 앞뒤 한 줄. 떨어진 묶음 사이에는 생략 표시(gap)를 둔다 */
const diffRows = computed(() => {
  const d = shown.value ? shown.value.gate.diff || [] : []
  const keep = d.map((x, i) => x.kind !== 'same' || (d[i - 1] && d[i - 1].kind !== 'same') || (d[i + 1] && d[i + 1].kind !== 'same'))
  const rows = []
  d.forEach((x, i) => {
    if (!keep[i]) return
    if (rows.length && !keep[i - 1]) rows.push({ kind: 'gap', key: `g${i}` })
    rows.push({ ...x, key: i, no: x.kind === 'del' ? x.a : x.b })
  })
  return rows
})

const actualText = computed(() => {
  const c = ce.value
  if (!c) return ''
  return c.status === 'ok' ? c.actual : `${STATUS[c.status] || c.status}${c.actual ? `\n${c.actual}` : ''}`
})

const busy = ref(false)
async function replay() {
  if (!props.runInput || !ce.value || busy.value) return
  busy.value = true
  try {
    await props.runInput(ce.value.input)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="m && m.state === 'loading'" class="ap-mistake muted-only" aria-label="틀린 변형">
    <span class="muted">흔한 실수를 넣은 코드와 그 반례를 찾고 있습니다</span>
  </section>
  <section v-else-if="shown" class="ap-mistake" aria-label="틀린 변형">
    <div class="row">
      <b>흔한 실수</b>
      <span class="muted">정답 풀이와 출력이 다른 가장 작은 입력 (검사한 입력 {{ shown.gate.tried }}개)</span>
    </div>
    <p v-if="shown.variant && shown.variant.idea" class="idea">{{ shown.variant.idea }}</p>
    <pre class="diff"><template v-for="r in diffRows" :key="r.key"><span v-if="r.kind === 'gap'" class="gap">...
</span><span v-else :class="r.kind"><span class="no">{{ r.no }}</span><span class="sign">{{ r.kind === 'add' ? '+' : r.kind === 'del' ? '-' : ' ' }}</span>{{ r.text }}
</span></template></pre>
    <div class="grid">
      <div>
        <div class="label">반례 입력</div>
        <pre>{{ ce.input }}</pre>
      </div>
      <div>
        <div class="label">정답 출력</div>
        <pre>{{ ce.expected }}</pre>
      </div>
      <div>
        <div class="label">틀린 코드의 출력</div>
        <pre class="wrong">{{ actualText }}</pre>
      </div>
    </div>
    <p v-if="shown.variant && shown.variant.why" class="why">{{ shown.variant.why }}</p>
    <div v-if="runInput" class="row">
      <AppButton variant="ghost" class="sm" :disabled="busy" @click="replay">{{ busy ? '실행 중' : '이 입력으로 재생' }}</AppButton>
      <span class="muted">정답 풀이를 이 입력으로 실행해 재생 목록 끝에 넣습니다</span>
    </div>
  </section>
</template>

<style scoped>
.ap-mistake { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.ap-mistake.muted-only { padding: 8px 14px; }
.row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.row b { font-family: var(--mono); font-size: 12px; letter-spacing: .04em; }
.muted { font-family: var(--mono); font-size: 12px; color: var(--fg-mute); }
.idea, .why { margin: 0; color: var(--fg-dim); }
pre { margin: 0; font-family: var(--mono); font-size: 12px; white-space: pre-wrap; word-break: break-all; max-height: 180px; overflow: auto; background: var(--bg-2, transparent); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; }
.diff .no { display: inline-block; min-width: 3ch; color: var(--fg-mute); margin-right: 6px; text-align: right; }
.diff .sign { display: inline-block; width: 2ch; }
.diff .add { color: var(--acc); }
.diff .del { color: var(--fg-mute); text-decoration: line-through; }
.diff .gap { color: var(--fg-mute); }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; }
.label { font-family: var(--mono); font-size: 11px; color: var(--fg-mute); margin-bottom: 4px; }
.wrong { border-color: var(--acc); }
</style>
