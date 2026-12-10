<script setup>
// 개발 전용 무대 확인 화면. 직접 쓴 풀이를 실제 게이트(runKitGate)로 기록해 3차원 무대와 2차원 캔버스로 재생한다.
// Claude API 를 부르지 않는다. 풀이는 sandbox(iframe + Worker)에서 돈다.
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { createFrameLab } from '../../lib/frameLab.js'
import { createSandboxRunner } from '../../lib/sandbox/host.js'
import { runKitGate } from '../../lib/gates/kitGate.js'
import { createAutoRenderer } from '@allgomath/scenekit/render/kitRenderer.js'
import { SAMPLES } from './stage/samples.js'

const q = new URLSearchParams(location.search)
const sampleId = ref(SAMPLES.some((s) => s.id === q.get('sample')) ? q.get('sample') : SAMPLES[0].id)
const sample = computed(() => SAMPLES.find((s) => s.id === sampleId.value))
const canvasRef = ref(null)
const stat = shallowRef({ frame: 0, total: 0 })
const status = ref('준비 중')
const failure = ref(null)
const hover = ref(null)
const playing = ref(false)
const speed = ref(4)
const mode = ref(q.get('mode') === '2d' ? '2d' : '3d')
const depth = ref(q.get('depth') !== null ? Number(q.get('depth')) : 1)
const current = ref('')
// 확인용: 주소 인자 live=1 이면 풀이 코드 목록을 3차원 무대 안의 판으로 올린다
const live = q.get('live') === '1'
const codeRef = ref(null)
// 장면 안에서 입력 고치기: 대응(edit), 실행 대기 중인 입력, 지금 장면을 만든 입력, 상태
const edit = computed(() => sample.value.edit || null)
const editText = ref('')
const goodText = ref('')
const whatIf = ref({ state: 'idle', message: '' })
const WHATIF_FAILED = new Set(['bad-format', 'timeout', 'error', 'gate', 'locked', 'outside'])
const whatIfFailed = computed(() => WHATIF_FAILED.has(whatIf.value.state))
const runFailed = computed(() => whatIfFailed.value && whatIf.value.state !== 'locked' && whatIf.value.state !== 'outside')
const limitMs = Number(q.get('limit')) > 0 ? Number(q.get('limit')) : 5000
// 확인용: 다시 실행할 때 풀이 앞에 넣는 빈 반복 횟수(백만 단위). 도는 동안과 시간 초과 화면을 보는 데 쓴다
// sandbox 는 시계를 고정하므로 시간이 아니라 반복 횟수로 늦춘다
const spinM = Number(q.get('spin')) > 0 ? Number(q.get('spin')) : 0

let runner = null
let lab = null
let renderer = null
let input = null
let lastEnv = null
let token = 0

// 예시의 풀이를 입력 text 로 돌리고 게이트로 기록을 만든다.
// 결과: { ok: true, env, input } | { ok: false, kind: 'timeout' | 'error' | 'gate', message, detail }
async function record(s, text, timeoutMs, spin = 0) {
  const wait = spin > 0 ? `{ let k = 0; for (let i = 0; i < ${Math.round(spin * 1e6)}; i++) k ^= i; if (k === 0.5) console.log(k) }\n` : ''
  const plain = await runner.run('js', { code: wait + s.code, stdin: text, timeoutMs })
  if (plain.status === 'timeout') return { ok: false, kind: 'timeout', message: `풀이가 ${timeoutMs}ms 안에 끝나지 않았습니다`, detail: plain.error }
  if (plain.status !== 'ok') return { ok: false, kind: 'error', message: `풀이 실행 실패(${plain.status})`, detail: plain.error }
  const composition = { insertions: s.insertions, notes: [], scene: s.scene, notShown: [], claims: [] }
  const g = await runKitGate({
    solutionCode: s.code, plan: { focusSample: 0 }, composition, required: [],
    examples: [{ input: text, output: plain.stdout }], run: runner.run, custom: false,
  })
  if (!g.ok) return { ok: false, kind: 'gate', message: `게이트 실패: ${g.failed}`, detail: g.repair }
  const env = g.envelopes.find((e) => e.frames.length > 0) || g.envelopes[0]
  return { ok: true, env, input: { record: 'kit', composition: { ...composition, scene: g.scene } }, stdout: plain.stdout }
}

async function load() {
  const s = sample.value
  const mine = ++token
  status.value = '실행 중'
  failure.value = null
  hover.value = null
  editText.value = s.input
  goodText.value = s.input
  whatIf.value = { state: 'idle', message: '' }
  if (lab) lab.clearTrace()
  const r = await record(s, s.input, 5000)
  if (mine !== token) return
  if (!r.ok) { status.value = r.kind === 'gate' ? r.message : '풀이 실행 실패'; failure.value = r.detail; return }
  input = r.input
  lastEnv = r.env
  lab.setTrace(r.env)
  lab.seek(Number(q.get('head')) || 0)
  status.value = `프레임 ${r.env.frames.length}개`
}

// 고친 입력 text 로 다시 기록한다. 도는 동안과 실패하면 이전 기록을 그대로 보여 주고 상태만 바꾼다
async function rerun(text, opts = {}) {
  const ed = edit.value
  if (!ed || !runner) return
  editText.value = text
  const v = ed.check(text)
  if (!v.ok) { token++; whatIf.value = { state: 'bad-format', message: `입력이 형식에 맞지 않습니다. ${v.message}` }; return }
  const mine = ++token
  const c = opts.change
  const what = c ? `[${c.at.join('][')}] 칸을 '${c.from}' 에서 '${c.to}' 로 바꿈(${ed.where(c.at)})` : '입력을 고침'
  whatIf.value = { state: 'running', message: `${what}. 풀이를 다시 돌리는 중` }
  const before = stat.value
  const wasEnd = before.total > 0 && before.frame >= before.total
  const r = await record(sample.value, text, opts.timeoutMs || limitMs, spinM)
  if (mine !== token) return
  if (!r.ok) { whatIf.value = { state: r.kind, message: `${what}. ${r.message}. 이전 기록을 보여 줍니다`, detail: r.detail }; return }
  input = r.input
  lastEnv = r.env
  goodText.value = text
  failure.value = null
  lab.setTrace(r.env)
  const n = r.env.frames.length
  lab.seek(wasEnd ? n : Math.min(before.frame, n))
  status.value = `프레임 ${n}개`
  whatIf.value = { state: 'ok', message: `${what}. 새 기록 프레임 ${n}개, 출력 ${r.stdout.trim()}` }
}

// 무대가 넘긴 click 또는 2차원 캔버스의 click. 대응이 있는 판의 칸이면 입력을 고쳐 다시 돌린다
function onClick(e) {
  const ed = edit.value
  if (!ed || !renderer || !canvasRef.value) return
  const r = canvasRef.value.getBoundingClientRect()
  const h = renderer.hit(e.clientX - r.left, e.clientY - r.top)
  if (!h || h.name !== ed.name || !Array.isArray(h.at) || h.at.length !== 2) return
  const t = ed.toggle(editText.value, h.at)
  if (!t.ok) { whatIf.value = { state: t.kind, message: t.reason }; return }
  rerun(t.text, { change: t })
}

function revert() {
  token++
  editText.value = goodText.value
  whatIf.value = { state: 'idle', message: '' }
}

function onMove(e) {
  if (!renderer || !canvasRef.value) return
  const r = canvasRef.value.getBoundingClientRect()
  const h = renderer.hit(e.clientX - r.left, e.clientY - r.top)
  hover.value = h ? `${h.name ?? h.view}${Number.isInteger(h.layer) ? `[${h.layer}]` : ''}${h.at === null || h.at === undefined ? '' : `[${[].concat(h.at).join('][')}]`}${Number.isInteger(h.line) ? ` · ${h.line}번 줄에서 기록` : ''}` : null
}

function toggle() { if (!lab) return; if (lab.isPlaying()) lab.pause(); else lab.play(); playing.value = lab.isPlaying() }
function step() { if (lab) lab.step() }
function back() { if (lab) lab.seek(stat.value.frame - 1) }
function reset() { if (lab) lab.reset() }

function onKey(e) {
  if (e.target && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return
  if (e.key === ' ') { e.preventDefault(); toggle() } else if (e.key === 'ArrowRight') step()
  else if (e.key === 'ArrowLeft') back()
}

onMounted(() => {
  runner = createSandboxRunner()
  renderer = createAutoRenderer('kit', { mode: mode.value, depth: depth.value, onDepth: (v) => { depth.value = Math.round(v * 100) / 100 } })
  lab = createFrameLab(canvasRef.value, {
    renderer, speed: speed.value, getInput: () => input,
    onStat: (s) => { stat.value = s; playing.value = !!(lab && lab.isPlaying()); current.value = renderer.current() },
  })
  window.addEventListener('keydown', onKey)
  // 확인용: 자동화 도구가 재생 위치와 무대 상태를 읽고 옮긴다
  if (live) renderer.attachDom(codeRef.value)
  window.__stageLab = {
    lab, renderer, stat: () => stat.value, embedded: () => renderer.domAttached(),
    env: () => lastEnv,
    whatIf: () => ({ ...whatIf.value, text: editText.value, good: goodText.value }),
    rerun: (text, o) => rerun(text, o),
  }
  load()
})

onBeforeUnmount(() => {
  token++
  window.removeEventListener('keydown', onKey)
  if (lab) lab.dispose()
  if (renderer) renderer.dispose()
  if (runner) runner.dispose()
  delete window.__stageLab
})

watch(sampleId, load)
watch(speed, (v) => lab && lab.setSpeed(v))
watch(mode, (v) => renderer && renderer.setMode(v))
watch(depth, (v) => renderer && renderer.setDepth(v))
</script>

<template>
  <main class="sl">
    <header class="sl-head">
      <h1>무대 확인</h1>
      <label>예시
        <select v-model="sampleId">
          <option v-for="s in SAMPLES" :key="s.id" :value="s.id">{{ s.title }}</option>
        </select>
      </label>
      <span class="sl-status" :class="{ bad: failure }">{{ status }}</span>
    </header>
    <p class="sl-note">{{ sample.note }}</p>

    <section class="sl-body">
      <div class="sl-stage">
        <div class="sl-canvas">
          <canvas ref="canvasRef" @mousemove="onMove" @mouseleave="hover = null" @click="onClick"></canvas>
          <div v-if="whatIf.state === 'running'" class="sl-wi-badge">다시 실행 중</div>
          <div v-else-if="runFailed" class="sl-wi-badge bad">{{ whatIf.state === 'bad-format' ? '입력 형식 오류' : whatIf.state === 'timeout' ? '시간 초과' : '다시 실행 실패' }} · 이전 기록을 보여 줍니다</div>
        </div>
        <p class="sl-hint" v-if="current === 'stage'">끌어서 돌리기 · 휠로 평면과 입체 사이 · Ctrl+휠로 확대 · 오른쪽 단추로 옮기기 · 두 번 눌러 처음 방향</p>
        <p class="sl-hint" v-if="edit">{{ edit.label }}: 판의 칸을 누르면 입력에서 그 칸을 바꾸고 풀이를 다시 돌립니다</p>
        <div class="sl-bar">
          <button type="button" @click="toggle">{{ playing ? '멈춤' : '재생' }}</button>
          <button type="button" @click="back">이전</button>
          <button type="button" @click="step">다음</button>
          <button type="button" @click="reset">처음</button>
          <span class="sl-frame">{{ stat.frame }} / {{ stat.total }}</span>
          <label>속도 <input v-model.number="speed" type="range" min="1" max="20" step="1" /></label>
          <label>보기
            <select v-model="mode">
              <option value="3d">3차원</option>
              <option value="2d">2차원</option>
            </select>
          </label>
          <label v-if="mode === '3d'">높이 <input v-model.number="depth" type="range" min="0" max="2" step="0.05" /></label>
        </div>
        <p class="sl-hover">{{ hover || (stat.line ? `${stat.line}번 줄` : ' ') }}</p>
        <pre v-if="failure" class="sl-fail">{{ JSON.stringify(failure, null, 2) }}</pre>
      </div>

      <aside class="sl-side">
        <template v-if="edit">
          <h2>입력</h2>
          <textarea v-model="editText" class="sl-input" spellcheck="false" :rows="editText.split('\n').length + 1"></textarea>
          <div class="sl-input-bar">
            <button type="button" :disabled="whatIf.state === 'running'" @click="rerun(editText)">실행</button>
            <button type="button" :disabled="editText === goodText && !whatIfFailed" @click="revert">되돌리기</button>
            <span class="sl-wi" :class="{ bad: whatIfFailed, busy: whatIf.state === 'running' }">{{ whatIf.message }}</span>
          </div>
          <p class="sl-map"><code>{{ edit.mapping }}</code></p>
        </template>
        <h2>풀이</h2>
        <div ref="codeRef" class="sl-live">
          <ol class="sl-code">
            <li v-for="(l, i) in sample.code.split('\n')" :key="i" :class="{ on: stat.line === i + 1 }"><code>{{ l || ' ' }}</code></li>
          </ol>
        </div>
        <h2>기록</h2>
        <ul class="sl-list">
          <li v-for="(ins, i) in sample.insertions" :key="i"><code>{{ ins.afterLine }}: {{ ins.call }}</code></li>
        </ul>
        <h2>구성 줄</h2>
        <ul class="sl-list">
          <li v-for="(l, i) in sample.scene" :key="i"><code>{{ l }}</code></li>
        </ul>
      </aside>
    </section>
  </main>
</template>

<style scoped>
.sl{max-width:1440px;margin:0 auto;padding:20px 24px 48px;color:var(--fg);}
.sl-head{display:flex;align-items:center;gap:16px;flex-wrap:wrap;}
.sl-head h1{font:600 20px var(--sans);margin:0;}
.sl-status{font:12px var(--mono);color:var(--fg-mute);}
.sl-status.bad{color:var(--st-reject);}
.sl-note{margin:8px 0 14px;color:var(--fg-dim);font-size:14px;}
.sl-body{display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:20px;align-items:start;}
.sl-canvas{position:relative;height:min(68vh,640px);border:1px solid var(--line-2);border-radius:10px;background:var(--bg);overflow:hidden;}
.sl-canvas canvas{display:block;width:100%;height:100%;}
.sl-hint{margin:6px 0 0;font-size:12px;color:var(--fg-mute);}
.sl-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--fg-dim);}
.sl-bar button,.sl select{font:inherit;color:var(--fg);background:var(--canvas-cell);border:1px solid var(--line-2);border-radius:6px;padding:5px 10px;cursor:pointer;}
.sl-bar label,.sl-head label{display:flex;align-items:center;gap:6px;}
.sl-frame{font-family:var(--mono);min-width:76px;}
.sl-hover{min-height:20px;margin:8px 0 0;font:12px var(--mono);color:var(--fg-dim);}
.sl-fail{margin-top:8px;padding:10px;border:1px solid var(--st-reject);border-radius:6px;font-size:12px;white-space:pre-wrap;}
.sl-side h2{font:600 13px var(--sans);color:var(--fg-mute);margin:14px 0 6px;}
.sl-side h2:first-child{margin-top:0;}
.sl-code{margin:0;padding:0 0 0 30px;font:12px/1.55 var(--mono);color:var(--fg-dim);}
.sl-code li.on{color:var(--fg);background:color-mix(in srgb,var(--acc) 14%,transparent);}
.sl-code code,.sl-list code{white-space:pre-wrap;word-break:break-all;}
.sl-live[data-live]{box-sizing:border-box;padding:10px 12px;background:var(--bg-2);border:1px solid var(--line-2);border-radius:8px;cursor:text;}
.sl-list{margin:0;padding:0;list-style:none;font:12px/1.5 var(--mono);color:var(--fg-dim);}
.sl-list li{margin-bottom:6px;}
.sl-wi-badge{position:absolute;left:10px;top:10px;z-index:2;pointer-events:none;padding:4px 10px;border-radius:6px;font:12px var(--mono);color:var(--fg);background:color-mix(in srgb,var(--acc) 24%,var(--bg));border:1px solid var(--acc);}
.sl-wi-badge.bad{background:color-mix(in srgb,var(--st-reject) 20%,var(--bg));border-color:var(--st-reject);}
.sl-input{width:100%;box-sizing:border-box;font:12px/1.5 var(--mono);color:var(--fg);background:var(--canvas-cell);border:1px solid var(--line-2);border-radius:6px;padding:6px 8px;resize:vertical;}
.sl-input-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:12px;}
.sl-input-bar button{font:inherit;color:var(--fg);background:var(--canvas-cell);border:1px solid var(--line-2);border-radius:6px;padding:4px 10px;cursor:pointer;}
.sl-input-bar button:disabled{opacity:.5;cursor:default;}
.sl-wi{font:12px var(--mono);color:var(--fg-dim);}
.sl-wi.busy{color:var(--acc);}
.sl-wi.bad{color:var(--st-reject);}
.sl-map{margin:6px 0 0;font:11px var(--mono);color:var(--fg-mute);}
@media (max-width:1000px){.sl-body{grid-template-columns:minmax(0,1fr);}}
</style>
