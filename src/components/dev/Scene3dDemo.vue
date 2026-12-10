<script setup>
// 개발 전용 3차원 장면 확인 화면. 3차원 DP 표의 층마다 키트 격자를 면으로 그려 깊이 방향으로 쌓는다.
// HTML-in-Canvas 를 지원하는 브라우저에서는 코드 패널(DOM)을 같은 장면의 패널로 그리고, 아니면 옆에 보통 DOM 으로 둔다.
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { createStage } from '@allgomath/scenekit/render/stage3d/stage.js'
import { createKitSurface, valuesOf } from '@allgomath/scenekit/render/stage3d/kitSurface.js'
import { stackLayout } from '@allgomath/scenekit/render/stage3d/layout3d.js'
import { supportsHtmlInCanvas, createHtmlPanel } from '@allgomath/scenekit/render/stage3d/htmlPanel.js'
import { prefersReducedMotion } from '../../lib/motion.js'
import demo, { CODE } from './scene3d/lcs3.js'

// 층 한 장의 그림 크기(CSS 픽셀)와 장면에서의 한 변 길이
const LAYER_PX = 440
const LAYER_SIZE = 2
// 코드 패널의 장면 안 자리: 층 묶음의 왼쪽, 카메라 쪽으로 돌려 세운다
const CODE_WIDTH = 2.9
const CODE_POSE = { position: [-2.9, 0, 0.3], rotation: [0, 0.42, 0] }
// 카메라가 바라보는 점: 코드 패널이 장면 안에 있으면 패널과 층 묶음의 가운데, 아니면 층 묶음의 가운데
const TARGET_EMBEDDED = [-1.25, 0, 0]
const TARGET_PLAIN = [0, 0, 0]
// 장면의 가로 범위가 다 보여야 하는 화면 비율: 패널과 층 묶음이 나란할 때와 층 묶음만 있을 때
const FIT_EMBEDDED = 1.5
const FIT_PLAIN = 0.8

const total = demo.states.length - 1
const canvasRef = ref(null)
const codeRef = ref(null)
const head = ref(0)
const playing = ref(false)
const speed = ref(4)
const explode = ref(0.55)
const hover = ref(null)
const canEmbed = supportsHtmlInCanvas()
// 좁은 화면에서는 장면 안의 코드 글자가 너무 작아져 처음에는 옆(아래)에 둔다
const NARROW = 960
const embed = ref(canEmbed && typeof window !== 'undefined' && window.innerWidth >= NARROW)
const embedded = ref(false)

const state = computed(() => demo.states[head.value])
const explain = computed(() => {
  const s = state.value
  if (s.i === null) return '테두리 칸(빈 접두사)은 0 입니다. 재생하면 i, j, k 순서로 칸을 채웁니다.'
  const { a, b, c } = demo.strings
  const chars = `a[${s.i - 1}] = ${a[s.i - 1]}, b[${s.j - 1}] = ${b[s.j - 1]}, c[${s.k - 1}] = ${c[s.k - 1]}`
  return s.same
    ? `${chars}. 세 글자가 같아 한 층 아래 대각선 칸의 값에 1 을 더합니다.`
    : `${chars}. 세 글자가 같지 않아 이웃한 세 칸 중 가장 큰 값을 가져옵니다.`
})

let stage = null
let layers = []
let htmlPanel = null
let raf = null
let lastTick = 0
let acc = 0

function applyState() {
  if (!stage) return
  const values = valuesOf(state.value)
  const play = { head: head.value, playing: playing.value, speed: speed.value, reduced: prefersReducedMotion() }
  let changed = false
  for (const l of layers) if (l.surface.set(values, play)) changed = true
  if (changed) stage.invalidate()
  applyLayout()
}

function applyLayout(immediate = false) {
  if (!stage) return
  const focus = state.value.i
  const poses = stackLayout(layers.length, { size: LAYER_SIZE, explode: explode.value, focus })
  layers.forEach((l, i) => l.panel.setTarget(poses[i], immediate))
}

function loop(now) {
  raf = requestAnimationFrame(loop)
  const dt = lastTick ? (now - lastTick) / 1000 : 0
  lastTick = now
  if (playing.value) {
    acc += dt * speed.value
    const n = Math.floor(acc)
    if (n > 0) {
      acc -= n
      head.value = Math.min(total, head.value + n)
      if (head.value >= total) playing.value = false
    }
  }
  let animating = false
  for (const l of layers) if (l.surface.tick(now)) animating = true
  if (animating && stage) stage.invalidate()
}

function togglePlay() {
  if (!playing.value && head.value >= total) head.value = 0
  acc = 0
  playing.value = !playing.value
}
function step(d) { playing.value = false; head.value = Math.max(0, Math.min(total, head.value + d)) }
function reset() { playing.value = false; head.value = 0 }

function onMove(e) {
  if (!stage) return
  const hit = stage.pick(e.clientX, e.clientY)
  const layer = hit && hit.panel.data ? hit.panel.data.layer : undefined
  if (layer === undefined) { hover.value = null; return }
  const node = layers[layer].surface.hit(hit.x, hit.y)
  const at = node && node.src && Array.isArray(node.src.at) ? node.src.at : null
  if (!at) { hover.value = null; return }
  const v = state.value.dp[layer][at[0]][at[1]]
  hover.value = `dp[${layer}][${at[0]}][${at[1]}] = ${v === null ? '아직 계산 전' : v}`
}

function onKey(e) {
  if (e.target && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return
  if (e.key === ' ') { e.preventDefault(); togglePlay() }
  else if (e.key === 'ArrowRight') step(1)
  else if (e.key === 'ArrowLeft') step(-1)
}

async function setEmbed(on) {
  if (!stage || !canEmbed) return
  if (on && !htmlPanel) {
    htmlPanel = createHtmlPanel(stage, codeRef.value, { worldWidth: CODE_WIDTH })
    htmlPanel.panel.setTarget(CODE_POSE, true)
    embedded.value = true
    stage.lookAt(TARGET_EMBEDDED)
    stage.setFitAspect(FIT_EMBEDDED)
  } else if (!on && htmlPanel) {
    htmlPanel.dispose()
    htmlPanel = null
    embedded.value = false
    stage.lookAt(TARGET_PLAIN)
    stage.setFitAspect(FIT_PLAIN)
  }
  await nextTick()
  stage.invalidate()
}

onMounted(() => {
  stage = createStage(canvasRef.value, { distance: 5.7, yaw: -0.46, pitch: 0.22, target: TARGET_PLAIN, fitAspect: FIT_PLAIN, reducedMotion: prefersReducedMotion(), backend: 'webgl' })
  layers = Array.from({ length: demo.layers }, (_, l) => {
    const surface = createKitSurface({ width: LAYER_PX, height: LAYER_PX, lines: demo.linesOf(l) })
    const panel = stage.addPanel({
      texture: surface.texture, width: LAYER_SIZE, height: LAYER_SIZE,
      data: { layer: l, pxWidth: LAYER_PX, pxHeight: LAYER_PX },
    })
    return { surface, panel }
  })
  applyState()
  applyLayout(true)
  if (embed.value) setEmbed(true)
  raf = requestAnimationFrame(loop)
  window.addEventListener('keydown', onKey)
  // 평가 하네스와 수동 확인용 손잡이(개발 화면 전용)
  window.__scene3d = { stage, layers, seek: (k) => { head.value = Math.max(0, Math.min(total, k)) }, embedded: () => embedded.value, htmlStats: () => (htmlPanel ? { ...htmlPanel.stats } : null) }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  if (raf) cancelAnimationFrame(raf)
  if (htmlPanel) { htmlPanel.dispose(); htmlPanel = null }
  for (const l of layers) l.surface.dispose()
  layers = []
  if (stage) { stage.dispose(); stage = null }
  delete window.__scene3d
})

watch(head, applyState)
watch(explode, () => applyLayout())
watch(embed, (on) => setEmbed(on))
// 코드 패널의 내용이 바뀌면(줄 강조, 설명) 브라우저가 paint 를 보내지만, 지원 브라우저마다 시점이 달라 한 번 더 요청해 둔다
watch([head, embedded], async () => { await nextTick(); if (htmlPanel) htmlPanel.refresh() })
</script>

<template>
  <div class="s3d">
    <header class="bar">
      <h1>{{ demo.title }}</h1>
      <div class="transport">
        <button type="button" @click="reset">처음으로</button>
        <button type="button" @click="step(-1)">이전 단계</button>
        <button type="button" class="primary" @click="togglePlay">{{ playing ? '일시정지' : '재생' }}</button>
        <button type="button" @click="step(1)">다음 단계</button>
        <input class="scrub" type="range" min="0" :max="total" :value="head" aria-label="프레임" @input="step($event.target.value - head)">
        <span class="count">{{ head }} / {{ total }}</span>
      </div>
      <label>속도 <input type="range" min="1" max="16" v-model.number="speed"> <span class="count">{{ speed }}/초</span></label>
      <label>층 간격 <input type="range" min="0" max="1" step="0.01" v-model.number="explode"></label>
      <label v-if="canEmbed"><input type="checkbox" v-model="embed"> 코드 패널을 장면 안에 표시</label>
    </header>

    <div class="body" :class="{ embedded }">
      <div class="stage">
        <canvas ref="canvasRef" class="cv" @pointermove="onMove" @pointerleave="hover = null" />
      </div>
      <aside class="side">
        <section ref="codeRef" class="code-panel" :class="{ 'in-canvas': embedded }">
          <h2>풀이 코드</h2>
          <ol class="code">
            <li v-for="(text, n) in CODE" :key="n" :class="{ on: state.line === n + 1 }"><code>{{ text }}</code></li>
          </ol>
          <p class="explain">{{ explain }}</p>
          <dl class="vars">
            <div><dt>i</dt><dd>{{ state.i ?? '-' }}</dd></div>
            <div><dt>j</dt><dd>{{ state.j ?? '-' }}</dd></div>
            <div><dt>k</dt><dd>{{ state.k ?? '-' }}</dd></div>
            <div><dt>dp[i][j][k]</dt><dd>{{ state.i === null ? '-' : state.best }}</dd></div>
          </dl>
        </section>
      </aside>
    </div>

    <footer class="bar status">
      <span>{{ hover || '칸 위에 포인터를 올리면 값을 표시합니다. 끌어서 돌리고 휠로 확대합니다.' }}</span>
      <span v-if="!canEmbed" class="note">이 브라우저는 HTML-in-Canvas 를 지원하지 않아 코드 패널을 옆에 표시합니다.</span>
    </footer>
  </div>
</template>

<style scoped>
.s3d { display: flex; flex-direction: column; height: 100vh; padding: 76px 16px 12px; gap: 10px; box-sizing: border-box; color: var(--fg); background: var(--bg); font-family: var(--sans); font-size: 13px; }
.bar { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; }
.bar h1 { font-size: 17px; font-weight: 600; margin: 0 8px 0 0; }
.transport { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.bar label { display: flex; gap: 6px; align-items: center; color: var(--fg-dim); }
.bar button { white-space: nowrap; font: inherit; color: var(--fg); background: var(--panel); border: 1px solid var(--line-2); border-radius: 6px; padding: 6px 12px; cursor: pointer; }
.bar button:hover { background: var(--panel-2); }
.bar button:focus-visible, .bar input:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.bar button.primary { background: var(--acc); border-color: var(--acc); color: var(--bg); font-weight: 600; min-width: 76px; }
.scrub { width: 220px; }
.count { font-family: var(--mono); font-size: 12px; color: var(--fg-dim); min-width: 56px; }
.body { flex: 1; min-height: 0; display: flex; gap: 12px; }
.stage { flex: 1; min-width: 0; border: 1px solid var(--line-2); border-radius: 8px; overflow: hidden; }
.cv { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
.cv:active { cursor: grabbing; }
.side { width: 700px; flex: none; }
.body.embedded .side { display: none; }
.code-panel { box-sizing: border-box; width: 700px; padding: 18px 20px 20px; background: var(--panel); border: 1px solid var(--line-2); border-radius: 8px; color: var(--fg); font-family: var(--sans); font-size: 13px; line-height: 1.5; }
/* 캔버스 안에서는 캔버스 왼쪽 위에 놓고 크기만 유지한다. 그려지는 자리는 장면이 정한다 */
.code-panel.in-canvas { position: absolute; left: 0; top: 0; cursor: text; }
.code-panel h2 { font-size: 14px; font-weight: 600; margin: 0 0 10px; }
.code { list-style: none; margin: 0; padding: 0; font-family: var(--mono); font-size: 12px; }
.code li { padding: 3px 8px; border-left: 2px solid transparent; white-space: pre; color: var(--fg-dim); }
.code li.on { background: var(--acc-ghost); border-left-color: var(--acc); color: var(--fg); }
.code code { font: inherit; }
.explain { margin: 14px 0 12px; color: var(--fg); min-height: 3em; }
.vars { display: flex; gap: 18px; margin: 0; font-family: var(--mono); font-size: 12px; }
.vars div { display: flex; gap: 6px; }
.vars dt { color: var(--fg-mute); }
.vars dd { margin: 0; color: var(--fg); }
.status { justify-content: space-between; color: var(--fg-dim); font-size: 12px; min-height: 20px; }
.note { color: var(--fg-mute); }
@media (max-width: 960px) {
  .s3d { height: auto; min-height: 100vh; padding-top: 104px; }
  .bar { gap: 10px 14px; }
  .scrub { width: 140px; }
  .body { flex-direction: column; }
  .stage { flex: none; height: 62vh; }
  .side { width: 100%; }
  .code-panel:not(.in-canvas) { width: 100%; }
  .code { overflow-x: auto; }
}
</style>
