<script setup>
// 개발 전용 시각화 키트 확인 화면. demos/*.js 의 상태 열을 구성 요소로 그려 전환과 함께 재생한다.
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { createFrameLab } from '../../lib/frameLab.js'
import { prefersReducedMotion } from '../../lib/motion.js'
import { getComponent, makeReader, makeEnv } from '@allgomath/scenekit/scene/registry.js'
import { buildScene } from '@allgomath/scenekit/scene/layout.js'
import { createTransition } from '@allgomath/scenekit/render/transition.js'
import { drawScene } from '@allgomath/scenekit/render/draw.js'
import { checkScene } from '@allgomath/scenekit/scene/node.js'
import { hitSrc } from '@allgomath/scenekit/render/hit.js'

const mods = import.meta.glob('./demos/*.js', { eager: true })
const DEMOS = Object.values(mods).flatMap((m) => m.default)

const demoId = ref(DEMOS[0]?.id)
const demo = computed(() => DEMOS.find((d) => d.id === demoId.value))
const canvasRef = ref(null)
const stat = shallowRef({ frame: 0, total: 0, errors: [] })
const hover = ref(null)
const speed = ref(4)
const playing = ref(false)
let lab = null
let shown = []

function kindOf(v) {
  if (Array.isArray(v)) return v.length && v.every(Array.isArray) ? 'table' : 'list'
  return 'scalar'
}

function valuesAt(states, k) {
  const s = states[Math.min(k, states.length - 1)] || {}
  return new Map(Object.entries(s).map(([name, value]) => [name, { kind: kindOf(value), value }]))
}

/* 상태 k 의 장면과 바인딩 오류 */
function sceneAt(d, k, W, H) {
  const read = makeReader(valuesAt(d.states, k))
  const errors = []
  const entries = d.scene.map((line, i) => {
    const comp = getComponent(line.kit)
    if (!comp) { errors.push(`${i}: unknown ${line.kit}`); return { comp: { area: 'main', weight: 1, build: () => [] }, props: null } }
    const r = comp.fromValues(line.ref, line.opts, read)
    if (r.error) errors.push(`${i}: ${r.error.code} ${r.error.detail}`)
    return { comp, props: r.error ? null : r, area: line.opts?.area }
  })
  const nodes = buildScene(entries, W, H, makeEnv)
  for (const e of checkScene(nodes)) errors.push(`${e.key}: ${e.code} ${e.detail}`)
  return { nodes, errors }
}

function makeRenderer() {
  const tr = createTransition()
  return {
    draw(ctx, view) {
      const d = demo.value
      if (!d) return
      const { nodes } = sceneAt(d, view.head, view.W, view.H)
      shown = tr.frame({
        id: view.frames, head: view.head, scene: nodes, now: performance.now(),
        playing: view.playing, speed: view.speed, reduced: prefersReducedMotion(),
      })
      drawScene(ctx, shown)
    },
    stat(view) {
      const d = demo.value
      const { errors } = d ? sceneAt(d, view.head, view.W || 800, view.H || 480) : { errors: [] }
      return { frame: view.head, total: view.frames.length, errors, playing: view.playing }
    },
  }
}

function load() {
  if (!lab || !demo.value) return
  lab.setTrace({ meta: {}, frames: demo.value.states.slice(1) })
}

function onMove(e) {
  const r = canvasRef.value.getBoundingClientRect()
  const src = hitSrc(shown, e.clientX - r.left, e.clientY - r.top)
  hover.value = src ? JSON.stringify(src) : null
}

function togglePlay() {
  if (!lab) return
  lab.isPlaying() ? lab.pause() : lab.play()
  playing.value = lab.isPlaying()
}
function onSpeed(e) { speed.value = Number(e.target.value); lab && lab.setSpeed(speed.value) }

onMounted(() => {
  lab = createFrameLab(canvasRef.value, {
    renderer: makeRenderer(),
    speed: speed.value,
    onStat: (s) => { stat.value = s; playing.value = !!s.playing },
  })
  load()
})
onBeforeUnmount(() => { if (lab) { lab.dispose(); lab = null } })
watch(demoId, load)
</script>

<template>
  <div class="viz-demo">
    <header class="bar">
      <strong>viz kit demo</strong>
      <select v-model="demoId">
        <option v-for="d in DEMOS" :key="d.id" :value="d.id">{{ d.title }}</option>
      </select>
      <button type="button" @click="lab && lab.reset()">reset</button>
      <button type="button" @click="lab && lab.step()">step</button>
      <button type="button" @click="togglePlay">{{ playing ? 'pause' : 'play' }}</button>
      <label>speed {{ speed }}/s <input type="range" min="1" max="30" :value="speed" @input="onSpeed"></label>
      <input type="range" min="0" :max="stat.total" :value="stat.frame" @input="lab && lab.seek($event.target.value)">
      <span>{{ stat.frame }} / {{ stat.total }}</span>
    </header>
    <div class="stage">
      <canvas ref="canvasRef" class="cv" @mousemove="onMove" @mouseleave="hover = null" />
    </div>
    <footer class="bar">
      <span>src: {{ hover || '-' }}</span>
      <span v-if="stat.errors.length" class="err">{{ stat.errors.join(' | ') }}</span>
    </footer>
  </div>
</template>

<style scoped>
.viz-demo { display: flex; flex-direction: column; height: 100vh; padding: 76px 12px 12px; gap: 8px; box-sizing: border-box; color: var(--fg); background: var(--bg); font-family: var(--mono); font-size: 12px; }
.bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.stage { flex: 1; min-height: 0; border: 1px solid var(--line-2); }
.cv { width: 100%; height: 100%; display: block; }
.err { color: var(--st-reject, #ff5c5c); }
</style>
