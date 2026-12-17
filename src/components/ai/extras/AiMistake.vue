<script setup>
// AI Feedback. "흔한 실수 찾기" 를 누르면 풀이에 흔한 실수 하나를 넣은 변형을 요청하고,
// 바뀐 줄, 정답 풀이와 출력이 다른 가장 작은 입력, 두 출력, 이유를 보인다. 값은 파이프라인의 결과(S.mistake)다.
import { computed, ref, watch } from 'vue'
import AiPanel from '../AiPanel.vue'
import AppButton from '../../ui/AppButton.vue'

const props = defineProps({
  S: { type: Object, required: true },
  // 변형을 한 번 요청하는 함수
  askMistake: { type: Function, default: null },
  // 입력을 실행해 무대에서 재생하는 함수. { ok, why } 를 돌려준다. 없으면 버튼을 숨긴다
  playInput: { type: Function, default: null },
})

const STATUS = {
  error: '실행 중 오류로 멈춤',
  timeout: '시간 안에 끝나지 않음',
  recursion: '재귀 한도를 넘음',
  'output-limit': '출력이 1MB 를 넘음',
}

const m = computed(() => (props.S && props.S.mistake) || { state: 'idle' })
const shown = computed(() => (m.value.state === 'ok' && m.value.gate && m.value.gate.ok ? m.value : null))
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

const note = computed(() => {
  if (shown.value) return `정답 풀이와 출력이 다른 가장 작은 입력입니다. 입력 ${shown.value.gate.tried}개를 검사했습니다.`
  if (m.value.state === 'loading') return '흔한 실수를 넣은 코드와 그 코드가 틀리는 입력을 찾고 있습니다.'
  if (m.value.state === 'none') return '흔한 실수를 넣은 코드를 만들었지만, 그 코드가 틀리는 입력을 찾지 못했습니다.'
  if (m.value.state === 'fail') return `흔한 실수를 찾지 못했습니다. ${m.value.error || 'AI 서버에 연결하지 못했습니다'}.`
  return '흔한 실수를 하나 넣은 코드와, 그 코드가 틀린 답을 내는 가장 작은 입력을 찾습니다. 누를 때만 Claude에 요청합니다.'
})

// 결과에 실리는 입력은 2,000자에서 잘린다. 잘린 입력은 실행해도 같은 입력이 아니다
const cut = computed(() => !!ce.value && Number.isInteger(ce.value.bytes) && new TextEncoder().encode(String(ce.value.input)).length < ce.value.bytes)

const busy = ref(false)
// 마지막으로 누른 결과. why 는 무대에서 재생하지 못한 이유
const replayed = ref(null)
watch(ce, () => { replayed.value = null })
const replayNote = computed(() => {
  if (cut.value) return '입력이 2,000자를 넘어 일부만 보입니다. 이 입력은 무대에서 재생할 수 없습니다.'
  if (busy.value || !replayed.value) return '정답 풀이를 이 입력으로 실행해 무대에서 재생합니다.'
  return replayed.value.ok ? '무대의 예제 선택에 "내 입력"을 추가했습니다.' : replayed.value.why
})
async function replay() {
  if (!ce.value || busy.value) return
  busy.value = true
  try {
    replayed.value = await props.playInput(ce.value.input)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AiPanel title="AI Feedback" lang="en">
    <template v-if="askMistake && ['idle', 'loading', 'fail'].includes(m.state)" #action>
      <AppButton variant="ghost" :disabled="m.state === 'loading'" @click="askMistake()">{{ m.state === 'fail' ? '다시 시도' : '흔한 실수 찾기' }}</AppButton>
    </template>
    <p class="note" :class="{ bad: m.state === 'fail' }" role="status">{{ note }}</p>
    <template v-if="shown">
      <p v-if="shown.variant && shown.variant.idea" class="text">{{ shown.variant.idea }}</p>
      <pre class="diff" tabindex="0" aria-label="바뀐 줄"><template v-for="r in diffRows" :key="r.key"><span v-if="r.kind === 'gap'" class="gap">...</span><span v-else :class="r.kind"><b>{{ r.no }}</b><i>{{ r.kind === 'add' ? '+' : r.kind === 'del' ? '-' : ' ' }}</i>{{ r.text }}</span></template></pre>
      <div class="tri">
        <div><h3>틀리는 입력</h3><pre tabindex="0">{{ ce.input }}</pre></div>
        <div><h3>정답 출력</h3><pre>{{ ce.expected }}</pre></div>
        <div><h3>틀린 코드의 출력</h3><pre class="wrong">{{ actualText }}</pre></div>
      </div>
      <p v-if="shown.variant && shown.variant.why" class="text">{{ shown.variant.why }}</p>
      <div v-if="playInput" class="row">
        <AppButton variant="ghost" :disabled="busy || cut" @click="replay">{{ busy ? '실행 중' : '이 입력의 실행 기록 보기' }}</AppButton>
        <p class="note" :class="{ bad: !busy && replayed && !replayed.ok }" role="status">{{ replayNote }}</p>
      </div>
    </template>
  </AiPanel>
</template>

<style scoped>
.note{font-size:14px;line-height:1.7;color:var(--fg-mute);}
.note.bad{color:var(--danger);}
.text{font-size:16px;line-height:1.7;color:var(--fg-dim);}
h3{margin-bottom:8px;font-size:14px;font-weight:500;line-height:1.7;color:var(--fg-dim);}
pre{max-height:200px;margin:0;padding:12px 16px;overflow:auto;border:1px solid var(--line);border-radius:var(--r-ctrl);background:var(--panel);font-family:var(--mono);font-size:14px;line-height:1.7;color:var(--fg);}
.tri{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;}
.tri pre{white-space:pre-wrap;overflow-wrap:anywhere;}
.wrong{border-color:var(--danger);}
.diff{max-height:none;padding:12px 0;line-height:1.9;}
.diff span{display:block;width:max-content;min-width:100%;padding:0 16px;color:var(--fg-dim);}
.diff b{display:inline-block;min-width:24px;margin-right:12px;font-weight:400;text-align:right;color:var(--fg-mute);}
.diff i{display:inline-block;width:2ch;font-style:normal;}
.diff .del{background:var(--danger-ghost);color:var(--danger);}
.diff .add{background:var(--row-on);color:var(--fg);}
.diff .gap{color:var(--fg-mute);}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;}
.row .note{flex:1 1 240px;}
@media (max-width:860px){
  .tri{grid-template-columns:repeat(2,minmax(0,1fr));}
  .tri>div:first-child{grid-column:1/-1;}
  .diff{font-size:13px;}
}
</style>
