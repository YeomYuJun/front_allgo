<script setup>
// 다음에 바뀔 칸 맞히기. 주 구성 요소의 칸이 하나만 바뀌는 프레임 직전에서 재생을 멈추고, 다음에 바뀔 칸을 캔버스에서 고르게 한 뒤
// 기록의 실제 변화와 대조한다. 키트 렌더러(2차원 'kit', 3차원 무대 'stage')로 그릴 때만 동작한다(기존 렌더러는 hit, sceneAt 이 없다). 모델 호출이 없다.
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import AiPanel from '../AiPanel.vue'
import AppButton from '../../ui/AppButton.vue'
import { findCandidates, nextCandidate, isAnswer, srcLabel } from '@allgomath/scenekit/scene/predict.js'

const props = defineProps({
  S: { type: Object, required: true },
  lab: { type: Object, default: null },
  renderer: { type: Object, default: null },
  canvas: { type: Object, default: null },
  stat: { type: Object, default: null },
  // 질문과 답을 보일 조작대 안의 자리. 없으면 패널 안에 보인다
  dock: { type: Object, default: null },
  // 무대로 스크롤하는 함수
  toStage: { type: Function, default: null },
})

// 후보를 찾을 때 장면을 만들어 볼 최대 프레임 수
const MAX_SCAN = 3000

const on = ref(false)
// 질문을 시작한 뒤에는 조작대에, 시작하지 못했으면 패널 안에 보인다
const docked = ref(false)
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
  docked.value = false
  if (!on.value) return
  ask()
  if (ui.mode !== 'ask') return
  docked.value = true
  if (props.toStage) props.toStage()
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
  <AiPanel v-if="usable" title="다음에 바뀔 칸 맞히기">
    <template #action><AppButton variant="ghost" class="toggle" @click="toggle">{{ on ? '끄기' : '켜기' }}</AppButton></template>
    <p class="note">다음 단계에서 바뀔 칸을 무대에서 골라 맞혀 봅니다.<template v-if="on && ui.count"> 질문할 수 있는 단계 {{ ui.count }}개<template v-if="ui.truncated"> (앞 {{ MAX_SCAN }}단계에서)</template></template></p>
    <p v-if="ui.total" class="score">맞힘 {{ ui.right }} / {{ ui.total }}</p>
    <!-- 질문은 무대를 보면서 답하므로 조작대에 붙인다 -->
    <Teleport :to="dock" :disabled="!dock || !docked">
      <div v-if="on" class="ask">
        <div class="say" role="status">
          <p v-if="ui.message">{{ ui.message }}</p>
          <p v-if="ui.result"><b>{{ ui.result.ok ? '맞았습니다.' : '다른 칸이 바뀌었습니다.' }}</b><template v-if="!ui.result.ok"> 고른 칸: {{ ui.result.picked }}.</template> 바뀐 칸: {{ ui.result.actual }}. 앞의 값 {{ ui.result.before }}, 새 값 {{ ui.result.after }}</p>
        </div>
        <AppButton variant="plain" @click="ask">{{ ui.mode === 'ask' ? '건너뛰기' : ui.total ? '다음 질문' : '질문 시작' }}</AppButton>
        <AppButton v-if="dock && docked" variant="plain" @click="toggle">질문 끄기</AppButton>
      </div>
    </Teleport>
  </AiPanel>
</template>

<style scoped>
.note{font-size:14px;line-height:1.7;color:var(--fg-mute);}
.score{font-variant-numeric:tabular-nums;font-size:16px;line-height:1.7;color:var(--fg-dim);}
.ask{display:flex;align-items:center;gap:8px;width:100%;}
.say{flex:1;min-width:0;font-size:14px;line-height:1.7;color:var(--fg-dim);}
.say b{font-weight:600;color:var(--fg);}
@media (max-width:860px){ .ask{flex-wrap:wrap;} .say{flex-basis:100%;} }
</style>
