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

let runner = null
let lab = null
let renderer = null
let input = null
let token = 0

async function load() {
  const s = sample.value
  const mine = ++token
  status.value = '실행 중'
  failure.value = null
  hover.value = null
  if (lab) lab.clearTrace()
  const plain = await runner.run('js', { code: s.code, stdin: s.input, timeoutMs: 5000 })
  if (mine !== token) return
  if (plain.status !== 'ok') { status.value = '풀이 실행 실패'; failure.value = plain.error; return }
  const composition = { insertions: s.insertions, notes: [], scene: s.scene, notShown: [], claims: [] }
  const g = await runKitGate({
    solutionCode: s.code, plan: { focusSample: 0 }, composition, required: [],
    examples: [{ input: s.input, output: plain.stdout }], run: runner.run, custom: false,
  })
  if (mine !== token) return
  if (!g.ok) { status.value = `게이트 실패: ${g.failed}`; failure.value = g.repair; return }
  input = { record: 'kit', composition: { ...composition, scene: g.scene } }
  const env = g.envelopes.find((e) => e.frames.length > 0) || g.envelopes[0]
  lab.setTrace(env)
  lab.seek(Number(q.get('head')) || 0)
  status.value = `프레임 ${env.frames.length}개`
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
  renderer = createAutoRenderer('kit', { mode: mode.value, depth: depth.value })
  lab = createFrameLab(canvasRef.value, {
    renderer, speed: speed.value, getInput: () => input,
    onStat: (s) => { stat.value = s; playing.value = !!(lab && lab.isPlaying()); current.value = renderer.current() },
  })
  window.addEventListener('keydown', onKey)
  // 확인용: 자동화 도구가 재생 위치와 무대 상태를 읽고 옮긴다
  window.__stageLab = { lab, renderer, stat: () => stat.value }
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
          <canvas ref="canvasRef" @mousemove="onMove" @mouseleave="hover = null"></canvas>
        </div>
        <p class="sl-hint" v-if="current === 'stage'">끌어서 돌리기 · 휠로 확대 · 오른쪽 단추로 옮기기 · 두 번 눌러 처음 방향</p>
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
        <h2>풀이</h2>
        <ol class="sl-code">
          <li v-for="(l, i) in sample.code.split('\n')" :key="i" :class="{ on: stat.line === i + 1 }"><code>{{ l || ' ' }}</code></li>
        </ol>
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
.sl-list{margin:0;padding:0;list-style:none;font:12px/1.5 var(--mono);color:var(--fg-dim);}
.sl-list li{margin-bottom:6px;}
@media (max-width:1000px){.sl-body{grid-template-columns:minmax(0,1fr);}}
</style>
