<script setup>
import { ref, shallowRef, reactive, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import AlgoViewport from './ui/AlgoViewport.vue'
import ControlPanel from './ui/ControlPanel.vue'
import AppButton from './ui/AppButton.vue'
import Hint from './ui/Hint.vue'
import Transport from './ui/Transport.vue'
import Tabs from './ui/Tabs.vue'
import CodeBlock from './ui/CodeBlock.vue'
import ListLink from './ui/ListLink.vue'
import Stepper from './ui/Stepper.vue'
import StatusPill from './ui/StatusPill.vue'
import { useAiPipeline, MAX_REPAIRS, KEEP_RESULTS, CUSTOM_INPUT_MAX } from '../composables/useAiPipeline.js'
import { useLabHotkeys } from '../composables/useLabHotkeys.js'
import { aiApi, createAiApi } from '../services/aiApi.js'
import { createFrameLab } from '../lib/frameLab.js'
import { createAutoRenderer, rendererSetting } from '@allgomath/scenekit/render/kitRenderer.js'
import { supportsLiveDom } from '@allgomath/scenekit/render/stage3d/liveDom.js'
import AiExtras from './ai/AiExtras.vue'
import { createTurnstileWidget } from '../lib/turnstile.js'

// AI Problem Lab: 문제 입력 -> 단계 진행 -> 실행 기록 재생(docs/10, docs/12 4~6절).
// 개발 서버에서 ?fake=ok|repair|fail|trace|none|escalate|revise 를 붙이면 allgomath-ai 대신 가짜 응답을 쓴다.
// 가짜 모듈은 개발 빌드에서만 동적으로 불러오므로 운영 번들에 들어가지 않는다.
const fakeScenario = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fake') : null
const demo = ref(null)
const apiReady = fakeScenario
  ? import('../services/aiFake.js').then((m) => { demo.value = m.DEMO; return createAiApi({ http: m.createFakeAiHttp({ scenario: fakeScenario }) }) })
  : Promise.resolve(aiApi())
// 메서드 호출을 실제 api 가 준비된 뒤로 미루는 얇은 대리 객체
const api = new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : async (...args) => (await apiReady)[k](...args)) })
const pipe = useAiPipeline({ api })
const S = pipe.state

const LIMIT = { statement: 12000, sample: 4000, samples: 5 }

// ---------- 입력 ----------
const form = reactive({ url: '', statement: '', samples: [{ input: '', output: '' }], site: null, number: null, title: null })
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
  form.statement = demo.value.statement
  form.samples = demo.value.samples.map((s) => ({ ...s }))
  form.site = null; form.number = null; form.title = null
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

function start() {
  if (!canStart.value) return
  tab.value = 'statement'
  lang.value = 'js'
  feedback.open = false
  feedback.sent = false
  resetCustom()
  pipe.start({
    statement: form.statement,
    samples: form.samples.map((s) => ({ input: s.input, output: s.output })),
    site: form.site, number: form.number, title: form.title,
  }, { turnstileToken: () => turnstile.take() })
  showSteps()
}

// 진행 단계 줄을 고정 머리말 아래로 스크롤한다(여백은 .steps 의 scroll-margin-top)
const stepsRef = ref(null)
async function showSteps() {
  await nextTick()
  const el = stepsRef.value && stepsRef.value.$el
  if (!el || typeof el.scrollIntoView !== 'function') return
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
}

// 입력 화면으로 나간다. 완료한 결과는 pipe.kept 에 남아 "최근 결과" 에서 다시 열 수 있다
function backToInput(withNewSample = false) {
  resetCustom()
  pipe.leave()
  if (withNewSample) addSample()
}

const kept = pipe.kept
function reopenResult(id) {
  resetCustom()
  if (!pipe.reopen(id)) return
  tab.value = canReplay.value ? 'code' : 'statement'
  lang.value = S.python.state === 'ok' ? lang.value : 'js'
  feedback.open = false
  feedback.sent = false
}

// ---------- 진행 ----------
const now = ref(Date.now())
let clock = null
onMounted(() => { clock = setInterval(() => { now.value = Date.now() }, 1000) })

const elapsed = computed(() => {
  if (!S.startedAt) return ''
  const sec = Math.max(0, Math.round(((S.finishedAt || now.value) - S.startedAt) / 1000))
  return sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
})

const STAGE_ORDER = ['intake', 'analyze', 'solve', 'visualize']
const steps = computed(() => {
  const labels = ['접수', '문제 분석', '풀이 작성 · 검사', '시각화']
  const at = Math.max(0, STAGE_ORDER.indexOf(S.stage))
  return labels.map((label, i) => {
    if (S.phase === 'done') return { label, state: 'done' }
    if (i < at) return { label, state: 'done' }
    if (i === at && S.phase === 'ended') return { label: i === 2 ? '풀이 검사 실패' : label, state: 'fail' }
    if (i === at && S.phase === 'running') return { label: i === 2 ? '풀이 작성 · 검사 중' : label, state: 'now' }
    return { label, state: '' }
  })
})

const metaLine = computed(() => {
  if (S.phase === 'running') {
    const p = S.progress ? ` · ${S.progress.done} / ${S.progress.total}` : ''
    return `경과 ${elapsed.value} · ${S.activity}${p}`
  }
  if (S.phase === 'done') return `완료 · ${elapsed.value}${S.grade === 'PARTIAL' ? ' · 기록을 줄여서 만들었습니다' : ''}`
  if (S.phase === 'ended') return `종료 · ${elapsed.value}`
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
  showSteps()
}

// 진행 중 격자 아래 문구: 현재 활동과 진행 수. 활동 문구가 비면 고정 문장을 쓴다
const skelCaption = computed(() => {
  if (!S.activity) return '풀이를 검사하고 있습니다. 끝나면 여기서 실행 기록을 재생합니다.'
  return `${S.activity}${S.progress ? ` · ${S.progress.done} / ${S.progress.total}` : ''}`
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

async function runCustomInput() {
  if (custom.busy || !custom.input.trim()) return
  custom.busy = true
  custom.result = null
  const wasCustom = isCustomSample.value
  try {
    const r = await pipe.runCustom(custom.input)
    if (!r) return
    custom.result = r
    custom.envelope = r.envelope
    if (r.envelope) chooseSample(S.envelopes.length)
    else if (wasCustom) chooseSample(0)
  } finally {
    custom.busy = false
  }
}

// 부가 화면이 넘긴 입력을 직접 입력 칸에 넣고 실행한다(재생 목록 끝에 붙는다)
async function runInputFromExtras(input) {
  custom.input = String(input == null ? '' : input)
  await runCustomInput()
}

watch(viewMode, (v) => { if (renderer) renderer.setMode(v) })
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

watch(() => S.envelopes, (envs) => {
  replayStarted = false
  if (!envs.length) return
  // focusSample 은 예제 번호다. 상한을 넘은 예제는 목록에서 빠지므로 meta.sample 로 찾는다
  const focus = S.plan && Number.isInteger(S.plan.focusSample) ? S.plan.focusSample : 0
  const at = envs.findIndex((e) => sampleNo(e, -1) === focus)
  sample.value = at >= 0 ? at : 0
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
  if (e.code === 'KeyF' && canReplay.value) { e.preventDefault(); expanded.value = !expanded.value }
}
onMounted(() => window.addEventListener('keydown', onKey))

const TAG_LABEL = { done: '처리함', candidate: '후보', active: '현재', compare: '비교 중', path: '지금까지의 답', reject: '버림' }
const legend = computed(() => (stat.value.legend || []).map((t) => ({ tag: t, label: TAG_LABEL[t] || t })))

const vpTitle = computed(() => {
  if (!canReplay.value) return S.phase === 'running' ? '시각화 준비 중' : '시각화'
  const line = stat.value.line
  const note = Number.isInteger(line) ? S.notes.find((n) => n.afterLine === line) : null
  if (note) return note.text
  return isCustomSample.value ? '내 입력 실행 기록' : `예제 ${sample.value + 1} 실행 기록`
})

const highlightLine = computed(() => (Number.isInteger(stat.value.line) && stat.value.line > 0 ? stat.value.line : null))

// ---------- 탭 ----------
const tab = ref('statement')
const lang = ref('js')
const tabOptions = computed(() => [
  { value: 'statement', label: '문제 원문' },
  { value: 'code', label: '풀이 코드', count: lang.value === 'py' ? 'PY' : 'JS' },
  { value: 'samples', label: '예제', count: S.problem ? S.problem.samples.length : 0 },
  ...(pipe.canRunCustom() ? [{ value: 'custom', label: '직접 실행' }] : []),
])

// 계획이 알린 대표 자료구조 이름(시각화용 풀이 안내에 쓴다)
const vizStructure = computed(() => (S.structureMissing && S.structureMissing.structure) || '')

// "실행 검증됨" 이 뜻하는 검사 범위. 정답 증명으로 읽히지 않게 한 검사만 적는다
const verifiedMeaning = computed(() => {
  const B = S.gates.B
  if (!B) return ''
  if (B.examplesOnly) return '예제로만 확인했습니다. 무작위 입력으로는 확인하지 못해 다른 입력에서도 맞는지는 알 수 없습니다.'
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
const history = computed(() => {
  const rows = []
  const A = S.gates.A, B = S.gates.B, C = S.gates.C
  const n = S.problem ? S.problem.samples.length : 0
  if (A) rows.push({ cls: A.ok ? '' : 'f', mark: A.ok ? 'ok' : 'x', name: '입력 형식', text: A.ok ? `예제 ${n}개 모두 해석` : '예제 입력을 해석하지 못함' })
  else rows.push({ cls: 'x', mark: '-', name: '입력 형식', text: S.phase === 'running' ? '분석 중' : '확인하지 않음' })
  if (B && B.ok) {
    const st = B.stats
    const fix = S.repairs.solve ? ` · 수정 ${S.repairs.solve}회` : ''
    rows.push({ cls: '', mark: 'ok', name: '풀이', text: B.examplesOnly ? `예제 대조만${fix}` : `완전탐색과 ${st.stressExecuted}건을 비교해 모두 일치${fix}` })
  } else if (B) {
    rows.push({ cls: 'f', mark: 'x', name: '풀이', text: `${B.failed === 'stress' ? `무작위 입력 ${B.stats.stressExecuted}건 중 불일치` : '검사 실패'} · 수정 ${S.repairs.solve}/${MAX_REPAIRS}회 사용` })
  } else rows.push({ cls: 'x', mark: '-', name: '풀이', text: S.phase === 'running' ? '진행 중' : '만들지 않음' })
  const V = S.vizGate
  if (S.vizSolution && V) rows.push({ cls: '', mark: 'ok', name: '시각화용 풀이', text: V.examplesOnly ? '예제 대조만 · 시간 검사 안 함' : `완전탐색과 ${V.stats.stressExecuted}건을 비교해 모두 일치, 시간은 검사하지 않음` })
  if (S.phase === 'done' && S.grade === 'NONE') rows.push({ cls: 'x', mark: '-', name: '기록', text: '만들지 않음 · 코드만 표시' })
  else if (C && C.ok) rows.push({ cls: '', mark: 'ok', name: '기록', text: '풀이와 출력이 같고, 같은 입력을 두 번 실행한 기록도 같음' })
  else rows.push({ cls: 'x', mark: '-', name: '기록', text: S.phase === 'running' ? '진행 중' : '만들지 않음' })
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
  pending: ' · 큰 정수 대조 중',
  ok: ' · 큰 정수 대조 일치',
  mismatch: ' · Python 번역과 출력이 다름',
  unchecked: ' · 큰 정수 대조 못 함',
}

const vhead = computed(() => {
  const n = S.problem ? S.problem.samples.length : 0
  const B = S.gates.B
  if (S.phase === 'done' && B) {
    const ic = intCheck.value
    const base = `예제 ${B.stats.examples}/${n}${B.examplesOnly ? ' · 예제 대조만' : ` · 무작위 입력 ${B.stats.stressExecuted}건 일치`}`
    if (ic === 'mismatch') return { tone: 'warn', text: `확인 필요 · ${base}${INT_CHECK_TEXT[ic]}` }
    // 예제만 대조한 풀이는 무작위 대조까지 한 풀이와 머리말을 나눈다
    if (B.examplesOnly) return { tone: 'warn', text: `예제만 통과 · ${base}${ic ? INT_CHECK_TEXT[ic] : ''}` }
    return { tone: ic === 'unchecked' ? 'warn' : 'ok', text: `실행 검증됨 · ${base}${ic ? INT_CHECK_TEXT[ic] : ''}` }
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
  'constraint-check-few': '입력 조건 검사를 통과한 무작위 입력이 적어 예제 대조만 했습니다.',
  'max-input-filtered': '최대 크기 입력 일부가 입력 조건 검사를 통과하지 못해 실행하지 않았습니다.',
  'brute-too-slow': '확인용 완전탐색 코드가 줄인 입력에서도 시간 안에 끝나지 않아 예제 대조만 했습니다.',
  'generator-failed': '문제 분석 결과로 무작위 입력을 만들지 못해 예제 대조만 했습니다.',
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

// 오른쪽 패널: 보이는 것만 01부터 차례로 번호를 붙인다
const panels = computed(() => ({
  problem: !!(S.problem && (S.problem.number || S.problem.title || (S.phase === 'done' && S.ir))),
  understood: !!(S.ir && S.phase !== 'done'),
  history: S.phase !== 'running',
  next: true,
}))
function panelNo(key) {
  const order = ['problem', 'understood', 'history', 'next'].filter((k) => panels.value[k])
  return String(order.indexOf(key) + 1).padStart(2, '0')
}
// 오른쪽 열의 순서. 재생할 기록이 있으면 탭 패널이 맨 위라 풀이 코드가 캔버스 옆에 온다
const sideOrder = computed(() => {
  if (!canReplay.value) return ['panels', 'tabs']
  // 크게 보기에서는 탭 패널만 둔다
  return expanded.value ? ['tabs'] : ['tabs', 'panels']
})
const GRADE_LABEL = { FULL: '전체 기록', PARTIAL: '일부 기록', NONE: '코드만' }

onBeforeUnmount(() => {
  if (clock) clearInterval(clock)
  window.removeEventListener('keydown', onKey)
  unmountLab()
  pipe.dispose()
})
</script>

<template>
  <main class="wrap">
    <div class="crumb">
      <ListLink /><span class="sep">/</span><span>AI Problem Lab</span>
    </div>
    <header class="head">
      <div class="l">
        <h1>AI Problem Lab</h1>
        <p class="sub">문제를 붙여 넣으면 풀이 코드를 만들고, 그 코드를 이 브라우저에서 실행한 기록을 재생합니다.</p>
        <div class="tags">
          <span class="chip">trace replay</span><span class="chip">browser sandbox</span><span class="chip">stress test</span>
        </div>
      </div>
      <div class="eqbig">frames = run(code, sample)</div>
    </header>

    <template v-if="S.phase !== 'input'">
      <Stepper ref="stepsRef" class="steps" :steps="steps" label="진행 단계" />
      <div class="ap-meta" aria-live="polite"><span>{{ metaLine }}</span></div>
    </template>

    <div class="workspace" :class="{ expanded }">
      <div class="main-col">
        <!-- 입력 -->
        <section v-if="S.phase === 'input'" class="panel">
          <div class="ap-tabbody">
            <div class="ap-sec first">
              <h3>문제 주소</h3>
              <div class="ap-url">
                <input v-model="form.url" type="url" placeholder="https://" aria-label="문제 주소" @keydown.enter.prevent="fetchUrl" />
                <AppButton variant="ghost" :disabled="fetchState.busy || !form.url.trim()" @click="fetchUrl">가져오기</AppButton>
              </div>
              <Hint v-if="fetchState.message" :class="fetchState.tone">{{ fetchState.message }}</Hint>
              <Hint v-else>가져오기가 안 되는 사이트는 아래에 문제와 예제를 붙여 넣어 주세요.</Hint>
            </div>
            <div v-if="form.number || form.title" class="ap-prob">
              <div class="ttl"><span v-if="form.number" class="no">{{ form.number }}</span><h2 v-if="form.title">{{ form.title }}</h2></div>
            </div>
            <div class="ap-sec">
              <h3><label for="ap-statement">문제</label></h3>
              <textarea id="ap-statement" v-model="form.statement" class="ap-ta tall" :maxlength="LIMIT.statement"
                placeholder="문제, 입력, 출력 설명을 붙여 넣어 주세요."></textarea>
              <Hint>{{ form.statement.length.toLocaleString() }} / {{ LIMIT.statement.toLocaleString() }}자</Hint>
            </div>
            <div class="ap-sec">
              <h3>예제</h3>
              <div v-for="(s, i) in form.samples" :key="i" class="ap-ex">
                <div>
                  <div class="k"><label :for="`ap-in-${i}`">예제 입력 {{ i + 1 }}</label></div>
                  <textarea :id="`ap-in-${i}`" v-model="s.input" class="ap-ta mono" :maxlength="LIMIT.sample"></textarea>
                </div>
                <div>
                  <div class="k">
                    <label :for="`ap-out-${i}`">예제 출력 {{ i + 1 }}</label>
                    <button v-if="form.samples.length > 1" type="button" class="ap-link" @click="removeSample(i)">삭제</button>
                  </div>
                  <textarea :id="`ap-out-${i}`" v-model="s.output" class="ap-ta mono" :maxlength="LIMIT.sample"></textarea>
                </div>
              </div>
              <div class="row">
                <AppButton variant="ghost" :disabled="form.samples.length >= LIMIT.samples" @click="addSample">+ 예제 추가</AppButton>
                <AppButton v-if="demo" variant="ghost" @click="fillDemo">예시 문제 넣기</AppButton>
              </div>
              <Hint>예제는 1~5개, 각 입력과 출력은 4,000자 이하입니다. 예제는 풀이를 검사하는 기준이 됩니다.</Hint>
            </div>
          </div>
        </section>

        <!-- 진행, 완료, 종료 -->
        <template v-else>
          <div class="viewport">
            <div v-if="S.phase === 'ended' && S.end" class="ap-end">
              <StatusPill :tone="S.end.kind === 'unverified' ? 'bad' : 'warn'">{{ S.end.kind === 'unverified' ? '검증하지 못함' : '종료' }}</StatusPill>
              <h2>{{ S.end.title }}</h2>
              <p>{{ S.end.message }}</p>
              <div v-if="S.end.counterexample && S.end.counterexample.input" class="ap-cex">
                <div><div class="k">{{ S.end.counterexample.brute != null ? '가장 짧은 불일치 입력' : '실패한 입력' }}</div><pre>{{ S.end.counterexample.input }}</pre></div>
                <div class="bad"><div class="k">풀이 출력</div><pre>{{ S.end.counterexample.solution ?? S.end.counterexample.actual ?? S.end.counterexample.status }}</pre></div>
                <div><div class="k">{{ S.end.counterexample.brute != null ? '완전탐색 출력' : '기대 출력' }}</div><pre>{{ S.end.counterexample.brute ?? S.end.counterexample.expected ?? '' }}</pre></div>
              </div>
              <template v-if="S.end.kind === 'unverified' && S.end.code">
                <div v-if="S.end.approach" class="ap-why"><div class="k">풀이 방법</div><p>{{ S.end.approach }}</p></div>
                <p>검사를 통과하지 못한 마지막 풀이는 풀이 코드 탭에 "검증하지 못함"으로 표시했습니다. 검증하지 못한 코드라서 실행 기록은 만들지 않았습니다. 직접 실행 탭에서 다른 입력을 넣어 실행해 볼 수 있습니다.</p>
              </template>
            </div>

            <div v-else-if="S.phase === 'done' && S.grade === 'NONE'" class="ap-end">
              <StatusPill tone="warn">시각화 없음</StatusPill>
              <h2>이 풀이는 실행 기록으로 그리지 않았습니다</h2>
              <div v-if="S.solution && S.solution.approach" class="ap-why"><div class="k">풀이 방법</div><p>{{ S.solution.approach }}</p></div>
              <div v-if="noneReasons.length" class="ap-why">
                <div class="k">시각화하지 못한 이유</div>
                <p v-for="(r, i) in noneReasons" :key="i">{{ r }}</p>
              </div>
              <p>검증된 풀이 코드는 풀이 코드 탭에서, 다른 입력의 출력은 직접 실행 탭에서 볼 수 있습니다.</p>
            </div>

            <AlgoViewport v-else class="ap-vp" :class="{ big: expanded }" aria-label="실행 기록 시각화">
              <template #expr><span class="vp-title" :title="vpTitle">{{ vpTitle }}</span></template>
              <template #bar-right>
                <div v-if="canReplay && replayList.length > 1" class="seg" role="group" aria-label="예제 선택">
                  <button v-for="(e, i) in replayList" :key="i" type="button" :class="{ on: sample === i }"
                    :aria-pressed="sample === i" @click="chooseSample(i)">{{ i < S.envelopes.length ? `예제 ${sampleNo(e, i) + 1}` : '내 입력' }}</button>
                </div>
                <button v-if="canReplay" type="button" class="iconbtn" :aria-label="expanded ? '원래 크기로' : '크게 보기'" @click="expanded = !expanded">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <template v-if="!expanded"><path d="M14 4h6v6" /><path d="M20 4l-7 7" /><path d="M10 20H4v-6" /><path d="M4 20l7-7" /></template>
                    <template v-else><path d="M4 14h6v6" /><path d="M10 14l-7 7" /><path d="M20 10h-6V4" /><path d="M14 10l7-7" /></template>
                  </svg>
                </button>
              </template>
              <template v-if="(S.grade === 'PARTIAL' || S.vizSolution) && canReplay" #notice>
                <div v-if="S.vizSolution" class="ap-banner">
                  <b>시각화용 풀이</b><p>이 그림은 대표 자료구조{{ vizStructure ? `(${vizStructure})` : '' }}를 쓰도록 따로 만든 풀이를 실행한 것입니다. 제출용 풀이와 시각화용 풀이는 풀이 코드 탭에 함께 있습니다.</p>
                </div>
                <div v-if="S.grade === 'PARTIAL'" class="ap-banner">
                  <b>일부 기록</b><p>{{ S.reasons.map((r) => r.detail).join(' ') || '일부만 기록했습니다.' }}</p>
                  <span v-if="S.notShown.length">보이지 않는 것: {{ S.notShown.join(', ') }}</span>
                  <span v-if="S.notShownIgnored.length">풀이의 변수가 아니어서 기록 범위를 정할 때 세지 않은 것: {{ S.notShownIgnored.join(', ') }}</span>
                </div>
                <p v-else-if="S.notShownIgnored.length" class="ap-ignored">풀이의 변수가 아니어서 기록 범위를 정할 때 세지 않은 것: {{ S.notShownIgnored.join(', ') }}</p>
              </template>
              <canvas v-if="canReplay" ref="canvasRef" @mousemove="onCanvasMove" @mouseleave="hover = null"></canvas>
              <div v-else class="ap-skel">
                <div class="board" aria-hidden="true"><span v-for="i in 25" :key="i"></span></div>
                <div class="cap">{{ skelCaption }}</div>
              </div>
              <div v-if="canReplay && !stat.frame" class="ap-idle">재생 전 상태입니다. 재생이나 다음 단계를 누르면 첫 단계부터 그립니다.</div>
              <template v-if="canReplay" #status>
                <div class="st-line">
                  <span>단계 <b>{{ stat.frame || 0 }}</b> / <b>{{ stat.total || 0 }}</b></span>
                  <span v-for="v in (stat.values || [])" :key="v.name">{{ v.name }} <b>{{ v.value }}</b></span>
                </div>
                <div v-if="stat.log" class="st-log">{{ stat.log }}</div>
                <div v-if="hoverText" class="st-src">출처 <b>{{ hoverText }}</b></div>
              </template>
              <template v-if="canReplay" #legend>
                <span v-for="l in legend" :key="l.tag" class="lg"><i :class="`sw-${l.tag}`"></i>{{ l.label }}</span>
              </template>
            </AlgoViewport>
            <Transport v-if="canReplay" bar toggle with-back :playing="playing" :speed="speed" :speed-min="1" :speed-max="30"
              speed-label="속도 (초당 단계 수)" @play="play" @pause="pause" @back="stepBack" @step="step" @reset="reset" @update:speed="onSpeed">
              <template #scrubber>
                <div class="scrub">
                  <input type="range" min="0" :max="stat.total || 0" :value="stat.frame || 0" aria-label="단계"
                    @input="(e) => seek(Number(e.target.value))" />
                  <span class="count"><b>{{ stat.frame || 0 }}</b> / {{ stat.total || 0 }}</span>
                </div>
              </template>
            </Transport>
            <div v-if="canReplay && (viewKind === 'stage' || viewKind === 'kit')" class="ap-view">
              <label>보기
                <select v-model="viewMode" aria-label="보기 방식">
                  <option value="3d">3차원</option>
                  <option value="2d">2차원</option>
                </select>
              </label>
              <label v-if="viewKind === 'stage'">높이
                <input v-model.number="viewDepth" type="range" min="0" max="2" step="0.05" aria-label="높이 배수" />
              </label>
              <button v-if="viewKind === 'stage'" type="button" class="ap-link" @click="rendererRef && rendererRef.resetView()">처음 방향</button>
              <label v-if="viewKind === 'stage' && liveCode && canLiveCode"><input v-model="liveCodeOn" type="checkbox" /> 그림에 코드도 표시</label>
              <span v-if="viewKind === 'stage'" class="ap-viewhint">끌면 돌아가고, 휠로 높이를 바꿉니다. Ctrl을 누르고 휠을 돌리면 확대됩니다. 오른쪽 버튼으로 끌면 옮겨지고, 층을 누르면 앞으로 나옵니다</span>
            </div>
            <div v-if="canReplay && liveCode" class="ap-livehold">
              <div ref="liveCodeRef" class="ap-livecode">
                <CodeBlock :code="liveCode" :highlight="highlightLine" label="무대 위 풀이 코드" />
              </div>
            </div>
            <p v-if="canReplay" class="ap-keys">Space로 재생하거나 멈추고, 왼쪽과 오른쪽 방향키로 한 단계씩 넘깁니다. R은 처음으로, F는 크게 보기입니다</p>
            <AiExtras v-if="canReplay" :S="S" :lab="labRef" :renderer="rendererRef" :canvas="canvasRef" :stat="stat" :run-input="runInputFromExtras" :envelope="replayList[sample] || null" />
          </div>
        </template>
      </div>

      <div class="controls">
        <div v-if="turnstile.enabled" v-show="S.phase === 'input'" ref="turnstileEl" class="ap-turnstile"></div>
        <template v-if="S.phase === 'input'">
          <ControlPanel number="01" title="시작">
            <div class="col">
              <div v-if="Q.remaining != null" class="ap-quota" :class="{ out: quotaOut }" aria-live="polite">
                <div class="row"><span>오늘 남은 새 문제</span><b>{{ Q.remaining }}<template v-if="Q.limit"> / {{ Q.limit }}</template>회</b></div>
                <p v-if="quotaOut">오늘 새 문제는 모두 썼습니다. 이미 만든 문제는 다시 열 수 있습니다. {{ quotaReset }}</p>
                <p v-else>처음 분석하는 문제를 시작할 때 1회 줄어듭니다. 이미 분석된 문제는 줄지 않습니다.</p>
              </div>
              <AppButton :disabled="!canStart" class="start" @click="start">시각화 만들기</AppButton>
              <div class="ap-facts">
                <div><b>분석</b><span>문제와 예제를 Claude API(Anthropic, 미국)로 보냅니다.</span></div>
                <div><b>저장</b><span>문제 원문은 서버에 남기지 않습니다.</span></div>
                <div><b>실행</b><span>코드는 이 브라우저 안의 격리된 영역에서만 실행됩니다.</span></div>
                <div><b>정답</b><span>채점 결과를 보장하지 않고, 무엇으로 검사했는지를 보여 줍니다.</span></div>
              </div>
              <Hint v-if="S.notice">직전 실행이 비정상적으로 끝났습니다. 같은 문제를 다시 시작하기 전에 다른 탭을 닫아 메모리를 확보해 주세요.</Hint>
            </div>
          </ControlPanel>
          <ControlPanel v-if="kept.length" number="02" title="최근 결과">
            <div class="col">
              <Hint>이 탭에서 만든 결과를 최근 {{ KEEP_RESULTS }}개까지 그대로 다시 엽니다. 서버 요청과 새 문제 횟수는 쓰지 않습니다. 탭을 닫거나 새로 고치면 지워집니다.</Hint>
              <div v-for="k in kept" :key="k.id" class="ap-kept">
                <div class="t">
                  <span v-if="k.number" class="no">{{ k.number }}</span>
                  <b>{{ k.title || k.summary || '제목 없는 문제' }}</b>
                  <span class="g">{{ GRADE_LABEL[k.grade] || '' }}</span>
                </div>
                <AppButton variant="ghost" @click="reopenResult(k.id)">다시 열기</AppButton>
              </div>
            </div>
          </ControlPanel>
          <ControlPanel :number="kept.length ? '03' : '02'" title="지원하지 않는 문제">
            <Hint>채점기와 입출력을 주고받는 문제와 그림을 봐야 풀 수 있는 문제는 시작되지 않거나 결과가 정확하지 않을 수 있습니다.</Hint>
          </ControlPanel>
        </template>

        <template v-else>
          <template v-for="part in sideOrder" :key="part">
            <section v-if="part === 'tabs'" class="panel">
              <Tabs v-model="tab" :options="tabOptions" label="문제와 코드">
                <template #default="{ value }">
                  <div class="ap-tabbody">
                    <template v-if="value === 'statement'">
                      <div v-if="S.problem && (S.problem.number || S.problem.title)" class="ap-prob">
                        <div class="ttl"><span v-if="S.problem.number" class="no">{{ S.problem.number }}</span><h2 v-if="S.problem.title">{{ S.problem.title }}</h2></div>
                      </div>
                      <p class="ap-text">{{ S.problem ? S.problem.statement : '' }}</p>
                    </template>

                    <template v-else-if="value === 'code'">
                      <div class="ap-cmeta">
                        <Tabs v-model="lang" :options="langOptions" variant="seg" label="언어" />
                        <template v-if="lang === 'js'">
                          <StatusPill v-if="S.solution && intCheck === 'mismatch'" tone="warn">큰 정수 확인 필요</StatusPill>
                          <StatusPill v-else-if="S.solution && S.gates.B && S.gates.B.examplesOnly" tone="warn">예제만 통과</StatusPill>
                          <StatusPill v-else-if="S.solution" tone="ok">실행 검증됨</StatusPill>
                          <StatusPill v-else-if="jsCode" tone="bad">검증하지 못함</StatusPill>
                        </template>
                        <template v-else>
                          <StatusPill v-if="S.python.state === 'ok'" tone="ok">출력 대조됨: {{ pyCount }}건</StatusPill>
                          <StatusPill v-else-if="S.python.state === 'fail'" tone="bad">번역 실패</StatusPill>
                          <StatusPill v-else-if="S.python.state === 'unavailable'" tone="warn">실행 환경 없음</StatusPill>
                        </template>
                      </div>
                      <template v-if="lang === 'js'">
                        <template v-if="jsCode">
                          <Hint v-if="S.solution">{{ verifiedMeaning }}</Hint>
                          <template v-if="S.vizSolution">
                            <div class="ap-ctitle"><b>시각화용 풀이</b><StatusPill :tone="S.vizGate && S.vizGate.examplesOnly ? 'warn' : 'ok'">{{ S.vizGate && S.vizGate.examplesOnly ? '예제만 통과' : '예제와 무작위 대조 통과' }}</StatusPill></div>
                            <Hint>재생과 줄 강조가 이 코드 기준입니다. {{ vizStructure ? `대표 자료구조(${vizStructure})를` : '대표 자료구조를' }} 쓰도록 따로 만든 풀이이며, 작은 입력에서만 실행하므로 최대 크기 입력 시간 검사는 하지 않았습니다.</Hint>
                            <CodeBlock class="code" :code="S.vizSolution.code" :highlight="highlightLine" label="시각화용 풀이 코드" />
                            <div class="ap-ctitle"><b>제출용 풀이</b></div>
                            <Hint>제출할 때는 이 코드를 씁니다.</Hint>
                            <CodeBlock class="code" :code="jsCode" :highlight="null" label="제출용 풀이 코드" />
                          </template>
                          <template v-else>
                            <Hint v-if="S.solution && canReplay">재생과 줄 강조가 이 코드 기준입니다.</Hint>
                            <Hint v-else-if="!S.solution">검사를 통과하지 못한 마지막 코드입니다. 검증하지 못한 풀이라 제출 결과를 알 수 없습니다.</Hint>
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
                          <div v-if="S.python.mismatch" class="ap-cex">
                            <div><div class="k">불일치 입력</div><pre>{{ S.python.mismatch.input }}</pre></div>
                            <div><div class="k">JavaScript 출력</div><pre>{{ S.python.mismatch.js }}</pre></div>
                            <div class="bad"><div class="k">Python 출력</div><pre>{{ S.python.mismatch.py || S.python.mismatch.status }}</pre></div>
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
                      <div class="ap-ex">
                        <div>
                          <div class="k"><label for="ap-custom-in">입력</label></div>
                          <textarea id="ap-custom-in" v-model="custom.input" class="ap-ta mono" :maxlength="CUSTOM_INPUT_MAX"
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
                          <div class="ap-ex"><div><div class="k">완전탐색 출력</div><pre>{{ custom.result.brute.stdout }}</pre></div></div>
                        </template>
                        <Hint v-else-if="custom.result.brute">확인용 완전탐색 코드는 이 입력에서 시간 안에 끝나지 않아 대조하지 못했습니다.</Hint>
                        <Hint v-if="custom.result.envelope">재생 영역의 예제 선택에 "내 입력" 을 추가했습니다.</Hint>
                        <Hint v-else-if="custom.result.traceWhy" class="warn">{{ CUSTOM_TRACE_WHY[custom.result.traceWhy] }}</Hint>
                      </template>
                      <Hint>입력 형식과 범위는 검사하지 않습니다. 문제의 조건을 벗어난 입력의 출력은 의미가 없습니다.</Hint>
                    </template>

                    <template v-else>
                      <div v-for="(s, i) in (S.problem ? S.problem.samples : [])" :key="i" class="ap-ex">
                        <div><div class="k">예제 입력 {{ i + 1 }}</div><pre>{{ s.input }}</pre></div>
                        <div><div class="k">예제 출력 {{ i + 1 }}</div><pre>{{ s.output }}</pre></div>
                      </div>
                    </template>
                  </div>
                </template>
              </Tabs>
            </section>
            <template v-else>
              <ControlPanel v-if="panels.problem" :number="panelNo('problem')" title="문제">
                <div class="ap-prob">
                  <div class="ttl"><span v-if="S.problem.number" class="no">{{ S.problem.number }}</span><h2 v-if="S.problem.title">{{ S.problem.title }}</h2></div>
                </div>
                <p v-if="S.ir" class="ap-restate dim">{{ S.ir.restatement }}</p>
              </ControlPanel>

              <ControlPanel v-if="panels.understood" :number="panelNo('understood')" title="이렇게 이해했습니다">
                <div class="col">
                  <p class="ap-restate">{{ S.ir.restatement }}</p>
                  <table v-if="varRows.length" class="ap-vt">
                    <thead><tr><th>입력</th><th>범위</th></tr></thead>
                    <tbody><tr v-for="v in varRows" :key="v.name"><td>{{ v.name }}</td><td>{{ v.range }}</td></tr></tbody>
                  </table>
                  <Hint>판정: {{ JUDGE_LABEL[S.ir.judge && S.ir.judge.type] || '출력 문자열 일치' }} · {{ S.ir.ambiguities && S.ir.ambiguities.length ? `모호한 점: ${S.ir.ambiguities.join(' / ')}` : '모호한 점 없음' }}</Hint>
                  <template v-if="S.phase === 'running' || S.phase === 'ended'">
                    <button v-if="!correction.open" type="button" class="ap-link" @click="correction.open = true">이해한 내용 바로잡기</button>
                    <template v-else>
                      <textarea v-model="correction.text" class="ap-ta" maxlength="500" aria-label="바로잡을 내용" placeholder="어느 부분을 다르게 읽어야 하는지 한 줄로 적어 주세요."></textarea>
                      <div class="row">
                        <AppButton variant="ghost" :disabled="!correction.text.trim()" @click="submitCorrection">다시 분석하기</AppButton>
                        <AppButton variant="ghost" @click="correction.open = false">취소</AppButton>
                      </div>
                    </template>
                  </template>
                </div>
              </ControlPanel>

              <ControlPanel v-if="panels.history" :number="panelNo('history')" title="검증 이력">
                <div class="col">
                  <p class="ap-vhead" :class="vhead.tone">{{ vhead.text }}</p>
                  <div class="ap-checks">
                    <div v-for="r in history" :key="r.name" :class="r.cls">
                      <i>{{ r.mark === 'ok' ? '✓' : r.mark === 'x' ? '✕' : '–' }}</i><b>{{ r.name }}</b><span>{{ r.text }}</span>
                    </div>
                  </div>
                  <ul v-if="warnings.length" class="ap-warn">
                    <li v-for="w in warnings" :key="w">{{ w }}</li>
                  </ul>
                  <template v-if="S.hash">
                    <Hint v-if="feedback.sent">의견을 보냈습니다. 고맙습니다.</Hint>
                    <button v-if="!feedback.open" type="button" class="ap-link" @click="feedback.open = true; feedback.sent = false">의견 보내기</button>
                    <div v-else class="ap-fb">
                      <h4>의견 보내기</h4>
                      <Hint>해당하는 항목을 모두 골라 주세요.</Hint>
                      <button v-for="it in FEEDBACK_ITEMS" :key="it.key" type="button" role="checkbox"
                        :aria-checked="feedback.kinds.includes(it.key)" class="fb-item" :class="{ on: feedback.kinds.includes(it.key) }"
                        @click="toggleKind(it.key)">
                        <span class="box" aria-hidden="true"></span><span>{{ it.label }}</span>
                      </button>
                      <label for="ap-fbtext" class="fb-label">자세한 내용 (선택)</label>
                      <textarea id="ap-fbtext" v-model="feedback.text" class="ap-ta" maxlength="1000"
                        placeholder="몇 번째 단계에서 무엇이 잘못 보였는지 적어 주시면 더 빨리 확인할 수 있습니다."></textarea>
                      <Hint>함께 보내는 정보: {{ feedbackInfo }}. 문제 원문과 예제는 보내지 않습니다.</Hint>
                      <Hint v-if="feedback.error" class="bad">{{ feedback.error }}</Hint>
                      <div class="row">
                        <AppButton variant="ghost" :disabled="!feedback.kinds.length || feedback.busy" @click="sendFeedback">보내기</AppButton>
                        <AppButton variant="ghost" @click="feedback.open = false">취소</AppButton>
                      </div>
                    </div>
                  </template>
                </div>
              </ControlPanel>

              <ControlPanel :number="panelNo('next')" :title="S.phase === 'running' ? '진행' : '다음 단계'">
                <div class="col">
                  <template v-if="S.phase === 'running'">
                    <Hint>단계마다 서버가 코드를 만들고, 이 브라우저가 그 코드를 실행해 검사합니다. 몇 분이 걸릴 수 있습니다.</Hint>
                    <AppButton variant="ghost" class="start" @click="backToInput()">중단하고 입력으로</AppButton>
                  </template>
                  <template v-else-if="S.phase === 'ended'">
                    <Hint>예제를 하나 더 추가해 다시 시작할 수 있습니다. 같은 문제는 저장된 단계부터 이어집니다.</Hint>
                    <div class="row">
                      <AppButton variant="ghost" :disabled="form.samples.length >= LIMIT.samples" @click="backToInput(true)">+ 예제 추가</AppButton>
                      <AppButton variant="ghost" @click="backToInput()">입력으로</AppButton>
                    </div>
                  </template>
                  <template v-else>
                    <Hint>풀이 코드 탭에서 Python 번역을, 직접 실행 탭에서 다른 입력의 출력을 볼 수 있습니다. 새 문제로 가도 이 결과는 입력 화면의 최근 결과에서 다시 열 수 있습니다.</Hint>
                    <AppButton variant="ghost" class="start" @click="backToInput()">새 문제</AppButton>
                  </template>
                </div>
              </ControlPanel>
            </template>
          </template>
        </template>
      </div>
    </div>
  </main>
</template>

<style scoped>
/* 상자가 안 보일 때 빈 자리가 남지 않게 controls 의 줄 간격(16px)을 상쇄한다 */
.ap-turnstile { margin-bottom: -16px; }
.wrap{max-width:1280px;margin:0 auto;padding:96px 40px 40px;position:relative;z-index:3;}
.crumb{display:flex;align-items:center;gap:12px;font-size:16px;color:var(--fg-mute);margin-bottom:24px;}
.crumb .sep{opacity:.5;}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:30px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:34px;}
.head .l{display:flex;flex-direction:column;gap:16px;}
.head h1{font-size:clamp(34px,5vw,64px);font-weight:700;letter-spacing:-.035em;line-height:.98;color:var(--fg);}
.head .sub{color:var(--fg-dim);font-size:15px;max-width:48ch;}
.tags{display:flex;gap:8px;flex-wrap:wrap;}
.chip{font-family:var(--num);font-size:11px;letter-spacing:.05em;color:var(--fg-mute);border:1px solid var(--line);padding:5px 11px;border-radius:20px;}
.eqbig{font-family:var(--serif);font-style:italic;font-size:clamp(22px,3vw,34px);color:var(--acc);white-space:nowrap;}

.steps{margin-top:22px;scroll-margin-top:86px;}
.ap-meta{display:flex;justify-content:space-between;gap:12px;margin-top:12px;font-size:12px;color:var(--fg-mute);}

.workspace{display:grid;grid-template-columns:1.55fr 1fr;gap:24px;margin-top:30px;align-items:start;}
/* 크게 보기: 캔버스 열을 넓히고 오른쪽 열에는 탭 패널(코드)만 남긴다 */
.workspace.expanded{grid-template-columns:minmax(0,1.7fr) minmax(340px,1fr);}
.main-col{display:flex;flex-direction:column;gap:22px;min-width:0;}
.controls{display:flex;flex-direction:column;gap:16px;min-width:0;}
.viewport,.panel{border:1px solid var(--line);border-radius:var(--r-panel);background:var(--panel);overflow:hidden;position:relative;min-width:0;}
.col{display:flex;flex-direction:column;gap:12px;min-width:0;}
.row{display:flex;gap:10px;flex-wrap:wrap;}
.start{align-self:flex-start;}

/* 캔버스 높이는 창 높이를 따른다. 낮은 창에서도 캔버스와 재생 조작이 한 화면에 들어온다 */
.ap-vp :deep(.vp-canvas){height:clamp(320px,calc(100vh - 300px),480px);}
.ap-view{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;margin-top:8px;font-size:12.5px;color:var(--fg-dim);}
.ap-view label{display:flex;align-items:center;gap:6px;}
.ap-view select{font:inherit;color:var(--fg);background:var(--canvas-cell);border:1px solid var(--line-2);border-radius:6px;padding:3px 8px;}
.ap-viewhint{color:var(--fg-mute);}
.ap-vp.big :deep(.vp-canvas){height:clamp(360px,calc(100vh - 240px),680px);}
.ap-keys{margin:0;padding:0 18px 12px;font-size:12px;color:var(--fg-mute);background:var(--panel);}
/* 제목은 항상 두 줄 높이를 차지하고 넘치면 말줄임한다. 프레임마다 문장 길이가 달라도 캔버스 위치가 바뀌지 않는다 */
.vp-title{font-family:var(--sans);font-style:normal;font-size:15px;font-weight:600;color:var(--fg);line-height:1.4;height:2.8em;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.ap-vp :deep(.vp-bar .expr){flex:1;min-width:0;}
.ap-vp :deep(.vp-bar .right){flex:none;}
.seg{display:flex;gap:6px;flex-wrap:wrap;}
.seg button{font-family:var(--num);font-size:12px;color:var(--fg-dim);background:transparent;border:1px solid var(--line);border-radius:var(--r-ctrl);padding:7px 10px;cursor:pointer;white-space:nowrap;}
.seg button:hover{color:var(--fg);}
.seg button.on{color:var(--acc);border-color:color-mix(in srgb,var(--acc) 40%,transparent);background:var(--acc-ghost);}
.iconbtn{display:inline-grid;place-items:center;width:34px;height:34px;flex:none;border:1px solid var(--line-2);border-radius:var(--r-ctrl);color:var(--fg-dim);background:transparent;cursor:pointer;}
.iconbtn:hover{color:var(--acc);border-color:var(--acc);}
.ap-banner{padding:10px 18px;border-bottom:1px solid color-mix(in srgb,var(--warn) 30%,transparent);background:var(--warn-ghost);font-size:13px;line-height:1.6;color:var(--fg);display:flex;flex-direction:column;gap:4px;}
.ap-banner b{font-family:var(--num);font-size:11px;color:var(--warn);font-weight:400;letter-spacing:.06em;}
.ap-banner p{margin:0;}
.ap-banner span{color:var(--fg-mute);font-size:12px;}
.ap-ignored{margin:0;padding:6px 18px;border-bottom:1px solid var(--line);font-size:12px;color:var(--fg-mute);}
.ap-idle{position:absolute;left:0;right:0;bottom:14px;z-index:2;text-align:center;font-size:12px;color:var(--fg-mute);pointer-events:none;}
.ap-kept{display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid var(--line);border-radius:var(--r-ctrl);padding:10px 12px;}
.ap-kept .t{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:13px;color:var(--fg-dim);}
.ap-kept .t b{font-weight:600;color:var(--fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.ap-kept .no{font-family:var(--num);font-size:12px;color:var(--acc);flex:none;}
.ap-kept .g{font-size:12px;color:var(--fg-mute);flex:none;}
.ap-ex pre.bad{color:var(--danger);border-color:color-mix(in srgb,var(--danger) 35%,transparent);}
.ap-ex pre.dim{color:var(--fg-mute);}
.ap-skel{position:absolute;inset:0;display:grid;place-items:center;}
/* 격자 칸은 낮은 창에서 줄여 아래 문구와 겹치지 않게 한다 */
.ap-skel .board{--cell:clamp(30px,calc((100vh - 420px) / 5),52px);display:grid;grid-template-columns:repeat(5,var(--cell));gap:6px;}
.ap-skel .board span{height:var(--cell);border-radius:6px;background:var(--panel-2);}
.ap-skel .cap{position:absolute;left:0;right:0;bottom:22px;text-align:center;font-size:13px;color:var(--fg-mute);}
.st-line{display:flex;flex-wrap:wrap;gap:4px 16px;}
.st-line b{color:var(--acc);font-weight:400;}
.st-log{font-family:var(--sans);color:var(--fg-dim);}
.st-src{color:var(--fg-dim);}
.st-src b{color:var(--acc);font-weight:400;}
.lg{display:inline-flex;align-items:center;font-size:12px;color:var(--fg-mute);}
.lg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;}
.sw-done{background:var(--st-done);}
.sw-candidate{border:1.5px solid var(--st-candidate);background:color-mix(in srgb,var(--st-candidate) 14%,transparent);}
.sw-active{background:var(--st-active);}
.sw-compare{border:1.5px solid var(--st-compare);background:color-mix(in srgb,var(--st-compare) 16%,transparent);}
.sw-path{border:1.5px solid var(--st-path);background:color-mix(in srgb,var(--st-path) 20%,transparent);}
.sw-reject{border:1.5px dashed var(--st-reject);}
.scrub{display:flex;align-items:center;gap:10px;flex:1 1 200px;min-width:160px;}
.scrub input{flex:1;min-width:0;accent-color:var(--acc);}
.count{font-family:var(--num);font-size:12px;color:var(--fg-dim);white-space:nowrap;}
.count b{color:var(--acc);font-weight:400;}

.ap-end{padding:30px 28px 32px;display:flex;flex-direction:column;gap:14px;align-items:flex-start;}
.ap-end h2{font-size:24px;font-weight:700;letter-spacing:-.02em;}
.ap-end p{color:var(--fg-dim);font-size:15px;line-height:1.7;max-width:58ch;}
.ap-cex{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;width:100%;}
.ap-cex .k{font-size:12px;color:var(--fg-mute);margin-bottom:6px;}
.ap-cex pre,.ap-ex pre{margin:0;font-family:var(--mono);font-size:13px;line-height:1.5;background:var(--bg-2);border:1px solid var(--line);border-radius:var(--r-ctrl);padding:10px 12px;color:var(--fg);white-space:pre-wrap;word-break:break-all;max-height:220px;overflow:auto;}
.ap-cex .bad pre{color:var(--danger);border-color:color-mix(in srgb,var(--danger) 35%,transparent);}

.ap-tabbody{padding:20px 22px 24px;display:flex;flex-direction:column;gap:14px;min-width:0;}
.ap-why{display:flex;flex-direction:column;gap:4px;max-width:58ch;}
.ap-why .k{font-family:var(--num);font-size:11px;color:var(--fg-mute);letter-spacing:.06em;}
.ap-why p{margin:0;}
.ap-ctitle{display:flex;align-items:center;gap:10px;font-size:14px;}
.ap-cmeta{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;}
.code{min-width:0;max-height:360px;}
.ap-livehold{display:none;}
.ap-livecode{box-sizing:border-box;width:460px;padding:10px;background:var(--bg-2);border:1px solid var(--line-2);border-radius:8px;cursor:text;}
.ap-livecode :deep(.code){max-height:420px;}
.ap-text{font-size:15px;line-height:1.8;color:var(--fg);white-space:pre-wrap;word-break:break-word;}
.ap-prob .ttl{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;}
.ap-prob .no{font-family:var(--num);font-size:13px;color:var(--acc);}
.ap-prob h2{font-size:24px;font-weight:700;letter-spacing:-.02em;}
.ap-sec{padding:16px 0 0;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px;}
.ap-sec.first{border-top:0;padding-top:0;}
.ap-sec h3{font-size:13px;font-weight:600;color:var(--fg-mute);}
.ap-url{display:flex;gap:10px;flex-wrap:wrap;}
.ap-url input{flex:1 1 320px;min-width:0;box-sizing:border-box;background:var(--bg-2);border:1px solid var(--line-2);border-radius:var(--r-ctrl);color:var(--fg);font-family:var(--num);font-size:13px;padding:11px 14px;}
.ap-url input::placeholder{color:var(--fg-mute);}
.ap-ta{width:100%;box-sizing:border-box;min-height:84px;background:var(--bg-2);border:1px solid var(--line-2);border-radius:var(--r-ctrl);color:var(--fg);font-family:var(--sans);font-size:13px;line-height:1.6;padding:10px 12px;resize:vertical;}
.ap-ta.tall{min-height:220px;}
.ap-ta.mono{font-family:var(--mono);min-height:96px;}
.ap-ex{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;}
.ap-ex .k{display:flex;justify-content:space-between;font-size:12px;color:var(--fg-mute);margin-bottom:4px;}
.ap-link{align-self:flex-start;font-size:12px;color:var(--fg-dim);background:none;border:0;border-bottom:1px solid var(--line-2);padding:0 0 1px;cursor:pointer;}
.ap-link:hover{color:var(--acc);border-color:var(--acc);}

.ap-quota{display:flex;flex-direction:column;gap:6px;border:1px solid var(--line);border-radius:var(--r-ctrl);padding:12px 14px;}
.ap-quota .row{display:flex;justify-content:space-between;align-items:baseline;gap:10px;font-size:13px;color:var(--fg-dim);}
.ap-quota b{font-family:var(--num);font-size:15px;font-weight:600;color:var(--fg);}
.ap-quota p{margin:0;font-size:12px;line-height:1.55;color:var(--fg-mute);}
.ap-quota.out{border-color:color-mix(in srgb,var(--warn) 40%,transparent);}
.ap-quota.out b,.ap-quota.out p{color:var(--warn);}
.ap-facts{display:flex;flex-direction:column;gap:12px;}
.ap-facts div{display:grid;grid-template-columns:44px 1fr;gap:10px;font-size:13px;line-height:1.55;color:var(--fg-dim);}
.ap-facts b{font-weight:600;color:var(--fg);}
.ap-restate{font-size:15px;line-height:1.7;color:var(--fg);}
.ap-restate.dim{font-size:13px;color:var(--fg-dim);margin-top:8px;}
.ap-vt{width:100%;border-collapse:collapse;font-size:13px;}
.ap-vt th{text-align:left;font-weight:500;font-size:12px;color:var(--fg-mute);padding:0 0 6px;border-bottom:1px solid var(--line);}
.ap-vt td{padding:8px 0;border-bottom:1px solid var(--line);color:var(--fg-dim);}
.ap-vt td:first-child{color:var(--fg);font-weight:500;font-family:var(--num);}
.ap-vhead{font-size:15px;color:var(--fg);}
.ap-vhead.bad{color:var(--danger);}
.ap-vhead.warn{color:var(--warn);}
.ap-checks{display:flex;flex-direction:column;gap:9px;}
.ap-checks div{display:grid;grid-template-columns:18px 72px 1fr;gap:8px;font-size:13px;color:var(--fg-dim);align-items:baseline;}
.ap-checks i{font-style:normal;font-family:var(--num);color:var(--acc);}
.ap-checks .f i,.ap-checks .f b{color:var(--danger);}
.ap-checks .x i{color:var(--fg-mute);}
.ap-checks b{font-weight:600;color:var(--fg);}
.ap-warn{margin:0;padding-left:18px;font-size:12px;color:var(--warn);display:flex;flex-direction:column;gap:4px;}
.ap-fb{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--line);padding-top:16px;}
.ap-fb h4{font-size:15px;font-weight:600;margin:0;}
.fb-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;font-family:var(--sans);font-size:13px;color:var(--fg-dim);background:transparent;border:1px solid var(--line);border-radius:var(--r-ctrl);padding:9px 12px;cursor:pointer;}
.fb-item .box{width:14px;height:14px;border:1.5px solid var(--line-2);border-radius:4px;flex:none;}
.fb-item.on{color:var(--fg);border-color:color-mix(in srgb,var(--acc) 40%,transparent);}
.fb-item.on .box{background:var(--acc);border-color:var(--acc);}
.fb-label{font-size:12px;color:var(--fg-mute);}
:deep(.hint.ok){color:var(--acc);}
:deep(.hint.warn){color:var(--warn);}
:deep(.hint.bad){color:var(--danger);}

@media (max-width:960px){
  .workspace,.workspace.expanded{grid-template-columns:minmax(0,1fr);}
  .ap-cex{grid-template-columns:minmax(0,1fr);}
}
@media (max-width:760px){
  .wrap{padding:84px 18px 32px;}
  .ap-vp :deep(.vp-canvas){height:clamp(320px,calc(100vh - 300px),420px);}
  .ap-keys{display:none;}
  .ap-ex{grid-template-columns:minmax(0,1fr);}
}
</style>
