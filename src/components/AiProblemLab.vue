<script setup>
import { ref, shallowRef, reactive, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import AppButton from './ui/AppButton.vue'
import Hint from './ui/Hint.vue'
import Tabs from './ui/Tabs.vue'
import CodeBlock from './ui/CodeBlock.vue'
import ListLink from './ui/ListLink.vue'
import RangeField from './ui/RangeField.vue'
import Readout from './ui/Readout.vue'
import SegControl from './ui/SegControl.vue'
import Stepper from './ui/Stepper.vue'
import ToggleControl from './ui/ToggleControl.vue'
import { MAX_REPAIRS, CUSTOM_INPUT_MAX } from '../composables/useAiPipeline.js'
import { aiSession } from '../composables/aiSession.js'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { RECENT_MAX } from '../lib/recentProblems.js'
import { createFrameLab } from '../lib/frameLab.js'
import { createStepLines } from '@allgomath/scenekit/trace/stepLine.js'
import { fmt } from '@allgomath/scenekit/scene/text.js'
import { createAutoRenderer, rendererSetting } from '@allgomath/scenekit/render/kitRenderer.js'
import { supportsLiveDom } from '@allgomath/scenekit/render/stage3d/liveDom.js'
import AiExtras from './ai/AiExtras.vue'
import AiPanel from './ai/AiPanel.vue'
import { TIME } from '../lib/motionTime.js'
import { createTurnstileWidget } from '../lib/turnstile.js'

// AI Problem Lab: 문제 입력 -> 단계 진행 -> 실행 기록 재생(docs/10, docs/12 4~6절).
// 실행 상태(pipe)는 페이지 밖에 있어 다른 페이지를 다녀와도 이어진다
const { api, demo, pipe, recent, saved } = aiSession()
const S = pipe.state

const LIMIT = { statement: 12000, sample: 4000, samples: 5 }

// ---------- 입력 ----------
const form = reactive({ url: '', statement: '', samples: [{ input: '', output: '' }], site: null, number: null, title: null })
function fillForm(p) {
  form.statement = p.statement
  form.samples = p.samples.map((s) => ({ input: s.input, output: s.output }))
  form.site = p.site || null; form.number = p.number || null; form.title = p.title || null
}
// 다른 페이지를 다녀온 뒤에도 "입력으로" 가 같은 문제를 보이게 한다
if (S.problem) fillForm(S.problem)
const fetchState = reactive({ busy: false, message: '', tone: 'neutral' })

const canStart = computed(() => {
  const st = form.statement.trim()
  if (!st || st.length > LIMIT.statement) return false
  if (!form.samples.length || form.samples.length > LIMIT.samples) return false
  return form.samples.every((s) => s.input.trim() && s.output.trim() && s.input.length <= LIMIT.sample && s.output.length <= LIMIT.sample)
})

function addSample() { if (form.samples.length < LIMIT.samples) form.samples.push({ input: '', output: '' }) }
function removeSample(i) { if (form.samples.length > 1) form.samples.splice(i, 1) }

function fillDemo() {
  if (!demo.value) return
  fillForm(demo.value)
}

async function fetchUrl() {
  const url = form.url.trim()
  if (!url || fetchState.busy) return
  fetchState.busy = true
  fetchState.message = ''
  try {
    const r = await api.fetchProblem(url)
    if (r.ok) {
      form.statement = r.statement
      form.samples = r.samples.length ? r.samples.slice(0, LIMIT.samples) : [{ input: '', output: '' }]
      form.site = r.site; form.number = r.number; form.title = r.title
      fetchState.tone = 'ok'
      fetchState.message = '가져온 문제와 예제를 확인한 뒤 시작해 주세요.'
    } else {
      fetchState.tone = 'warn'
      fetchState.message = r.error === 'UNSUPPORTED_SITE'
        ? '이 사이트는 아직 가져오기를 지원하지 않습니다. 문제와 예제를 붙여 넣어 주세요.'
        : `문제를 가져오지 못했습니다${r.reason ? ` (${r.reason})` : ''}. 문제와 예제를 붙여 넣어 주세요.`
    }
  } catch {
    fetchState.tone = 'bad'
    fetchState.message = 'AI 서버에 연결하지 못했습니다. 문제와 예제를 붙여 넣어 주세요.'
  } finally {
    fetchState.busy = false
  }
}

// ---------- 오늘 남은 새 문제 횟수 ----------
const Q = pipe.quota
const quotaOut = computed(() => Q.remaining === 0)
const quotaReset = computed(() => {
  const s = Q.resetInSec
  if (!s) return '한국 시간 자정에 초기화됩니다.'
  const h = Math.floor(s / 3600)
  const m = Math.max(1, Math.ceil((s % 3600) / 60))
  return `한국 시간 자정(${h ? `${h}시간 ` : ''}${m}분 뒤)에 초기화됩니다.`
})
onMounted(() => pipe.refreshQuota())

// 접수 보안 확인. 위젯은 입력 화면 밖에서도 지우지 않고 숨겨 두어 재시도 때 새 토큰을 받는다
const turnstile = createTurnstileWidget()
const turnstileEl = ref(null)
onMounted(() => { if (turnstile.enabled) turnstile.mount(turnstileEl.value) })
onBeforeUnmount(() => turnstile.remove())
// 입력 화면으로 돌아올 때마다 다시 읽는다(접수와 첫 단계 요청에서 줄어든다)
watch(() => S.phase, (p) => { if (p === 'input') pipe.refreshQuota() })

// runId: 끝내지 못하고 나간 실행의 번호. 이어서 쓰면 새 문제 횟수가 다시 줄지 않는다
function start(runId = null) {
  if (!canStart.value) return
  tab.value = 'statement'
  lang.value = 'js'
  feedback.open = false
  feedback.sent = false
  expanded.value = false
  resetCustom()
  pipe.start({
    statement: form.statement,
    samples: form.samples.map((s) => ({ input: s.input, output: s.output })),
    site: form.site, number: form.number, title: form.title,
  }, { turnstileToken: () => turnstile.take(), runId })
  toTop()
}

// 화면이 바뀔 때 맨 위로 올려 진행 단계 줄과 무대가 첫 화면에 들어오게 한다
async function toTop() {
  await nextTick()
  window.scrollTo(0, 0)
}

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// 입력 화면으로 나간다. 완료한 결과는 pipe.kept 에 남아 "최근 문제" 에서 바로 열린다
function backToInput(withNewSample = false) {
  resetCustom()
  pipe.leave()
  if (withNewSample) addSample()
  toTop()
}

// ---------- 최근 문제 ----------
const dayOf = (at) => new Date(at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })
const recentRows = computed(() => recent.items.map((e) => ({
  hash: e.hash,
  name: e.title || e.summary || e.statement.trim().slice(0, 80),
  meta: [e.number, e.at ? dayOf(e.at) : '', e.done ? '' : '분석을 끝내지 못함'].filter(Boolean).join(', '),
  action: e.done ? '다시 열기' : '이어서 분석',
})))
/* 이 탭에 결과가 남아 있으면 바로 열고, 아니면 같은 문제를 다시 접수한다 */
function openRecent(hash) {
  const here = pipe.kept.find((k) => k.hash === hash)
  if (here) { reopenResult(here.id); return }
  const e = saved.get(hash)
  if (!e) return
  fillForm(e)
  start(e.runId || null)
}
function reopenResult(id) {
  resetCustom()
  if (!pipe.reopen(id)) return
  tab.value = canReplay.value ? 'code' : 'statement'
  lang.value = S.python.state === 'ok' ? lang.value : 'js'
  feedback.open = false
  feedback.sent = false
  expanded.value = false
  toTop()
}

// ---------- 진행 ----------
const now = ref(Date.now())
let clock = null
onMounted(() => { clock = setInterval(() => { now.value = Date.now() }, 1000) })

const elapsed = computed(() => {
  if (!S.startedAt) return ''
  const sec = Math.max(0, Math.round(((S.finishedAt || now.value) - S.startedAt) / 1000))
  return sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${sec % 60}초`
})

const STAGE_ORDER = ['intake', 'analyze', 'solve', 'visualize']
const STAGE_LABEL = ['접수', '문제 분석', '풀이 작성과 검사', '시각화']
const progressText = computed(() => (S.progress ? ` (${S.progress.done} / ${S.progress.total})` : ''))
// 지금 단계의 선은 지금 하는 일의 진행 수만큼 찬다. 진행 수를 모르면 점만 깜박인다
const steps = computed(() => {
  const at = Math.max(0, STAGE_ORDER.indexOf(S.stage))
  return STAGE_LABEL.map((label, i) => {
    if (S.phase === 'done' || i < at) return { label, state: 'done' }
    if (i === at && S.phase === 'ended') return { label, state: 'fail' }
    if (i === at && S.phase === 'running') return { label, state: 'now', part: S.progress && S.progress.total ? S.progress.done / S.progress.total : undefined }
    return { label, state: '' }
  })
})
// 좁은 화면에서 막대 아래 줄에 쓰는 지금 단계의 이름
const stageName = computed(() => (S.phase === 'done' ? '' : STAGE_LABEL[Math.max(0, STAGE_ORDER.indexOf(S.stage))]))

const metaLine = computed(() => {
  if (S.phase === 'running') return `경과 ${elapsed.value}, ${S.activity}${progressText.value}`
  if (S.phase === 'done') return `완료, ${elapsed.value} 걸렸습니다${S.grade === 'PARTIAL' ? '. 기록을 줄여서 만들었습니다' : ''}`
  if (S.phase === 'ended') return `종료, ${elapsed.value} 걸렸습니다`
  return ''
})

// ---------- 이해한 내용 ----------
const correction = reactive({ open: false, text: '' })
function submitCorrection() {
  const t = correction.text.trim()
  if (!t) return
  correction.open = false
  correction.text = ''
  pipe.correct(t)
  toTop()
}

// 진행 중 격자 아래 문구: 현재 활동과 진행 수. 활동 문구가 비면 고정 문장을 쓴다
const skelCaption = computed(() => {
  if (!S.activity) return '풀이를 검사하고 있습니다. 끝나면 여기서 실행 기록을 재생합니다.'
  return `${S.activity}${progressText.value}`
})

const varRows = computed(() => (S.ir && Array.isArray(S.ir.vars) ? S.ir.vars : []).map((v) => ({
  name: v.name,
  range: v.type === 'string' || v.type === 'char'
    ? `${v.type === 'char' ? '문자' : '문자열'}${v.charset ? ` (${v.charset})` : ''}`
    : `${v.min ?? '?'} ~ ${v.max ?? '?'}${v.type === 'real' ? ' (실수)' : ''}`,
})))

const JUDGE_LABEL = { exact: '출력 문자열 일치', token: '공백으로 나눈 값이 모두 같으면 정답', float: '실수 오차 허용', special: '스페셜 저지: 정답을 판정하는 코드는 따로 검증하지 못했습니다' }

// ---------- 재생 ----------
const canvasRef = ref(null)
const sample = ref(0)
const speed = ref(6)
// 재생 화면의 보기 방식과 높이 배수. 키트 기록이고 WebGL2 가 되면 3차원 무대로 그린다
const viewMode = ref('3d')
const viewDepth = ref(1)
const viewKind = ref('')
const stat = ref({})
const playing = ref(false)
const expanded = ref(false)
let lab = null
let renderer = null
// 부가 화면(AiExtras)에 넘기는 재생 엔진과 렌더러
const labRef = shallowRef(null)
const rendererRef = shallowRef(null)
// 렌더러 설정. 개발 서버에서는 주소의 ?renderer= 가 우선한다
const RENDERER_SETTING = rendererSetting(import.meta.env.VITE_AI_RENDERER, typeof location !== 'undefined' ? location.search : '', import.meta.env.DEV)
// 캔버스에서 가리킨 노드의 출처 { name | view, at, line }
const hover = ref(null)

const canReplay = computed(() => S.phase === 'done' && S.envelopes.length > 0)
// 재생할 기록이 생기면 탭을 풀이 코드로 바꾼다. 그 뒤 사용자가 고른 탭은 건드리지 않는다
watch(canReplay, (v) => { if (v) tab.value = 'code' })

// ---------- 직접 입력 실행 ----------
// 검증된 풀이를 사용자가 넣은 입력으로 같은 sandbox 에서 돌린다. 실행 기록이 만들어지면 재생 목록 끝에 붙는다
const custom = reactive({ input: '', busy: false, result: null, envelope: null })
const CUSTOM_STATUS = {
  error: '실행 중 오류가 났습니다',
  timeout: '시간 안에 끝나지 않았습니다',
  recursion: '재귀 한도를 넘었습니다',
  'output-limit': '출력이 1MB 를 넘었습니다',
  crashed: '실행 영역이 응답하지 않았습니다',
  unavailable: '실행 환경을 불러오지 못했습니다',
}
const CUSTOM_TRACE_WHY = {
  frames: '이 입력은 실행 단계가 너무 많아 재생할 수 없습니다.',
  timeout: '이 입력은 기록을 만드는 실행이 시간 안에 끝나지 않아 재생에 넣지 않았습니다.',
  schema: '이 입력은 실행 기록이 그림에 맞는 크기나 형식이 아니어서 재생할 수 없습니다.',
  run: '이 입력에서는 기록을 만드는 실행이 풀이와 같은 출력을 내지 못해 재생에 넣지 않았습니다.',
  empty: '이 입력에서는 기록할 단계가 없었습니다.',
}
const replayList = computed(() => (custom.envelope ? [...S.envelopes, custom.envelope] : S.envelopes))
const isCustomSample = computed(() => !!custom.envelope && sample.value === S.envelopes.length)

function resetCustom() {
  custom.busy = false
  custom.result = null
  custom.envelope = null
  if (sample.value >= S.envelopes.length) sample.value = 0
}

// 반환: 실행 결과. 실행하지 않았거나 도중에 다른 문제로 넘어갔으면 null
async function runCustomInput() {
  if (custom.busy || !custom.input.trim()) return null
  custom.busy = true
  custom.result = null
  const wasCustom = isCustomSample.value
  try {
    const r = await pipe.runCustom(custom.input)
    if (!r) return null
    custom.result = r
    custom.envelope = r.envelope
    if (r.envelope) chooseSample(S.envelopes.length)
    else if (wasCustom) chooseSample(0)
    return r
  } finally {
    custom.busy = false
  }
}

// 부가 패널이 넘긴 입력을 직접 입력으로 실행하고, 기록이 만들어지면 무대로 올라가 재생한다.
// 반환: { ok, why }. why 는 재생하지 못한 이유이며 누른 버튼 옆에 보인다
async function playInput(input) {
  if (custom.busy) return { ok: false, why: '다른 입력을 실행하고 있습니다. 끝난 뒤 다시 누르면 재생합니다.' }
  custom.input = String(input == null ? '' : input)
  let r = null
  try {
    r = await runCustomInput()
  } catch {
    return { ok: false, why: '실행 영역에서 오류가 나 이 입력을 실행하지 못했습니다.' }
  }
  if (!r) return { ok: false, why: '이 입력을 실행하지 못했습니다.' }
  if (r.status !== 'ok') return { ok: false, why: `정답 풀이를 이 입력으로 실행하지 못했습니다. ${CUSTOM_STATUS[r.status] || '실행 결과를 받지 못했습니다'}.` }
  if (!r.envelope) return { ok: false, why: CUSTOM_TRACE_WHY[r.traceWhy] || '이 입력의 실행 기록을 만들지 못했습니다.' }
  await nextTick()
  toStage()
  // 움직임 줄이기에서는 재생하지 않고 마지막 단계를 보인다
  if (calm()) seek(r.envelope.frames.length)
  else play()
  return { ok: true, why: '' }
}

// ---------- 무대의 크기 ----------
const VIEW_MODES = [{ value: '3d', label: '3차원' }, { value: '2d', label: '2차원' }]
const boxRef = ref(null)
const barRef = ref(null)
const dockRef = ref(null)
const barH = ref(0)
const viewOpen = ref(false)
function toStage() {
  if (boxRef.value) boxRef.value.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })
}
// 크게 보기: 무대 높이를 화면에서 조작대를 뺀 만큼으로 키우고 무대로 스크롤한다
async function toggleBig() {
  expanded.value = !expanded.value
  await nextTick()
  if (expanded.value) toStage()
}
let barWatch = null
watch(barRef, (el) => {
  if (barWatch) barWatch.disconnect()
  barWatch = null
  if (!el || typeof ResizeObserver !== 'function') return
  barWatch = new ResizeObserver(() => { barH.value = el.offsetHeight })
  barWatch.observe(el)
})
// 결과가 나오면 무대가 왼쪽 열 폭에서 본문 폭으로 넓어진다. 크기는 바로 바꾸고 보이는 범위만 넓혀 그림을 다시 할당하지 않는다
watch(canReplay, async (v) => {
  const el = boxRef.value
  if (!v || !el || calm() || typeof el.animate !== 'function') return
  const from = el.offsetWidth
  await nextTick()
  const cut = el.offsetWidth - from
  if (cut > 0) el.animate([{ clipPath: `inset(0 ${cut}px 0 0 round 8px)` }, { clipPath: 'inset(0 0 0 0 round 8px)' }], { duration: TIME.move * 1000, easing: 'cubic-bezier(.2,.8,.2,1)' })
})

watch(viewMode, (v) => {
  if (!renderer) return
  renderer.setMode(v)
  // 멈춰 있을 때도 다음 그리기가 끝나면 높이와 방향 조작을 맞춰 보이거나 숨긴다
  requestAnimationFrame(() => { if (renderer) viewKind.value = renderer.current() })
})
watch(viewDepth, (v) => { if (renderer) renderer.setDepth(v) })

// 3차원 무대 안에 올리는 풀이 코드 판. 기본은 꺼져 있고 보기 막대의 체크박스로 켠다. 지원하지 않는 브라우저에서는 붙지 않는다
const liveCodeRef = ref(null)
const liveCodeOn = ref(false)
const canLiveCode = supportsLiveDom()
const liveCode = computed(() => (S.vizSolution ? S.vizSolution.code : S.solution ? jsCode.value : ''))
function syncLiveCode() { if (renderer) renderer.attachDom(liveCodeOn.value ? liveCodeRef.value : null) }
watch([liveCodeRef, liveCodeOn], syncLiveCode)

function mountLab(el) {
  renderer = createAutoRenderer(RENDERER_SETTING, { mode: viewMode.value, depth: viewDepth.value, onDepth: (v) => { viewDepth.value = Math.round(v * 100) / 100 } })
  syncLiveCode()
  lab = createFrameLab(el, {
    renderer,
    speed: speed.value,
    getInput: () => ({ record: S.record, composition: S.composition }),
    onStat: (s) => {
      stat.value = s
      playing.value = !!(lab && lab.isPlaying())
      viewKind.value = renderer ? renderer.current() : ''
      if (s.phase === 'done' && s.total > 0) pipe.reportReplay('completed')
    },
  })
  lab.setTrace(replayList.value[sample.value] || S.envelopes[0])
  labRef.value = lab
  rendererRef.value = renderer
}

function unmountLab() {
  if (lab) lab.dispose()
  if (renderer) renderer.dispose()
  lab = null
  renderer = null
  labRef.value = null
  rendererRef.value = null
  hover.value = null
  stat.value = {}
  playing.value = false
}

watch(canvasRef, (el, old) => {
  if (old) unmountLab()
  if (el) mountLab(el)
})

// focusSample 은 예제 번호다. 상한을 넘은 예제는 목록에서 빠지므로 meta.sample 로 찾는다
function focusAt(envs) {
  const focus = S.plan && Number.isInteger(S.plan.focusSample) ? S.plan.focusSample : 0
  return Math.max(0, envs.findIndex((e) => sampleNo(e, -1) === focus))
}
sample.value = focusAt(S.envelopes)
watch(() => S.envelopes, (envs) => {
  replayStarted = false
  if (!envs.length) return
  sample.value = focusAt(envs)
  if (lab) lab.setTrace(envs[sample.value])
})

// 기록의 예제 번호(0부터). 옛 기록에 meta.sample 이 없으면 목록 위치를 쓴다
function sampleNo(env, i) {
  return env && env.meta && Number.isInteger(env.meta.sample) ? env.meta.sample : i
}

function chooseSample(i) {
  sample.value = i
  if (lab) lab.setTrace(replayList.value[i])
}

let replayStarted = false
function play() {
  if (!lab) return
  if (!replayStarted) { replayStarted = true; pipe.reportReplay('started') }
  lab.play(); playing.value = true
}
function pause() { if (lab) { lab.pause(); playing.value = false } }
function step() { if (lab) lab.step() }
function reset() { if (lab) lab.reset() }
function seek(n) { if (lab) lab.seek(n) }
function stepBack() { seek((stat.value.frame || 0) - 1) }
function onSpeed(v) { speed.value = v; if (lab) lab.setSpeed(v) }

// 지금 보는 문제의 산출물과 실행 기록을 JSON 파일로 내려받는다. 화면 녹화와 함께 넘기면 같은 기록을 다시 그려 단계별로 대조할 수 있다
function saveRecord() {
  const pick = (x) => (x == null ? null : JSON.parse(JSON.stringify(x)))
  const p = S.problem || {}
  const data = {
    kind: 'allgomath-ai-record',
    version: 1,
    savedAt: new Date().toISOString(),
    page: location.origin + location.pathname,
    problem: pick({ site: p.site ?? null, number: p.number ?? null, title: p.title ?? null, statement: p.statement ?? null, samples: p.samples ?? [] }),
    hash: S.hash, runId: S.runId, cache: S.cache, versions: pick(S.versions),
    grade: S.grade, reasons: pick(S.reasons), notShown: pick(S.notShown), warnings: pick(S.warnings), unverifiedViews: pick(S.unverifiedViews),
    plan: pick(S.plan), record: S.record, composition: pick(S.composition), insertions: pick(S.insertions), notes: pick(S.notes),
    solution: S.solution ? { code: S.solution.code } : null,
    vizSolution: S.vizSolution ? { code: S.vizSolution.code } : null,
    envelopes: pick(S.envelopes),
    custom: custom.envelope ? pick({ input: custom.input ?? null, envelope: custom.envelope }) : null,
    view: { sample: sample.value, frame: stat.value.frame || 0, mode: viewMode.value, depth: viewDepth.value, renderer: viewKind.value },
  }
  const stamp = data.savedAt.replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const id = p.number ? `${p.site || 'p'}-${p.number}` : String(S.hash || 'problem').slice(0, 10)
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `allgomath-record-${id}-${stamp}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function onCanvasMove(e) {
  if (!renderer || !canvasRef.value) return
  const r = canvasRef.value.getBoundingClientRect()
  hover.value = renderer.hit(e.clientX - r.left, e.clientY - r.top)
}

// 가리킨 노드의 출처 문구: 이름(또는 뷰)과 색인, 그 값을 기록한 줄
const hoverText = computed(() => {
  const h = hover.value
  if (!h) return ''
  const idx = Array.isArray(h.at) ? h.at.join(', ') : h.at
  const has = h.at !== null && h.at !== undefined
  // 이름 출처는 name[색인], 뷰 출처는 뷰 이름 (색인). 뷰 이름에 이미 [] 가 들어 있을 수 있어 괄호로 구별한다
  const who = h.name ? `${h.name}${has ? `[${idx}]` : ''}` : `${h.view ? viewName(h.view) : ''}${has ? ` (${idx})` : ''}`
  return `${who}${Number.isInteger(h.line) ? ` - ${h.line}번 줄에서 기록` : ''}`
})

useLabHotkeys({
  onPlayPause: () => { if (!lab) return; lab.isPlaying() ? pause() : play() },
  onReset: () => reset(),
  onStepBack: () => stepBack(),
  onStepForward: () => step(),
})

// F: 크게 보기. 입력 요소에 포커스가 있으면 무시한다
function onKey(e) {
  const t = e.target
  const tag = (t && t.tagName ? t.tagName : '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.code === 'KeyF' && canReplay.value) { e.preventDefault(); toggleBig() }
}
onMounted(() => window.addEventListener('keydown', onKey))

const TAG_LABEL = { done: '처리함', candidate: '후보', active: '현재', compare: '비교 중', path: '지금까지의 답', reject: '버림' }
const legend = computed(() => (stat.value.legend || []).map((t) => ({ tag: t, label: TAG_LABEL[t] || t })))

const recordName = computed(() => (isCustomSample.value ? '내 입력 실행 기록' : `예제 ${sampleNo(replayList.value[sample.value], sample.value) + 1} 실행 기록`))
const sampleOptions = computed(() => replayList.value.map((e, i) => ({ value: i, label: i < S.envelopes.length ? `예제 ${sampleNo(e, i) + 1}` : '내 입력' })))
const reads = computed(() => [
  { k: '단계', v: `${stat.value.frame || 0} / ${stat.value.total || 0}` },
  ...(stat.value.values || []).map((v) => ({ k: v.name, v: v.value })),
])
// 일부만 기록한 이유. 보이지 않는 것 목록에 있는 문장은 되풀이하지 않는다
const partialWhy = computed(() => S.reasons.map((r) => r.detail).filter((d) => d && !S.notShown.includes(d)).join(' ') || (S.notShown.length ? '' : '일부만 기록했습니다.'))
// 지금 단계를 기록한 줄에 붙은 설명
const lineNote = computed(() => {
  const line = stat.value.line
  const note = Number.isInteger(line) ? S.notes.find((n) => n.afterLine === line) : null
  return note ? note.text : ''
})
// 지금 단계가 바꾼 값을 적은 줄(칸 이름, 앞 값, 새 값). 칸 4개까지 적고 나머지는 수로 적는다
const STEP_CELLS = 4
const stepText = computed(() => {
  const list = stat.value.changes || []
  if (!stat.value.frame || !list.length) return ''
  const one = (c) => {
    const where = `${c.name}${(c.at || []).map((i) => `[${i}]`).join('')}`
    if (c.whole) return `${where} 전체를 새로 기록(길이 ${c.size})`
    return c.from === undefined || c.from === null ? `${where} = ${fmt(c.to)}` : `${where} ${fmt(c.from)} → ${fmt(c.to)}`
  }
  const more = list.length - STEP_CELLS
  return list.slice(0, STEP_CELLS).map(one).join(', ') + (more > 0 ? ` 외 ${more}곳` : '')
})
// 무대 오른쪽 아래의 상태 줄. 가리킨 칸의 출처가 있으면 그것, 없으면 줄의 설명, 그것도 없으면 기록이 남긴 글을 쓴다
const stageStatus = computed(() => {
  if (hoverText.value) return `출처 ${hoverText.value}`
  if (!stat.value.frame) return '재생 전 상태입니다. 재생이나 다음 단계를 누르면 첫 단계부터 그립니다.'
  // 그 단계에 기록된 근거 문장(규칙을 실제 값으로 채운 것)이 줄에 붙은 고정 설명보다 앞선다
  return stat.value.why || lineNote.value || stat.value.log || ''
})
// 재생 앞에 읽는 풀이 설명. 내용이 하나도 없으면 판을 그리지 않는다
const idea = computed(() => {
  const d = S.record === 'kit' && S.composition ? S.composition.idea : null
  if (!d || typeof d !== 'object') return null
  const text = (v) => (typeof v === 'string' ? v.trim() : '')
  const defs = (Array.isArray(d.defs) ? d.defs : []).map((x) => ({ name: text(x && x.name), text: text(x && x.text) })).filter((x) => x.name && x.text)
  const out = { gist: text(d.gist), rule: text(d.rule), answer: text(d.answer), defs }
  return out.gist || out.rule || out.answer || defs.length ? out : null
})

// 기록 줄을 단계가 기록한 값을 쓴 줄로 바꾼다(한 자리에서 두 값을 기록하면 앞 값의 단계에 뒤 줄이 보이는 것을 막는다)
const stepLines = computed(() => createStepLines(liveCode.value, S.record === 'kit' && S.composition ? S.composition.insertions : S.insertions))
// 지금 프레임이 바꾼 rec 이름과 뷰 id
function frameNames(f) {
  const ops = f && f.op === 'group' && f.args && Array.isArray(f.args.ops) ? f.args.ops : f ? [f] : []
  const out = []
  for (const o of ops) {
    if (o.op === 'rec') out.push(...Object.keys((o.args && o.args.set) || {}))
    else if (o.args && typeof o.args.v === 'string') out.push(o.args.v)
  }
  return out
}
const highlightLine = computed(() => {
  const line = stat.value.line
  if (!Number.isInteger(line) || line <= 0) return null
  const env = replayList.value[sample.value]
  const f = env && Array.isArray(env.frames) && stat.value.frame ? env.frames[stat.value.frame - 1] : null
  return stepLines.value(line, frameNames(f))
})
// 지금 단계를 기록한 코드 한 줄. 줄 번호는 재생에 쓴 풀이 기준이다
const nowLine = computed(() => {
  const l = highlightLine.value
  const text = l && stat.value.frame ? (liveCode.value.split('\n')[l - 1] || '').trim() : ''
  return text ? `${l}  ${text}` : ''
})

// ---------- 탭 ----------
const tab = ref(canReplay.value ? 'code' : 'statement')
const lang = ref('js')
const tabOptions = computed(() => [
  { value: 'statement', label: '문제 원문' },
  { value: 'code', label: '풀이 코드' },
  { value: 'samples', label: '예제', count: S.problem ? S.problem.samples.length : 0 },
  ...(pipe.canRunCustom() ? [{ value: 'custom', label: '직접 실행' }] : []),
])

// 계획이 알린 대표 자료구조 이름(시각화용 풀이 안내에 쓴다)
const vizStructure = computed(() => (S.structureMissing && S.structureMissing.structure) || '')

// "실행 검증됨" 이 뜻하는 검사 범위. 정답 증명으로 읽히지 않게 한 검사만 적는다
const verifiedMeaning = computed(() => {
  const B = S.gates.B
  if (!B) return ''
  if (B.examplesOnly) {
    const n = B.stats ? B.stats.stressExecuted : 0
    return n > 0
      ? `예제와 무작위 입력 ${n}건으로 확인했습니다. 무작위 대조 수가 통과 기준에 못 미쳐 다른 입력에서도 맞는지는 알 수 없습니다.`
      : '예제로만 확인했습니다. 무작위 입력으로는 확인하지 못해 다른 입력에서도 맞는지는 알 수 없습니다.'
  }
  const ran = B.stats && B.stats.maxRuns > 0
  const slow = (B.warnings || []).some((w) => w.kind === 'slow')
  const max = !ran ? ' 최대 크기 입력은 만들거나 실행하지 못해 시간 검사를 하지 않았습니다.'
    : slow ? ' 최대 크기 입력은 시간 제한을 넘었지만 10배 안에 끝났습니다(이 기기 기준).'
      : ' 최대 크기 입력도 시간 제한 안에 끝났습니다(이 기기 기준).'
  return `실행 검증됨: 예제를 통과했고, 무작위 입력에서 확인용 완전탐색 코드와 같은 답을 냈다는 뜻입니다.${max} 정답임을 증명한 것은 아니며 채점 결과를 보장하지 않습니다.`
})

// 비시각화 화면의 이유: 계획의 reasons 와 대표 자료구조 부재 이유. 보여 줄 상태가 없으면(NO_STATE) 정한 문장을 쓴다
const noneReasons = computed(() => {
  const out = S.reasons.map((r) => (r.code === 'NO_STATE' ? '실행 중에 바뀌는 자료가 없어 시각화하지 않습니다.' : r.detail)).filter(Boolean)
  if (S.structureMissing && S.structureMissing.reason) out.push(S.structureMissing.reason)
  return [...new Set(out)]
})
// 풀이 코드 탭에서 언어 옆에 쓰는 검증 상태
const codeState = computed(() => {
  if (lang.value === 'py') {
    if (S.python.state === 'ok') return { tone: '', text: `출력 대조됨: ${pyCount.value}건` }
    if (S.python.state === 'fail') return { tone: 'bad', text: '번역 실패' }
    if (S.python.state === 'unavailable') return { tone: 'warn', text: '실행 환경 없음' }
    return null
  }
  if (!S.solution) return jsCode.value ? { tone: 'bad', text: '검증하지 못함' } : null
  const basis = canReplay.value && !S.vizSolution ? '. 재생과 줄 강조가 이 코드 기준입니다.' : ''
  if (intCheck.value === 'mismatch') return { tone: 'warn', text: `큰 정수 확인 필요${basis}` }
  if (S.gates.B && S.gates.B.examplesOnly) return { tone: 'warn', text: `예제만 통과${basis}` }
  return { tone: '', text: `실행 검증됨${basis}` }
})
const langOptions = [{ value: 'js', label: 'JavaScript' }, { value: 'py', label: 'Python' }]

watch(lang, (v) => { if (v === 'py') pipe.requestPython() })

const jsCode = computed(() => (S.solution ? S.solution.code : S.end && S.end.code ? S.end.code : ''))
const pyHighlight = computed(() => {
  const l = highlightLine.value
  // 대응 줄은 제출용 풀이 기준이라 시각화용 풀이로 재생할 때는 강조하지 않는다
  if (l == null || S.vizSolution) return null
  const hit = S.python.lineMap.find((p) => p[0] === l)
  return hit ? hit[1] : null
})
const pyCount = computed(() => {
  const c = S.python.counts
  return c ? c.examples + c.stress + c.max : 0
})

// ---------- 검증 이력 ----------
// 예제만 통과한 풀이의 대조 범위. 무작위 대조를 했어도 그 수가 통과 기준(입력 조건 통과 입력이 30건 미만, 완전탐색 시간 초과, 입력 생성 실패)에 못 미치면 예제만 통과로 남는다
const fewCompared = (st) => (st && st.stressExecuted > 0 ? `예제 대조와 무작위 입력 ${st.stressExecuted}건 일치(통과 기준 미달)` : '예제 대조만')
const history = computed(() => {
  const rows = []
  const A = S.gates.A, B = S.gates.B, C = S.gates.C
  const n = S.problem ? S.problem.samples.length : 0
  if (A) rows.push({ cls: A.ok ? '' : 'f', name: '입력 형식', text: A.ok ? `예제 ${n}개 모두 해석` : '예제 입력을 해석하지 못함' })
  else rows.push({ cls: 'x', name: '입력 형식', text: S.phase === 'running' ? '분석 중' : '확인하지 않음' })
  if (B && B.ok) {
    const st = B.stats
    const fix = S.repairs.solve ? `, 수정 ${S.repairs.solve}회` : ''
    rows.push({ cls: '', name: '풀이', text: B.examplesOnly ? `${fewCompared(st)}${fix}` : `완전탐색과 ${st.stressExecuted}건을 비교해 모두 일치${fix}` })
  } else if (B) {
    rows.push({ cls: 'f', name: '풀이', text: `${B.failed === 'stress' ? `무작위 입력 ${B.stats.stressExecuted}건 중 불일치` : '검사 실패'}, 수정 ${S.repairs.solve}/${MAX_REPAIRS}회 사용` })
  } else rows.push({ cls: 'x', name: '풀이', text: S.phase === 'running' ? '진행 중' : '만들지 않음' })
  const V = S.vizGate
  if (S.vizSolution && V) rows.push({ cls: '', name: '시각화용 풀이', text: V.examplesOnly ? `${fewCompared(V.stats)}, 시간 검사 안 함` : `완전탐색과 ${V.stats.stressExecuted}건을 비교해 모두 일치, 시간은 검사하지 않음` })
  if (S.phase === 'done' && S.grade === 'NONE') rows.push({ cls: 'x', name: '기록', text: '만들지 않음, 코드만 표시' })
  else if (C && C.ok) rows.push({ cls: '', name: '기록', text: '풀이와 출력이 같고, 같은 입력을 두 번 실행한 기록도 같음' })
  else rows.push({ cls: 'x', name: '기록', text: S.phase === 'running' ? '진행 중' : '만들지 않음' })
  return rows
})

// 정수 범위 조건에 걸린 풀이의 Python 대조 상태. null(해당 없음) | pending | ok | mismatch | unchecked
const intCheck = computed(() => {
  const B = S.gates.B
  if (!B || !B.requiresGateD) return null
  const st = S.python.state
  if (st === 'ok') return 'ok'
  if (st === 'fail' && S.python.mismatch) return 'mismatch'
  if (st === 'fail' || st === 'unavailable') return 'unchecked'
  return 'pending'
})
const INT_CHECK_TEXT = {
  pending: ', 큰 정수 대조 중',
  ok: ', 큰 정수 대조 일치',
  mismatch: ', Python 번역과 출력이 다름',
  unchecked: ', 큰 정수 대조 못 함',
}

const vhead = computed(() => {
  const n = S.problem ? S.problem.samples.length : 0
  const B = S.gates.B
  if (S.phase === 'done' && B) {
    const ic = intCheck.value
    const base = `예제 ${B.stats.examples}/${n}${B.examplesOnly ? `, ${fewCompared(B.stats)}` : `, 무작위 입력 ${B.stats.stressExecuted}건 일치`}`
    if (ic === 'mismatch') return { tone: 'warn', text: `확인 필요. ${base}${INT_CHECK_TEXT[ic]}` }
    // 예제만 대조한 풀이는 무작위 대조까지 한 풀이와 머리말을 나눈다
    if (B.examplesOnly) return { tone: 'warn', text: `예제만 통과. ${base}${ic ? INT_CHECK_TEXT[ic] : ''}` }
    return { tone: ic === 'unchecked' ? 'warn' : 'ok', text: `실행 검증됨. ${base}${ic ? INT_CHECK_TEXT[ic] : ''}` }
  }
  if (S.phase === 'ended') return { tone: 'bad', text: S.end && S.end.kind === 'unverified' ? '검증하지 못함' : '종료' }
  return { tone: 'neutral', text: '검사 중' }
})

const WARN_TEXT = {
  'single-example': '예제가 1개뿐이라 예제 대조의 근거가 약합니다.',
  'examples-only': '조건에 맞는 무작위 입력을 만들 수 없어 예제로만 확인했습니다.',
  slow: '최대 크기 입력에서 시간 제한을 넘었습니다(이 기기 기준, 10배 이내).',
  'stress-rung-skipped': '완전탐색이 느린 크기 구간은 대조를 건너뛰었습니다.',
  'many-frames': '실행 기록이 1,500단계를 넘습니다.',
  'missing-content': '지문에 수식이나 그림이 빠진 흔적이 있습니다.',
  'max-input-not-generated': '최대 크기 입력 일부를 만들지 못했습니다.',
  'big-not-compared': 'Python 번역이 최대 크기 입력에서 시간 안에 끝나지 않아 그 입력은 대조하지 못했습니다.',
  'frame-limit': '일부 예제는 실행 기록이 너무 길거나 커서 재생 목록에서 뺐습니다.',
  'no-frames': '일부 예제는 기록할 단계가 없어 재생 목록에서 뺐습니다.',
  'constraint-check-few': '입력 조건 검사를 통과한 무작위 입력이 30건보다 적어, 통과한 입력만 대조하고 예제만 통과로 남겼습니다.',
  'max-input-filtered': '최대 크기 입력 일부가 입력 조건 검사를 통과하지 못해 실행하지 않았습니다.',
  'brute-too-slow': '확인용 완전탐색 코드가 줄인 입력에서도 시간 안에 끝나지 않아 무작위 대조를 기준만큼 하지 못했습니다.',
  'generator-failed': '문제 분석 결과로 무작위 입력을 만들지 못해 무작위 대조를 기준만큼 하지 못했습니다.',
}
const warnings = computed(() => {
  const seen = new Set()
  const out = []
  for (const w of [...S.warnings, ...(S.python.warnings || [])]) {
    if (!WARN_TEXT[w.kind] || seen.has(w.kind)) continue
    seen.add(w.kind)
    out.push(WARN_TEXT[w.kind])
  }
  if (S.unverifiedViews.length) out.push(`실제 값과 비교하지 못한 그림: ${S.unverifiedViews.map(viewName).join(', ')}`)
  return out
})

// 뷰 id 대신 보여 줄 이름. 선언의 title 이 있으면 그것, 없으면 유형 이름
const VIEW_TYPE_NAME = {
  array1d: '배열', array2d: '격자', graph: '그래프', tree: '트리', stack: '스택', queue: '큐',
  heap: '힙', map: '맵', scalars: '변수', intervals: '구간', log: '기록',
}
function viewName(id) {
  const lists = S.envelopes.map((e) => (e && e.meta && e.meta.views) || [])
  if (S.plan && Array.isArray(S.plan.views)) lists.push(S.plan.views)
  const d = lists.flat().find((v) => v && v.id === id)
  if (d && d.title) return d.title
  return (d && VIEW_TYPE_NAME[d.type]) || '이름 없는 뷰'
}

// ---------- 의견 보내기 ----------
const FEEDBACK_ITEMS = [
  { key: 'wrong_answer', label: '풀이 결과가 정답과 다릅니다' },
  { key: 'viz_mismatch', label: '시각화가 풀이의 동작과 다르게 보입니다' },
  { key: 'playback_bug', label: '재생이 멈추거나 화면이 깨집니다' },
  { key: 'misread', label: '문제를 다르게 이해했습니다' },
  { key: 'unclear', label: '설명을 이해하기 어렵습니다' },
]
const feedback = reactive({ open: false, kinds: [], text: '', busy: false, sent: false, error: '' })
function toggleKind(k) {
  const i = feedback.kinds.indexOf(k)
  if (i >= 0) feedback.kinds.splice(i, 1)
  else feedback.kinds.push(k)
}
const feedbackContext = computed(() => ({
  sample: canReplay.value && !isCustomSample.value ? sampleNo(replayList.value[sample.value], sample.value) : null,
  frame: canReplay.value && Number.isInteger(stat.value.frame) ? stat.value.frame : null,
  viewTypes: S.phase === 'done' && S.plan && Array.isArray(S.plan.views) ? S.plan.views.map((v) => v.type) : null,
  grade: S.phase === 'done' ? S.grade : null,
}))
const feedbackInfo = computed(() => {
  const c = feedbackContext.value
  const parts = []
  if (c.sample != null) parts.push(`예제 ${c.sample + 1}`)
  if (c.frame != null) parts.push(`현재 단계(${c.frame} / ${stat.value.total || 0})`)
  if (c.viewTypes) parts.push('뷰 유형')
  if (c.grade) parts.push('판정 등급')
  return parts.length ? parts.join(', ') : '없음'
})
async function sendFeedback() {
  if (!feedback.kinds.length || feedback.busy) return
  feedback.busy = true
  feedback.error = ''
  try {
    await pipe.sendFeedback({ kinds: feedback.kinds.slice(), text: feedback.text, context: feedbackContext.value })
    feedback.sent = true
    feedback.open = false
    feedback.kinds = []
    feedback.text = ''
  } catch (e) {
    feedback.error = e && e.status === 429 ? '오늘 보낼 수 있는 의견 수를 넘었습니다.' : '의견을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
  } finally {
    feedback.busy = false
  }
}

// 문제 패널은 번호나 제목이 있거나 결과에서 다시 쓴 문제가 있을 때 보인다
const showProblem = computed(() => !!(S.problem && (S.problem.number || S.problem.title || (S.phase === 'done' && S.ir))))

onBeforeUnmount(() => {
  if (clock) clearInterval(clock)
  window.removeEventListener('keydown', onKey)
  if (barWatch) barWatch.disconnect()
  unmountLab()
  pipe.detach()
})
</script>

<template>
  <main class="lab" :class="{ started: S.phase !== 'input' }">
    <header class="head">
      <div class="crumb"><ListLink /></div>
      <div class="name">
        <h1 lang="en">AI Problem Lab</h1>
        <p v-if="S.phase === 'input'">문제를 붙여 넣으면 풀이 코드를 만들고, 그 코드를 이 브라우저에서 실행한 기록을 재생합니다.</p>
      </div>
      <span class="agm-eq eq">frames = run(code, sample)</span>
    </header>

    <div v-if="S.phase !== 'input'" class="prog">
      <Stepper class="steps" :steps="steps" label="진행 단계" />
      <p class="meta" aria-live="polite"><b v-if="stageName" :class="{ bad: S.phase === 'ended' }">{{ stageName }}</b><span>{{ metaLine }}</span></p>
    </div>

    <!-- 입력. 보안 확인 상자를 지우지 않도록 숨기기만 한다 -->
    <div v-show="S.phase === 'input'" class="cols">
      <div class="col">
        <section class="form">
          <div class="blk">
            <h3><label for="ap-url">문제 주소</label></h3>
            <div class="url">
              <input id="ap-url" v-model="form.url" type="url" class="ta" placeholder="https://" @keydown.enter.prevent="fetchUrl" />
              <AppButton variant="plain" :disabled="fetchState.busy || !form.url.trim()" @click="fetchUrl">가져오기</AppButton>
            </div>
            <Hint v-if="fetchState.message" :class="fetchState.tone" role="status">{{ fetchState.message }}</Hint>
            <Hint v-else>가져오기가 안 되는 사이트는 아래에 문제와 예제를 붙여 넣어 주세요.</Hint>
          </div>
          <div class="blk">
            <p v-if="form.number || form.title" class="prob"><span v-if="form.number">{{ form.number }}</span><b v-if="form.title">{{ form.title }}</b></p>
            <h3><label for="ap-statement">문제</label></h3>
            <textarea id="ap-statement" v-model="form.statement" class="ta tall" :maxlength="LIMIT.statement"
              placeholder="문제, 입력, 출력 설명을 붙여 넣어 주세요."></textarea>
            <Hint class="num">{{ form.statement.length.toLocaleString() }} / {{ LIMIT.statement.toLocaleString() }}자</Hint>
          </div>
          <div class="blk">
            <h3>예제</h3>
            <div v-for="(s, i) in form.samples" :key="i" class="pair">
              <div>
                <div class="k"><label :for="`ap-in-${i}`">예제 입력 {{ i + 1 }}</label></div>
                <textarea :id="`ap-in-${i}`" v-model="s.input" class="ta code-ta" :maxlength="LIMIT.sample"></textarea>
              </div>
              <div>
                <div class="k">
                  <label :for="`ap-out-${i}`">예제 출력 {{ i + 1 }}</label>
                  <button v-if="form.samples.length > 1" type="button" class="del" :aria-label="`예제 ${i + 1} 삭제`" @click="removeSample(i)">삭제</button>
                </div>
                <textarea :id="`ap-out-${i}`" v-model="s.output" class="ta code-ta" :maxlength="LIMIT.sample"></textarea>
              </div>
            </div>
            <div class="row">
              <AppButton variant="plain" :disabled="form.samples.length >= LIMIT.samples" @click="addSample">예제 추가</AppButton>
              <AppButton v-if="demo" variant="plain" @click="fillDemo">예시 문제 넣기</AppButton>
            </div>
            <Hint>예제는 1~5개, 각 입력과 출력은 4,000자 이하입니다. 예제는 풀이를 검사하는 기준이 됩니다.</Hint>
          </div>
        </section>
      </div>

      <div class="col stay">
        <AiPanel title="시작">
          <div v-if="Q.remaining != null" class="quota" :class="{ out: quotaOut }" aria-live="polite">
            <div><span>오늘 남은 새 문제</span><b>{{ Q.remaining }}<template v-if="Q.limit"> / {{ Q.limit }}</template>회</b></div>
            <p v-if="quotaOut">오늘 새 문제는 모두 썼습니다. 이미 만든 문제는 다시 열 수 있습니다. {{ quotaReset }}</p>
            <p v-else>처음 분석하는 문제를 시작할 때 1회 줄어듭니다. 이미 분석된 문제는 줄지 않습니다.</p>
          </div>
          <div class="go">
            <div v-if="turnstile.enabled" ref="turnstileEl"></div>
            <AppButton :disabled="!canStart" @click="start()">시각화 만들기</AppButton>
            <Hint v-if="!canStart">문제와 예제 하나 이상을 적으면 시작할 수 있습니다.</Hint>
          </div>
          <Hint v-if="S.notice" class="warn">직전 실행이 비정상적으로 끝났습니다. 같은 문제를 다시 시작하기 전에 다른 탭을 닫아 메모리를 확보해 주세요.</Hint>
          <dl class="facts">
            <div><dt>분석</dt><dd>문제와 예제를 Claude API(Anthropic, 미국)로 보냅니다.</dd></div>
            <div><dt>저장</dt><dd>문제 원문은 서버에 남기지 않고, 이 브라우저에만 최근 {{ RECENT_MAX }}개를 남깁니다.</dd></div>
            <div><dt>실행</dt><dd>코드는 이 브라우저 안의 격리된 영역에서만 실행됩니다.</dd></div>
            <div><dt>정답</dt><dd>채점 결과를 보장하지 않고, 무엇으로 검사했는지를 보여 줍니다.</dd></div>
          </dl>
        </AiPanel>
        <AiPanel v-if="recentRows.length" title="최근 문제">
          <template #action><AppButton variant="plain" @click="saved.clear()">모두 지우기</AppButton></template>
          <Hint>이 브라우저에 최근 {{ RECENT_MAX }}개까지 저장합니다. 이미 분석된 문제는 다시 열어도 새 문제 횟수가 줄지 않습니다.</Hint>
          <ul class="kept">
            <li v-for="k in recentRows" :key="k.hash">
              <div><b>{{ k.name }}</b><span>{{ k.meta }}</span></div>
              <AppButton variant="plain" @click="openRecent(k.hash)">{{ k.action }}</AppButton>
              <button type="button" class="del" :aria-label="`${k.name} 지우기`" @click="saved.remove(k.hash)">지우기</button>
            </li>
          </ul>
        </AiPanel>
        <AiPanel title="지원하지 않는 문제">
          <Hint>채점기와 입출력을 주고받는 문제와 그림을 봐야 풀 수 있는 문제는 시작되지 않거나 결과가 정확하지 않을 수 있습니다.</Hint>
        </AiPanel>
      </div>
    </div>

    <!-- 진행과 결과는 무대와 탭을 같이 쓴다. 재생할 기록이 생기면 무대가 본문 폭으로 넓어진다 -->
    <template v-if="S.phase !== 'input'">
      <div v-if="canReplay && (S.grade === 'PARTIAL' || S.vizSolution)" class="notice">
        <p v-if="S.vizSolution"><b>시각화용 풀이</b>이 그림은 대표 자료구조{{ vizStructure ? `(${vizStructure})` : '' }}를 쓰도록 따로 만든 풀이를 실행한 것입니다. 제출용 풀이와 시각화용 풀이는 풀이 코드 탭에 함께 있습니다.</p>
        <p v-if="S.grade === 'PARTIAL'"><b>일부 기록</b>{{ partialWhy }}<template v-if="S.notShown.length"> 보이지 않는 것: {{ S.notShown.join(', ') }}.</template></p>
        <p v-if="S.notShownIgnored.length">풀이의 변수가 아니어서 기록 범위를 정할 때 세지 않은 것: {{ S.notShownIgnored.join(', ') }}</p>
      </div>

      <div class="work" :class="{ wide: canReplay }">
        <section ref="boxRef" class="stagebox" aria-label="무대">
          <div v-if="S.phase === 'ended' && S.end" class="end">
            <h2>{{ S.end.title }}</h2>
            <p>{{ S.end.message }}</p>
            <div v-if="S.end.counterexample && S.end.counterexample.input" class="cex">
              <div><h3>{{ S.end.counterexample.brute != null ? '가장 짧은 불일치 입력' : '실패한 입력' }}</h3><pre>{{ S.end.counterexample.input }}</pre></div>
              <div><h3>풀이 출력</h3><pre class="bad">{{ S.end.counterexample.solution ?? S.end.counterexample.actual ?? S.end.counterexample.status }}</pre></div>
              <div><h3>{{ S.end.counterexample.brute != null ? '완전탐색 출력' : '기대 출력' }}</h3><pre>{{ S.end.counterexample.brute ?? S.end.counterexample.expected ?? '' }}</pre></div>
            </div>
            <template v-if="S.end.kind === 'unverified' && S.end.code">
              <div v-if="S.end.approach"><h3>풀이 방법</h3><p>{{ S.end.approach }}</p></div>
              <p>검사를 통과하지 못한 마지막 풀이는 풀이 코드 탭에 "검증하지 못함"으로 표시했습니다. 검증하지 못한 코드라서 실행 기록은 만들지 않았습니다. 직접 실행 탭에서 다른 입력을 넣어 실행해 볼 수 있습니다.</p>
            </template>
          </div>

          <div v-else-if="S.phase === 'done' && !canReplay" class="end">
            <h2>이 풀이는 실행 기록으로 그리지 않았습니다</h2>
            <div v-if="S.solution && S.solution.approach"><h3>풀이 방법</h3><p>{{ S.solution.approach }}</p></div>
            <div v-if="noneReasons.length"><h3>시각화하지 못한 이유</h3><p v-for="(r, i) in noneReasons" :key="i">{{ r }}</p></div>
            <p>검증된 풀이 코드는 풀이 코드 탭에서, 다른 입력의 출력은 직접 실행 탭에서 볼 수 있습니다.</p>
          </div>

          <template v-else>
            <div class="pic" :class="{ big: expanded && canReplay }" :style="{ '--bar': `${barH}px` }">
              <template v-if="canReplay">
                <div class="host" :class="{ lit: viewKind === 'stage' }" role="img" aria-label="실행 기록 시각화"><canvas ref="canvasRef" @mousemove="onCanvasMove" @mouseleave="hover = null"></canvas></div>
                <p class="rec">{{ recordName }}</p>
                <ul v-if="legend.length" class="legend" aria-label="색의 뜻"><li v-for="l in legend" :key="l.tag"><i :class="`sw-${l.tag}`"></i>{{ l.label }}</li></ul>
                <div class="low">
                  <Readout :items="reads" inline />
                  <div class="now">
                    <p v-if="stageStatus" :class="{ idle: !stat.frame, why: !!stat.why && !!stat.frame && !hoverText }" :title="stageStatus">{{ stageStatus }}</p>
                    <p v-if="stepText && !hoverText" class="chg" :title="stepText">{{ stepText }}</p>
                    <code v-if="nowLine" :title="nowLine">{{ nowLine }}</code>
                  </div>
                </div>
              </template>
              <div v-else class="skel">
                <div class="board" aria-hidden="true"><span v-for="i in 25" :key="i" :style="{ '--d': ((i - 1) % 5) + Math.floor((i - 1) / 5) }"></span></div>
                <p>{{ skelCaption }}</p>
              </div>
            </div>

            <div v-if="canReplay" ref="barRef" class="bar">
              <div class="line first">
                <SegControl v-if="sampleOptions.length > 1" class="pick" :model-value="sample" :options="sampleOptions" label="예제 선택" scroll @update:model-value="chooseSample" />
                <span class="sp"></span>
                <div class="plains">
                  <AppButton variant="plain" @click="stepBack">이전 단계</AppButton>
                  <AppButton variant="plain" @click="step">다음 단계</AppButton>
                  <AppButton variant="plain" @click="reset">처음으로</AppButton>
                </div>
                <AppButton class="play" @click="playing ? pause() : play()">{{ playing ? '멈춤' : '재생' }}</AppButton>
              </div>
              <div class="line second">
                <RangeField class="scrub" inline :model-value="stat.frame || 0" :min="0" :max="stat.total || 0" label="단계" @update:model-value="seek" />
                <RangeField class="rate" inline :model-value="speed" :min="1" :max="30" label="속도 (초당 단계 수)" @update:model-value="onSpeed" />
                <div class="views">
                  <AppButton variant="plain" class="size" @click="toggleBig">{{ expanded ? '원래 크기로' : '크게 보기' }}</AppButton>
                  <AppButton variant="ghost" :aria-expanded="viewOpen" aria-controls="ap-view" @click="viewOpen = !viewOpen">보기 설정</AppButton>
                </div>
              </div>
              <div v-show="viewOpen" id="ap-view" class="line view">
                <div v-if="viewKind === 'stage' || viewKind === 'kit'" class="opts">
                  <SegControl v-model="viewMode" :options="VIEW_MODES" label="보기 방식" />
                  <template v-if="viewKind === 'stage'">
                    <RangeField v-model="viewDepth" inline :min="0" :max="2" :step="0.05" label="높이" :format="(v) => v.toFixed(2)" />
                    <AppButton variant="plain" @click="rendererRef && rendererRef.resetView()">처음 방향</AppButton>
                    <ToggleControl v-if="liveCode && canLiveCode" v-model="liveCodeOn" label="그림에 코드도 표시" />
                  </template>
                </div>
                <AppButton variant="plain" class="save" @click="saveRecord">실행 기록 파일로 저장</AppButton>
                <div class="keys">
                  <p v-if="viewKind === 'stage'">끌면 돌아가고, 휠로 높이를 바꿉니다. Ctrl을 누르고 휠을 돌리면 확대됩니다. 오른쪽 버튼으로 끌면 옮겨지고, 층을 누르면 앞으로 나옵니다</p>
                  <p class="kbd">Space로 재생하거나 멈추고, 왼쪽과 오른쪽 방향키로 한 단계씩 넘깁니다. R은 처음으로, F는 크게 보기입니다</p>
                </div>
              </div>
              <div ref="dockRef" class="line dock"></div>
            </div>
            <div v-if="canReplay && liveCode" class="livehold">
              <div ref="liveCodeRef" class="livecode"><CodeBlock :code="liveCode" :highlight="highlightLine" label="무대 위 풀이 코드" /></div>
            </div>
          </template>
        </section>

        <div class="col main">
          <AiPanel v-if="canReplay && idea" title="풀이 설명">
            <p v-if="idea.gist" class="re">{{ idea.gist }}</p>
            <dl class="facts idea">
              <div v-if="idea.rule"><dt>규칙</dt><dd class="rule">{{ idea.rule }}</dd></div>
              <div v-for="d in idea.defs" :key="d.name"><dt><code>{{ d.name }}</code></dt><dd>{{ d.text }}</dd></div>
              <div v-if="idea.answer"><dt>답</dt><dd>{{ idea.answer }}</dd></div>
            </dl>
          </AiPanel>
          <section class="tabs">
            <Tabs v-model="tab" :options="tabOptions" label="문제와 코드">
              <template #default="{ value }">
                <div class="pane">
                  <template v-if="value === 'statement'">
                    <p v-if="S.problem && (S.problem.number || S.problem.title)" class="prob"><span v-if="S.problem.number">{{ S.problem.number }}</span><b v-if="S.problem.title">{{ S.problem.title }}</b></p>
                    <p class="text">{{ S.problem ? S.problem.statement : '' }}</p>
                  </template>

                  <template v-else-if="value === 'code'">
                    <div class="cmeta">
                      <Tabs v-model="lang" class="langs" :options="langOptions" variant="seg" label="언어" />
                      <span v-if="codeState" class="state" :class="codeState.tone">{{ codeState.text }}</span>
                    </div>
                    <template v-if="lang === 'js'">
                      <template v-if="jsCode">
                        <template v-if="S.vizSolution">
                          <h3 class="ctitle">시각화용 풀이<span class="state" :class="{ warn: S.vizGate && S.vizGate.examplesOnly }">{{ S.vizGate && S.vizGate.examplesOnly ? '예제만 통과' : '예제와 무작위 대조 통과' }}</span></h3>
                          <Hint>재생과 줄 강조가 이 코드 기준입니다. {{ vizStructure ? `대표 자료구조(${vizStructure})를` : '대표 자료구조를' }} 쓰도록 따로 만든 풀이이며, 작은 입력에서만 실행하므로 최대 크기 입력 시간 검사는 하지 않았습니다.</Hint>
                          <CodeBlock class="code" :code="S.vizSolution.code" :highlight="highlightLine" label="시각화용 풀이 코드" />
                          <h3 class="ctitle">제출용 풀이</h3>
                          <Hint>제출할 때는 이 코드를 씁니다.</Hint>
                          <CodeBlock class="code" :code="jsCode" :highlight="null" label="제출용 풀이 코드" />
                        </template>
                        <template v-else>
                          <Hint v-if="!S.solution">검사를 통과하지 못한 마지막 코드입니다. 검증하지 못한 풀이라 제출 결과를 알 수 없습니다.</Hint>
                          <CodeBlock class="code" :code="jsCode" :highlight="S.solution ? highlightLine : null" label="풀이 코드" />
                        </template>
                      </template>
                      <Hint v-else>검증된 풀이가 아직 없습니다.</Hint>
                    </template>
                    <template v-else>
                      <Hint v-if="!S.solution">검증된 JavaScript 풀이가 있어야 번역합니다.</Hint>
                      <Hint v-else-if="S.python.state === 'loading'">Python 으로 옮기고 JavaScript 풀이와 출력을 대조하고 있습니다.</Hint>
                      <Hint v-else-if="S.python.state === 'unavailable'">Python 실행 환경을 불러오지 못해 번역본을 대조하지 못했습니다. 대조하지 않은 번역본은 보여 주지 않습니다.</Hint>
                      <template v-else-if="S.python.state === 'fail'">
                        <Hint>번역본과 JavaScript 풀이의 출력이 달라 번역본을 숨겼습니다.{{ S.python.suspect ? ' 큰 값에서만 달라 풀이의 정수 범위 오류일 수도 있습니다.' : '' }}</Hint>
                        <div v-if="S.python.mismatch" class="cex">
                          <div><h3>불일치 입력</h3><pre>{{ S.python.mismatch.input }}</pre></div>
                          <div><h3>JavaScript 출력</h3><pre>{{ S.python.mismatch.js }}</pre></div>
                          <div><h3>Python 출력</h3><pre class="bad">{{ S.python.mismatch.py || S.python.mismatch.status }}</pre></div>
                        </div>
                      </template>
                      <template v-else-if="S.python.state === 'ok'">
                        <Hint>재생과 줄 강조는 JavaScript 풀이가 기준입니다. Python 코드에서 강조되는 줄은 추정한 위치입니다.</Hint>
                        <CodeBlock class="code" :code="S.python.code" :highlight="pyHighlight" label="Python 번역" />
                      </template>
                    </template>
                  </template>

                  <template v-else-if="value === 'custom'">
                    <Hint>{{ S.solution ? '검증된 풀이 코드를' : '검증하지 못한 마지막 풀이 코드를' }} 아래 입력으로 이 브라우저의 격리된 영역에서 실행합니다. 입력은 서버로 보내지 않고, 새 문제 횟수도 줄지 않습니다.</Hint>
                    <div class="pair">
                      <div>
                        <div class="k"><label for="ap-custom-in">입력</label></div>
                        <textarea id="ap-custom-in" v-model="custom.input" class="ta code-ta" :maxlength="CUSTOM_INPUT_MAX"
                          placeholder="예제와 같은 형식으로 입력을 적어 주세요."></textarea>
                      </div>
                      <div>
                        <div class="k">풀이 출력</div>
                        <pre v-if="custom.result && custom.result.status === 'ok'">{{ custom.result.stdout }}</pre>
                        <pre v-else-if="custom.result" class="bad">{{ CUSTOM_STATUS[custom.result.status] || '실행하지 못했습니다' }}{{ custom.result.error && custom.result.error.message ? `\n${custom.result.error.name || ''}: ${custom.result.error.message}` : '' }}</pre>
                        <pre v-else class="dim">{{ custom.busy ? '실행 중' : '아직 실행하지 않았습니다' }}</pre>
                      </div>
                    </div>
                    <div class="row">
                      <AppButton variant="ghost" :disabled="custom.busy || !custom.input.trim()" @click="runCustomInput">{{ custom.busy ? '실행 중' : '실행' }}</AppButton>
                    </div>
                    <template v-if="custom.result && custom.result.status === 'ok'">
                      <Hint v-if="custom.result.brute && custom.result.brute.same === true" class="ok">확인용 완전탐색 코드도 같은 답을 냈습니다.</Hint>
                      <template v-else-if="custom.result.brute && custom.result.brute.same === false">
                        <Hint class="bad">확인용 완전탐색 코드는 다른 답을 냈습니다. 입력이 문제의 조건을 지키는지 확인해 주세요.</Hint>
                        <div><div class="k">완전탐색 출력</div><pre>{{ custom.result.brute.stdout }}</pre></div>
                      </template>
                      <Hint v-else-if="custom.result.brute">확인용 완전탐색 코드는 이 입력에서 시간 안에 끝나지 않아 대조하지 못했습니다.</Hint>
                      <Hint v-if="custom.result.envelope">재생 영역의 예제 선택에 "내 입력" 을 추가했습니다.</Hint>
                      <Hint v-else-if="custom.result.traceWhy" class="warn">{{ CUSTOM_TRACE_WHY[custom.result.traceWhy] }}</Hint>
                    </template>
                    <Hint>입력 형식과 범위는 검사하지 않습니다. 문제의 조건을 벗어난 입력의 출력은 의미가 없습니다.</Hint>
                  </template>

                  <template v-else>
                    <div v-for="(s, i) in (S.problem ? S.problem.samples : [])" :key="i" class="pair">
                      <div><div class="k">예제 입력 {{ i + 1 }}</div><pre>{{ s.input }}</pre></div>
                      <div><div class="k">예제 출력 {{ i + 1 }}</div><pre>{{ s.output }}</pre></div>
                    </div>
                  </template>
                </div>
              </template>
            </Tabs>
          </section>
          <AiExtras v-if="canReplay" :S="S" :lab="labRef" :stat="stat" :envelope="replayList[sample] || null" :play-input="playInput" :ask-mistake="pipe.requestMistake" />
        </div>

        <div class="col side">
          <AiPanel v-if="showProblem" title="문제">
            <p v-if="S.problem.number || S.problem.title" class="prob"><span v-if="S.problem.number">{{ S.problem.number }}</span><b v-if="S.problem.title">{{ S.problem.title }}</b></p>
            <p v-if="S.ir" class="re">{{ S.ir.restatement }}</p>
          </AiPanel>

          <AiPanel v-if="S.ir && S.phase !== 'done'" title="이렇게 이해했습니다">
            <p class="re">{{ S.ir.restatement }}</p>
            <table v-if="varRows.length">
              <thead><tr><th>입력</th><th>범위</th></tr></thead>
              <tbody><tr v-for="v in varRows" :key="v.name"><td>{{ v.name }}</td><td>{{ v.range }}</td></tr></tbody>
            </table>
            <Hint>판정: {{ JUDGE_LABEL[S.ir.judge && S.ir.judge.type] || '출력 문자열 일치' }}. {{ S.ir.ambiguities && S.ir.ambiguities.length ? `모호한 점: ${S.ir.ambiguities.join(' / ')}` : '모호한 점 없음' }}</Hint>
            <div v-if="!correction.open" class="row"><AppButton variant="plain" @click="correction.open = true">이해한 내용 바로잡기</AppButton></div>
            <template v-else>
              <textarea v-model="correction.text" class="ta" maxlength="500" aria-label="바로잡을 내용" placeholder="어느 부분을 다르게 읽어야 하는지 한 줄로 적어 주세요."></textarea>
              <div class="row">
                <AppButton variant="ghost" :disabled="!correction.text.trim()" @click="submitCorrection">다시 분석하기</AppButton>
                <AppButton variant="plain" @click="correction.open = false">취소</AppButton>
              </div>
            </template>
          </AiPanel>

          <AiPanel v-if="S.phase !== 'running'" title="검증 이력">
            <p class="re" :class="vhead.tone">{{ vhead.text }}</p>
            <dl class="facts checks">
              <div v-for="r in history" :key="r.name" :class="r.cls"><dt>{{ r.name }}</dt><dd>{{ r.text }}</dd></div>
            </dl>
            <ul v-if="warnings.length" class="warns"><li v-for="w in warnings" :key="w">{{ w }}</li></ul>
            <Hint v-if="S.solution">{{ verifiedMeaning }}</Hint>
          </AiPanel>

          <AiExtras v-if="canReplay" side :S="S" :lab="labRef" :renderer="rendererRef" :canvas="canvasRef" :stat="stat" :dock="dockRef" :to-stage="toStage" />

          <AiPanel :title="S.phase === 'running' ? '진행' : '다음 단계'">
            <template v-if="S.phase === 'running'">
              <Hint>단계마다 서버가 코드를 만들고, 이 브라우저가 그 코드를 실행해 검사합니다. 몇 분이 걸릴 수 있습니다. 이 사이트의 다른 페이지를 보고 와도 계속 진행됩니다.</Hint>
              <div class="row"><AppButton variant="ghost" @click="backToInput()">중단하고 입력으로</AppButton></div>
            </template>
            <template v-else>
              <Hint v-if="S.phase === 'ended'">예제를 하나 더 추가해 다시 시작할 수 있습니다. 같은 문제는 저장된 단계부터 이어집니다.</Hint>
              <Hint v-else>풀이 코드 탭에서 Python 번역을, 직접 실행 탭에서 다른 입력의 출력을 볼 수 있습니다. 새 문제로 가도 이 결과는 입력 화면의 최근 문제에서 다시 열 수 있습니다.</Hint>
              <div class="row">
                <template v-if="S.phase === 'ended'">
                  <AppButton variant="ghost" :disabled="form.samples.length >= LIMIT.samples" @click="backToInput(true)">예제 추가</AppButton>
                  <AppButton variant="ghost" @click="backToInput()">입력으로</AppButton>
                </template>
                <AppButton v-else variant="ghost" @click="backToInput()">새 문제</AppButton>
                <AppButton v-if="S.hash && !feedback.open" variant="plain" @click="feedback.open = true; feedback.sent = false">의견 보내기</AppButton>
              </div>
              <Hint v-if="feedback.sent" role="status">의견을 보냈습니다. 고맙습니다.</Hint>
              <div v-if="S.hash && feedback.open" class="fb">
                <h3>의견 보내기</h3>
                <Hint>해당하는 항목을 모두 골라 주세요.</Hint>
                <div>
                  <button v-for="it in FEEDBACK_ITEMS" :key="it.key" type="button" role="checkbox"
                    :aria-checked="feedback.kinds.includes(it.key)" class="fb-item" @click="toggleKind(it.key)">
                    <span class="box" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M4 8.2l2.6 2.6L12 5.4" /></svg></span><span>{{ it.label }}</span>
                  </button>
                </div>
                <div>
                  <div class="k"><label for="ap-fbtext">자세한 내용 (선택)</label></div>
                  <textarea id="ap-fbtext" v-model="feedback.text" class="ta" maxlength="1000"
                    placeholder="몇 번째 단계에서 무엇이 잘못 보였는지 적어 주시면 더 빨리 확인할 수 있습니다."></textarea>
                </div>
                <Hint>함께 보내는 정보: {{ feedbackInfo }}. 문제 원문과 예제는 보내지 않습니다.</Hint>
                <Hint v-if="feedback.error" class="bad" role="status">{{ feedback.error }}</Hint>
                <div class="row">
                  <AppButton variant="ghost" :disabled="!feedback.kinds.length || feedback.busy" @click="sendFeedback">보내기</AppButton>
                  <AppButton variant="plain" @click="feedback.open = false">취소</AppButton>
                </div>
              </div>
            </template>
          </AiPanel>
        </div>
      </div>
    </template>
  </main>
</template>

<style scoped>
.lab{position:relative;z-index:2;margin:0 var(--side);padding:80px 0 64px;}

/* 머리말. 시작한 뒤에는 한 줄로 줄여 무대가 첫 화면에 들어오게 한다 */
.head{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:16px 32px;margin-bottom:24px;padding-bottom:32px;border-bottom:1px solid var(--line-2);}
.crumb{grid-column:1/-1;}
h1{font-size:48px;font-weight:700;line-height:1.25;letter-spacing:-.02em;}
.name p{margin-top:8px;font-size:18px;line-height:1.7;color:var(--fg-dim);}
.eq{line-height:1.7;white-space:nowrap;}
.started .head{display:flex;align-items:baseline;gap:12px;min-height:32px;margin-bottom:12px;padding:0;border:0;}
.started .crumb::after{content:"/";margin-left:12px;color:var(--fg-mute);}
.started h1{font-size:24px;font-weight:600;line-height:1.3;letter-spacing:0;white-space:nowrap;}
.started .eq{margin-left:auto;font-size:18px;line-height:1.3;}

/* 진행 막대 */
.prog{margin-bottom:16px;}
.meta{margin-top:8px;font-size:14px;line-height:1.6;font-variant-numeric:tabular-nums;color:var(--fg-dim);}
.meta b{display:none;}
.notice{display:grid;gap:4px;margin-bottom:16px;font-size:14px;line-height:1.7;color:var(--fg-dim);}
.notice b{margin-right:8px;font-weight:600;color:var(--warn);}

/* 두 열. 진행 중에는 왼쪽 위가 무대이고, 결과에서는 무대가 본문 폭을 쓴다 */
.cols,.work{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:24px;align-items:start;}
.col{display:grid;grid-template-columns:minmax(0,1fr);gap:24px;min-width:0;}
.stay{position:sticky;top:24px;}
.work{grid-template-rows:auto 1fr;}
.stagebox{grid-area:1/1;}
.main{grid-area:2/1;}
.side{grid-area:1/2/3/3;}
.wide .stagebox{grid-column:1/-1;}
.wide .side{grid-area:2/2;}

/* 패널 안의 공통 모양 */
.form,.tabs{min-width:0;border-radius:var(--r-panel);background:var(--panel-2);}
.form{padding:24px;}
.blk{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;}
.blk+.blk{margin-top:24px;padding-top:24px;border-top:1px solid var(--line);}
h3,.k{font-size:14px;font-weight:500;line-height:1.7;color:var(--fg-dim);}
.k{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;}
.row{display:flex;flex-wrap:wrap;gap:8px;}
.num{font-variant-numeric:tabular-nums;}
.ta,pre{display:block;width:100%;margin:0;padding:12px 16px;border:1px solid var(--line);border-radius:var(--r-ctrl);background:var(--panel);color:var(--fg);font-family:var(--sans);font-size:16px;line-height:1.7;}
textarea.ta{min-height:112px;resize:vertical;}
textarea.tall{min-height:260px;}
.ta::placeholder{color:var(--fg-mute);}
.ta:focus-visible{outline:2px solid var(--fg);outline-offset:0;}
.code-ta,pre{font-family:var(--mono);font-size:14px;}
pre{max-height:200px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;}
pre.bad{border-color:var(--danger);color:var(--danger);}
pre.dim{color:var(--fg-mute);}
.url{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;}
.url .ta{height:44px;padding:0 16px;}
.del{min-height:44px;margin:-12px -8px -12px 0;padding:0 8px;font-size:14px;color:var(--fg-dim);cursor:pointer;}
.del:hover{color:var(--fg);}
.prob{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;font-size:18px;line-height:1.5;}
.prob span{font-size:14px;font-variant-numeric:tabular-nums;color:var(--fg-mute);}
.prob b{font-weight:600;}
.re{font-size:16px;line-height:1.7;color:var(--fg-dim);}
.re.warn{color:var(--warn);}
.re.bad{color:var(--danger);}
.hint.ok{color:var(--fg);}
.hint.warn{color:var(--warn);}
.hint.bad{color:var(--danger);}

/* 시작, 최근 문제 */
.quota{padding-top:12px;border-top:1px solid var(--line);}
.quota div{display:flex;align-items:baseline;justify-content:space-between;gap:16px;font-size:16px;color:var(--fg-dim);}
.quota b{font-size:18px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fg);}
.quota p{margin-top:4px;font-size:14px;line-height:1.7;color:var(--fg-mute);}
.quota.out b,.quota.out p{color:var(--warn);}
.go .btn{width:100%;}
.go .hint{margin-top:8px;}
.facts{display:grid;gap:8px;margin:0;font-size:14px;line-height:1.7;}
.facts>div{display:grid;grid-template-columns:72px minmax(0,1fr);gap:8px;}
.facts dt{font-weight:600;}
.facts dd{margin:0;color:var(--fg-dim);}
.facts.idea>div{grid-template-columns:96px minmax(0,1fr);}
.facts.idea dt code{font-family:var(--mono);font-weight:600;overflow-wrap:anywhere;}
.facts.idea dd.rule{font-family:var(--mono);color:var(--fg);overflow-wrap:anywhere;}
.go~.facts{margin-top:12px;padding-top:24px;border-top:1px solid var(--line);}
.checks>div{grid-template-columns:96px minmax(0,1fr);}
.checks .f dt,.checks .f dd{color:var(--danger);}
.checks .x dd{color:var(--fg-mute);}
.warns{display:grid;gap:4px;margin:0;padding-left:16px;list-style:disc;font-size:14px;line-height:1.7;color:var(--warn);}
.kept{display:grid;grid-template-columns:minmax(0,1fr);margin:0;padding:0;list-style:none;}
.kept li{display:flex;align-items:center;gap:8px;padding:12px 0;border-top:1px solid var(--line);}
.kept div{flex:1;min-width:0;}
.kept .btn{flex:none;}
.kept .del{flex:none;margin:0 -8px;}
.kept b{display:block;overflow:hidden;font-size:16px;font-weight:600;line-height:1.5;text-overflow:ellipsis;white-space:nowrap;}
.kept span{font-size:14px;line-height:1.7;color:var(--fg-mute);}

/* 무대. 그림의 자리(.host)는 위아래 글자를 피하고 바로 새 크기가 된다. 움직이는 것은 무대의 높이뿐이다.
   자리가 높이의 2.7배보다 넓으면 3차원 그림의 오른쪽 끝이 잘려 폭을 그만큼으로 줄인다.
   3차원에서만 빛이 끊겨 보이지 않게 가장자리를 흐린다. 2차원은 글자가 가장자리까지 오므로 흐리지 않는다 */
.stagebox{min-width:0;overflow:hidden;border-radius:var(--r-panel);background:var(--panel);}
.pic{--h:max(50dvh,380px);--top:40px;--low:64px;--pic:calc(var(--h) - var(--top) - var(--low));position:relative;height:var(--h);overflow:hidden;transition:height var(--t-move) var(--ease);}
.pic.big{--h:max(100dvh - var(--bar),380px);}
.host{position:absolute;inset:var(--top) 0 auto;width:min(100%,var(--pic)*2.7);height:var(--pic);margin:0 auto;background:var(--panel);cursor:grab;}
.host.lit{--fade:transparent,#000 24px,#000 calc(100% - 24px),transparent;mask-image:linear-gradient(var(--fade)),linear-gradient(90deg,var(--fade));mask-composite:intersect;}
.host:active{cursor:grabbing;}
.host canvas{position:absolute;inset:0;width:100%;height:100%;}
.rec,.legend,.low{position:absolute;z-index:1;pointer-events:none;}
.rec{left:24px;top:16px;font-size:16px;font-weight:600;line-height:1.5;}
.legend{right:24px;top:16px;display:flex;flex-wrap:wrap;gap:4px 16px;margin:0;padding:0;list-style:none;font-size:14px;line-height:1.7;color:var(--fg-mute);}
.legend i{display:inline-block;width:10px;height:10px;margin-right:8px;border-radius:2px;}
.sw-done{background:var(--st-done);}
.sw-candidate{border:1px solid var(--st-candidate);background:color-mix(in srgb,var(--st-candidate) 14%,transparent);}
.sw-active{background:var(--st-active);}
.sw-compare{border:1px solid var(--st-compare);background:color-mix(in srgb,var(--st-compare) 16%,transparent);}
.sw-path{border:1px solid var(--st-path);background:color-mix(in srgb,var(--st-path) 20%,transparent);}
.sw-reject{border:1px dashed var(--st-reject);}
.low{left:24px;right:24px;bottom:16px;display:flex;align-items:flex-end;justify-content:space-between;gap:24px;}
.low .readout{flex:none;flex-wrap:nowrap;max-width:50%;}
.low :deep(.it){min-width:0;}
.low :deep(.v){overflow:hidden;max-width:240px;text-overflow:ellipsis;}
.now{display:grid;justify-items:end;gap:4px;min-width:0;}
.now p,.now code{overflow:hidden;max-width:100%;font-size:14px;line-height:1.6;text-overflow:ellipsis;white-space:nowrap;}
.now p{color:var(--fg-dim);}
.now p.chg{font-family:var(--mono);font-variant-numeric:tabular-nums;}
.now p.why{font-size:16px;font-weight:600;color:var(--fg);}
.now code{font-family:var(--mono);white-space:pre;color:var(--fg);}
.skel{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:24px;padding:0 16px;font-size:14px;line-height:1.6;text-align:center;font-variant-numeric:tabular-nums;color:var(--fg-dim);}
.board{display:grid;grid-template-columns:repeat(5,44px);gap:8px;}
.board span{height:44px;border-radius:var(--r-ctrl);background:var(--canvas-cell);animation:wave 2.4s infinite;animation-delay:calc(var(--d)*.12s);}
@keyframes wave{0%,60%,100%{background:var(--canvas-cell);}20%{background:var(--st-done);}}
.livehold{display:none;}
.livecode{width:460px;padding:8px;border:1px solid var(--line-2);border-radius:var(--r-panel);background:var(--panel-2);cursor:text;}
.livecode .code{max-height:420px;}

/* 무대 자리에 글로 쓰는 끝: 검증하지 못함, 시각화 없음 */
.end{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-content:start;min-height:380px;padding:24px;}
.end h2{font-size:24px;font-weight:600;line-height:1.3;}
.end p{max-width:640px;font-size:16px;line-height:1.7;color:var(--fg-dim);}
.cex{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;}
.cex h3{margin-bottom:8px;}

/* 조작대 */
.bar{padding:12px 24px;background:var(--panel-2);}
.line{display:flex;align-items:center;gap:16px;}
.line+.line{margin-top:8px;padding-top:8px;border-top:1px solid var(--line);}
.dock:empty{display:none;}
.sp{flex:1;}
.plains,.views{display:flex;gap:8px;}
.play{min-width:72px;}
.size{min-width:88px;}
.second{gap:32px;}
.bar .scrub{flex:1;grid-template-columns:auto minmax(0,1fr) 48px;}
.bar .rate{flex:none;grid-template-columns:auto 120px 24px;}
.view{flex-wrap:wrap;}
.opts{display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px;}
.keys{flex:1 1 100%;font-size:14px;line-height:1.7;color:var(--fg-mute);}

/* 탭과 코드 */
.pane{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:16px 24px 24px;}
.text{font-size:16px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--fg-dim);}
.cmeta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;}
.langs :deep(.tabs-head){padding:0;}
.state{font-size:14px;line-height:1.7;color:var(--fg-mute);}
.state.warn{color:var(--warn);}
.state.bad{color:var(--danger);}
.ctitle{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;font-size:16px;font-weight:600;color:var(--fg);}
.ctitle .state{font-weight:400;}
.pane .code{max-height:60dvh;margin:0 -24px;border-radius:0;}
.pane .code:last-child{margin-bottom:-24px;border-radius:0 0 var(--r-panel) var(--r-panel);}
table{width:100%;border-collapse:collapse;font-size:14px;line-height:1.7;}
th{font-weight:500;text-align:left;color:var(--fg-mute);}
th,td{padding:8px 0;border-bottom:1px solid var(--line);}
td{font-variant-numeric:tabular-nums;color:var(--fg-dim);}
td:first-child{color:var(--fg);}

/* 의견 보내기 */
.fb{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:12px;padding-top:24px;border-top:1px solid var(--line);}
.fb h3{font-size:16px;font-weight:600;color:var(--fg);}
.fb-item{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;border-radius:var(--r-ctrl);font-size:14px;line-height:1.6;text-align:left;color:var(--fg-dim);cursor:pointer;transition:color .2s;}
.fb-item:hover,.fb-item[aria-checked=true]{color:var(--fg);}
.box{flex:none;width:16px;height:16px;overflow:hidden;border:1px solid var(--fg-mute);border-radius:var(--r-ctrl);}
.box svg{display:block;width:16px;height:16px;margin:-1px;fill:none;stroke:var(--panel-2);stroke-width:2;visibility:hidden;}
[aria-checked=true] .box{border-color:var(--fg);background:var(--fg);}
[aria-checked=true] .box svg{visibility:visible;}

@media (max-width:1100px){
  .line{flex-wrap:wrap;}
  .first .sp{display:none;}
}
@media (max-width:860px){
  .lab{padding:64px 0 48px;}
  .head{grid-template-columns:minmax(0,1fr);gap:12px;padding-bottom:24px;}
  h1{font-size:32px;}
  .name p{font-size:16px;}
  .started .head{flex-direction:column;gap:0;}
  .started .crumb::after{content:none;}
  .started .eq{display:none;}
  /* 막대에는 점과 선만 두고 단계 이름은 아래 줄에 쓴다. 화면 낭독기는 막대의 이름을 그대로 읽는다 */
  .steps,.steps :deep(li){gap:8px;}
  .steps :deep(li){position:relative;}
  .steps :deep(.lbl){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
  .meta b{display:block;font-weight:600;color:var(--fg);}
  .meta b.bad{color:var(--danger);}
  .cols,.work{display:flex;flex-direction:column;align-items:stretch;gap:16px;}
  .col{gap:16px;}
  .stay{position:static;}
  .form{padding:16px;}
  textarea.tall{min-height:200px;}
  .pic{--h:360px;--top:64px;--low:96px;}
  .pic.big{--h:max(100dvh - var(--bar),70dvh);}
  .rec{left:16px;top:12px;}
  .legend{left:16px;right:16px;top:36px;flex-wrap:nowrap;overflow:hidden;white-space:nowrap;}
  .low{left:16px;right:16px;bottom:12px;flex-direction:column;align-items:flex-start;gap:4px;}
  .low .readout{max-width:100%;}
  .now{align-content:end;justify-items:start;width:100%;min-height:48px;}
  .now p.idle{white-space:normal;}
  .now code{font-size:13px;}
  .end{min-height:0;padding:16px;}
  .cex{grid-template-columns:repeat(2,minmax(0,1fr));}
  .cex>div:first-child{grid-column:1/-1;}
  .bar{padding:8px 12px 12px;}
  .second{gap:0;}
  .play{order:-1;width:100%;}
  .first{gap:8px;}
  .pick,.plains,.views{width:100%;}
  .plains .btn,.views .btn{flex:1;}
  .bar .scrub,.bar .rate{flex:none;grid-template-columns:128px minmax(0,1fr) 48px;}
  .kbd{display:none;}
  .pane{padding:12px 16px 16px;}
  .pane .code{margin:0 -16px;}
  .pane .code:last-child{margin-bottom:-16px;}
}
@media (prefers-reduced-motion:reduce){ .board span{animation:none;} .pic{transition:none;} }
</style>
