<script setup>
// 다음에 바뀔 칸 맞히기. 주 구성 요소의 칸이 하나만 바뀌는 프레임 직전에서 재생을 멈추고, 다음에 바뀔 칸을 캔버스에서 고르게 한 뒤
// 기록의 실제 변화와 대조한다. 키트 렌더러(2차원 'kit', 3차원 무대 'stage')로 그릴 때만 동작한다(기존 렌더러는 hit, sceneAt 이 없다). 모델 호출이 없다.
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import AppButton from '../../ui/AppButton.vue'
import { findCandidates, nextCandidate, isAnswer, srcLabel } from '@allgomath/scenekit/scene/predict.js'

const props = defineProps({
  S: { type: Object, required: true },
  lab: { type: Object, default: null },
  renderer: { type: Object, default: null },
  canvas: { type: Object, default: null },
  stat: { type: Object, default: null },
})

// 후보를 찾을 때 장면을 만들어 볼 최대 프레임 수
const MAX_SCAN = 3000

const on = ref(false)
// mode: idle(질문 없음), ask(칸을 고르는 중), shown(결과를 보여 주는 중)
const ui = reactive({ mode: 'idle', message: '', result: null, right: 0, total: 0, count: 0, truncated: false })
let cache = null
let question = null
let listening = null

const usable = computed(() => !!props.lab && !!props.renderer)
const kitDrawn = () => !!props.renderer && (typeof props.renderer.current !== 'function' || ['kit', 'stage'].includes(props.renderer.current()))

/* 지금 재생 중인 기록의 후보. 렌더러, 기록 방식, 구성, 프레임 수가 같으면 다시 찾지 않는다 */
function candidates() {
  const total = props.stat && Number.isInteger(props.stat.total) ? props.stat.total : 0
  const sig = { r: props.renderer, record: props.S.record, comp: props.S.composition, envs: props.S.envelopes, total }
  if (cache && Object.keys(sig).every((k) => cache.sig[k] === sig[k])) return cache.cands
  const cands = findCandidates((k) => props.renderer.sceneAt(k) || [], total, { maxScan: MAX_SCAN })
  cache = { sig, cands }
  ui.count = cands.length
  ui.truncated = total > MAX_SCAN
  return cands
}

function reset() {
  question = null
  ui.mode = 'idle'
  ui.result = null
  ui.message = ''
}

function toggle() {
  on.value = !on.value
  stopListening()
  reset()
  if (on.value) ask()
}

/* 다음 질문: 후보 프레임 바로 앞으로 옮겨 멈추고 칸 고르기를 기다린다 */
function ask() {
  stopListening()
  ui.result = null
  if (!kitDrawn()) {
    ui.mode = 'idle'
    ui.message = '키트 렌더러로 그릴 때만 칸을 고를 수 있습니다. 개발 서버에서는 주소에 ?renderer=kit 를 붙여 주세요.'
    return
  }
  const head = props.stat && Number.isInteger(props.stat.frame) ? props.stat.frame : 0
  const c = nextCandidate(candidates(), head)
  if (!c) { ui.mode = 'idle'; ui.message = '이 기록에는 칸 하나만 바뀌는 단계가 없습니다.'; return }
  question = { ...c, total: props.stat ? props.stat.total : null }
  props.lab.seek(c.k - 1)
  ui.mode = 'ask'
  ui.message = `${c.k - 1}번째 단계에서 멈췄습니다. 다음 단계에서 값이 바뀌는 칸을 그림에서 눌러 주세요.`
  listen()
}

function listen() {
  const el = props.canvas
  if (!el) { ui.message = '그림을 찾지 못했습니다.'; ui.mode = 'idle'; return }
  const fn = (e) => pick(e, el)
  el.addEventListener('click', fn)
  // 3차원 무대는 재생 캔버스 위에 겹친 캔버스라 커서도 그쪽에 준다(클릭은 무대가 재생 캔버스로 다시 보낸다)
  const cover = el.parentElement ? el.parentElement.querySelector('canvas.sk-stage') : null
  for (const c of [el, cover]) if (c) c.style.cursor = 'crosshair'
  listening = { el, fn, cover }
}

function stopListening() {
  if (!listening) return
  listening.el.removeEventListener('click', listening.fn)
  listening.el.style.cursor = ''
  if (listening.cover) listening.cover.style.cursor = ''
  listening = null
}

function pick(e, el) {
  if (!question || ui.mode !== 'ask') return
  const rect = el.getBoundingClientRect()
  const got = props.renderer.hit(e.clientX - rect.left, e.clientY - rect.top)
  if (!got) { ui.message = '값이 있는 칸을 눌러 주세요.'; return }
  stopListening()
  const ok = isAnswer(got, question.src)
  ui.total++
  if (ok) ui.right++
  ui.result = { ok, picked: srcLabel(got), actual: srcLabel(question.src), before: question.before, after: question.after }
  ui.mode = 'shown'
  ui.message = ''
  // 실제 변화가 보이도록 그 단계로 옮긴다. 지금 상태 줄의 줄 번호가 그 변화를 기록한 줄이다
  props.lab.seek(question.k)
}

// 다른 예제로 바꾸거나 기록이 바뀌면 진행 중인 질문을 그만둔다
watch(() => [props.renderer, props.canvas, props.S.envelopes, props.S.composition, props.stat && props.stat.total], () => {
  if (question && props.stat && props.stat.total !== question.total) {
    stopListening(); reset(); ui.message = '재생하는 예제가 바뀌었습니다. 질문을 다시 시작해 주세요.'
  }
  if (!props.canvas) stopListening()
})

onBeforeUnmount(stopListening)
</script>

<template>
  <section v-if="usable" class="ap-predict" aria-label="다음에 바뀔 칸 맞히기">
    <div class="row">
      <b>다음에 바뀔 칸 맞히기</b>
      <span v-if="on && ui.total" class="score">맞힘 {{ ui.right }} / {{ ui.total }}</span>
      <AppButton variant="ghost" class="sm toggle" @click="toggle">{{ on ? '끄기' : '켜기' }}</AppButton>
    </div>
    <template v-if="on">
      <p v-if="ui.message" class="msg" aria-live="polite">{{ ui.message }}</p>
      <div v-if="ui.result" class="result" :class="{ ok: ui.result.ok }" aria-live="polite">
        <p>{{ ui.result.ok ? '맞았습니다.' : '다른 칸이 바뀌었습니다.' }}<template v-if="!ui.result.ok"> 고른 칸: {{ ui.result.picked }}</template></p>
        <p>바뀐 칸: <b>{{ ui.result.actual }}</b> {{ ui.result.before }} → {{ ui.result.after }}</p>
      </div>
      <div class="row">
        <AppButton v-if="ui.mode !== 'ask'" class="sm" @click="ask">{{ ui.total ? '다음 질문' : '질문 시작' }}</AppButton>
        <AppButton v-else variant="ghost" class="sm" @click="ask">건너뛰기</AppButton>
        <span v-if="ui.count" class="muted">질문할 수 있는 단계 {{ ui.count }}개<template v-if="ui.truncated"> (앞 {{ MAX_SCAN }}단계에서)</template></span>
      </div>
    </template>
  </section>
</template>

<style scoped>
.ap-predict { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.row b { font-family: var(--num); font-size: 12px; letter-spacing: .04em; }
.score, .muted { font-family: var(--num); font-size: 12px; color: var(--fg-mute); }
.sm { padding: 7px 12px; }
.toggle { margin-left: auto; }
.msg { color: var(--fg-dim); }
.result { border-left: 3px solid var(--line); padding-left: 10px; color: var(--fg-dim); }
.result.ok { border-left-color: var(--acc); }
.result b { font-family: var(--num); color: var(--fg); }
</style>
