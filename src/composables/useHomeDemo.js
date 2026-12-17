// 홈 이용 방법의 창. 실험 세 개(Fourier Series, BFS, Plotter)를 창 크기로 줄여 움직인다.
// 계산은 실험 페이지와 같은 백엔드 요청으로 받고, 그림은 홈과 같은 점 무대가 창 자리에 그린다.
// 단계별로 보기(미로)는 점이 자리를 잡은 뒤 창의 2D 캔버스가 무대를 덮어 정면 격자를 그린다.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import CASES from '../content/applications/plotter.js'
import { FUNCTIONS } from '../lib/plotter.js'
import { TIME } from '../lib/motionTime.js'
import { search } from '../services/bfsApi.js'
import { series } from '../services/fourierApi.js'
import { descend, surface as fetchSurface } from '../services/plotterApi.js'
import { MODE } from '../stage/shaders.js'
import { POINTS, project, stage } from '../stage/stage.js'
import { fitCells } from '../stage/flat/cells.js'
import { ADDED, addedWall, detourMaze, paintDetour } from '../stage/flat/detour.js'
import { pointsFrom } from '../stage/flat/picture.js'
import { createPixels } from '../stage/flat/pixels.js'
import { boxView } from '../stage/plots/plane.js'
import { bg } from '../lib/theme.js'
import { FOURIER_VIEW, FOURIER_WIDE, createFourierPlot } from '../stage/plots/fourier.js'
import { createSurface, describeDescent, plotterInk, plotterPoints, plotterProgress, plotterView } from '../stage/plots/plotter.js'

const QUIET = { quiet: true }
const MAX_TERMS = 40
const FIRST_TERMS = 12 // 처음 열었을 때 1항에서 여기까지 스스로 늘린다
const RESOLUTION = 30

// 미로: 초당 확인하는 칸 수, 초당 길이 그려지는 칸 수, 다음 벽이 생길 때까지의 초
const SCAN = 48, DRAW = 24, REST = 1.1
const ALL_ON = 9 // 점이 모두 켜진 켜짐 값
const ROOM = [44, 44, 16] // 창의 식과 상태 줄이 쓰는 여백

export function useHomeDemo(holeRef, inkRef) {
  const at = ref(-1), eq = ref(''), status = ref(''), tone = ref('')
  const terms = ref(1), playing = ref(false), chosen = ref(-1)
  const calm = stage.calm
  let key = null, gone = false, timer = 0

  const wave = createFourierPlot(POINTS), pixels = createPixels()
  let coefficients = null, t = 2, growing = 0
  let mazes = null, walls = 0, head = 0, grown = 0, rest = 0, age = 0, share = 0, cover = 0, mazeSig = ''
  const descent = shallowRef(null)
  let shown = 0
  let passed = 0 // 마지막 프레임의 길이(초)

  const say = (text, kind = '') => { if (status.value !== text) status.value = text; tone.value = kind }
  const fail = (e) => { console.error('home demo request failed:', e); if (!gone) say('서버에서 결과를 받지 못했습니다. 항목을 다시 누르면 한 번 더 요청합니다', 'danger') }

  /* ---- 창 자리에 맞춘 시점. 창이 작아도 점의 크기는 그대로 두고 겹쳐 밝아지는 만큼 어둡게 한다 ---- */
  function place(v, wide) {
    const r = holeRef.value.getBoundingClientRect(), [W, H] = stage.size()
    const s = r.height / H * Math.min(1, r.width / r.height / wide) * 0.9, px = 1 / Math.max(1, H / 900)
    return [v[0], v[1], v[2] * s, 2 * (r.left + r.width * (1 + v[3]) / 2) / W - 1, 1 - 2 * (r.top + r.height * (1 - v[4]) / 2) / H, v[5] * 0.72, px]
  }
  // 그림 이름은 항목마다 두 개. 같은 항목 안에서 그림이 바뀔 때 번갈아 쓴다
  function show(data, pic, morph) {
    const base = `H${at.value}`
    const next = key?.startsWith(base) && !(morph && !calm) ? key : key === `${base}a` ? `${base}b` : `${base}a`
    let last = pic.view()
    const view = () => { if (holeRef.value) last = pic.view(); return last }
    stage.put(next, data, { mode: pic.mode, color: pic.color, view, prog: pic.prog ?? null })
    key = next
  }

  /* ---- 값 바꾸기: Fourier Series ---- */
  function drawWave() {
    wave.set(coefficients.slice(0, terms.value), 'square')
    show(wave.build({ t }), { mode: MODE.flow, color: 'fourier', view: () => place(FOURIER_VIEW, FOURIER_WIDE) }, false)
    const top = wave.peak(), d = top - 1
    say(`더한 파형의 최댓값은 ${top.toFixed(3)}입니다. 목표인 1보다 ${Math.abs(d).toFixed(3)} ${d >= 0 ? '큽니다' : '작습니다'}`)
  }
  function setTerms(n) { growing = 0; terms.value = n; if (coefficients) drawWave() }
  async function openWave() {
    eq.value = 'f(t) = Σ a<sub>n</sub> sin(nt)'
    coefficients ??= (await series({ wave: 'square', N: MAX_TERMS }, QUIET)).harmonics
    if (gone || at.value !== 0) return
    if (calm) terms.value = Math.max(terms.value, FIRST_TERMS)
    growing = !calm && terms.value < FIRST_TERMS ? 0.01 : 0
    drawWave()
  }

  /* ---- 단계별로 보기: 벽이 생길 때마다 돌아가는 최단 경로 ---- */
  const now = () => mazes[walls]
  const found = () => head >= now().trace.order.length
  const drawn = () => found() && grown >= now().trace.path.length - 1
  function describeSearch() {
    const { order, dist, path } = now().trace, n = Math.floor(head), far = path.length - 1
    if (!found()) say(walls ? `벽 ${walls}개째가 길을 막아 다시 찾고 있습니다` : `시작점에서 거리 ${n ? dist[order[n - 1]] : 0}인 칸을 확인하고 있습니다`)
    else if (!walls) say(`도착점까지 가장 짧은 거리는 ${far}입니다`)
    else say(`벽 ${walls}개가 생겨 거리가 ${far - (mazes[0].trace.path.length - 1)} 늘어난 ${far}입니다`)
  }
  function paintMazeNow(c, w, h) {
    const { maze, trace } = now(), dpr = window.devicePixelRatio || 1
    c.fillStyle = bg()
    c.fillRect(0, 0, w, h)
    paintDetour(c, fitCells(maze.cols, maze.rows, w, h, dpr, Infinity, ROOM), {
      maze, trace, seen: Math.floor(head), grown, phase: drawn() ? 'done' : found() ? 'path' : 'search',
      before: walls ? mazes[walls - 1].trace.path : [], fresh: walls ? addedWall(walls) : -1, age,
    })
  }
  /* 지금 미로를 점으로 바꿔 올린다. 창을 열 때와 다른 항목으로 나갈 때만 보인다 */
  function mazePoints() {
    const el = inkRef.value, got = pointsFrom(POINTS, el.clientWidth, el.clientHeight, paintMazeNow)
    share = got.share
    show(got.data, { mode: MODE.order, color: 'bfs', prog: ALL_ON, view: () => boxView(share, POINTS, holeRef.value.getBoundingClientRect()) }, false)
  }
  async function openMaze() {
    eq.value = 'dist(v) = dist(u) + 1'
    mazes ??= await Promise.all(Array.from({ length: ADDED + 1 }, async (_, n) => {
      const maze = detourMaze(n)
      return { maze, trace: await search({ ...maze, diag: false }, QUIET) }
    }))
    if (gone || at.value !== 1) return
    run()
    mazePoints()
  }
  function wallsTo(n) { walls = n; head = grown = rest = 0; age = calm ? 1 : 0 }
  function run() { if (!mazes) return; wallsTo(0); playing.value = true; describeSearch() }
  function toggle() {
    if (!mazes) return
    if (!playing.value && walls === ADDED && drawn()) { run(); return }
    playing.value = !playing.value
  }
  /* 찾는 중이면 끝까지 찾고, 다 찾았으면 다음 벽을 세운다 */
  function step() {
    if (!mazes) return
    playing.value = false
    if (found()) wallsTo(walls === ADDED ? 0 : walls + 1)
    head = now().trace.order.length
    describeSearch()
  }
  function advanceMaze(dt) {
    age += dt
    if (playing.value && !found()) { head = calm ? Infinity : head + dt * SCAN; head = Math.min(head, now().trace.order.length); describeSearch() }
    else if (found() && !drawn()) grown = calm ? Infinity : grown + dt * DRAW
    else if (playing.value && drawn()) {
      rest += dt
      if (walls === ADDED) playing.value = false
      else if (rest > REST) wallsTo(walls + 1)
    }
  }
  /* 점이 자리를 잡으면 캔버스가 서서히 덮는다. 한번 덮은 뒤에는 다른 항목을 고를 때까지 캔버스에만 그린다 */
  function inkMaze(el, c, dt) {
    const k = key?.startsWith('H1') && !!mazes
    if (!k || (!cover && (stage.state.m < 1 || stage.state.to !== key || stage.state.sway))) return false
    cover = calm ? 1 : Math.min(1, cover + dt / 0.3)
    el.style.opacity = cover
    const d = window.devicePixelRatio || 1, [w, h] = pixels.of(el.clientWidth, el.clientHeight, d)
    const sig = [w, h, d, walls, Math.floor(head), grown.toFixed(2), Math.min(age, 1).toFixed(2)].join()
    if (sig === mazeSig) return true
    mazeSig = sig
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
    c.setTransform(d, 0, 0, d, 0, 0)
    paintMazeNow(c, w / d, h / d)
    return true
  }

  /* ---- 설명과 사례: Plotter ---- */
  function describeRun() {
    const { end } = descent.value
    if (end.kind === 'converged') say(`결과: ${end.steps}번 만에 수렴합니다`)
    else if (end.kind === 'edge') say(`결과: ${end.at}번째 반복에서 정의역의 경계에 닿습니다`)
    else if (end.kind === 'diverging') say('결과: 함숫값이 커집니다', 'warn')
    else say(`결과: ${end.steps}번 반복해도 수렴하지 않습니다`)
  }
  const cache = new Map()
  async function runCase(i) {
    const p = CASES[i].preset
    chosen.value = i
    clearTimeout(timer)
    try {
      if (!cache.has(i)) {
        const [s, d] = await Promise.all([
          fetchSurface({ fn: p.fn, range: p.range, resolution: RESOLUTION }, QUIET),
          descend({ fn: p.fn, startX: p.startX, startY: p.startY, learningRate: p.learningRate, maxIterations: p.maxIterations, classic: true, range: p.range }, QUIET),
        ])
        cache.set(i, { surface: createSurface(s, p.fn, p.range), critical: s.critical, path: d.path, end: describeDescent(d, p.range), fn: p.fn })
      }
    } catch (e) { fail(e); return }
    if (gone || at.value !== 2 || chosen.value !== i) return
    const r = cache.get(i)
    descent.value = r
    playing.value = false
    shown = r.path.length - 1
    eq.value = FUNCTIONS.find((f) => f.value === r.fn).eq
    show(plotterPoints(POINTS, r.surface, r.path), { mode: MODE.order, color: 'plotter', prog: plotterProgress(shown, shown, false), view: () => place(plotterView(r.fn), 1.7) }, true)
    describeRun()
    // 곡면이 자리를 잡은 뒤에 경로를 처음부터 보인다
    timer = setTimeout(() => { if (descent.value === r && at.value === 2 && !calm) { shown = 0; playing.value = true } }, (TIME.morph + 0.1) * 1000)
  }

  const OPEN = [openWave, openMaze, () => runCase(1)]
  function select(i) {
    if (i === at.value && tone.value !== 'danger') return
    // 미로에서 나갈 때는 지금 그림과 같은 점에서 다음 그림으로 이어진다
    if (cover) { mazePoints(); cover = 0; mazeSig = ''; inkRef.value.style.opacity = '' }
    at.value = i
    clearTimeout(timer)
    playing.value = false
    say('')
    OPEN[i]().catch(fail)
  }

  function advance(dt, clock) {
    if (at.value === 0 && coefficients) {
      if (growing && stage.state.m >= 1) {
        growing += dt
        const n = Math.min(FIRST_TERMS, 1 + Math.floor(growing / 0.28))
        if (n !== terms.value) { terms.value = n; drawWave() }
        if (n === FIRST_TERMS) growing = 0
      }
      if (!calm) t = (t + dt * 0.9) % (4 * Math.PI)
      stage.patch(key, wave.live(t, clock))
    } else if (at.value === 1 && mazes) {
      passed = dt
      if (cover) advanceMaze(dt)
    } else if (at.value === 2 && descent.value) {
      const n = descent.value.path.length - 1
      if (playing.value) {
        shown = Math.min(n, shown + dt * Math.max(22, n / 5))
        if (shown >= n) { playing.value = false; describeRun() } else say(`실행 중: ${Math.floor(shown)}번째 반복`)
      }
      stage.setProg(key, plotterProgress(shown, n, playing.value))
    }
  }

  onMounted(() => pixels.watch(inkRef.value))
  onBeforeUnmount(() => { gone = true; clearTimeout(timer); pixels.stop() })

  return {
    at, eq, status, tone, terms, playing, chosen,
    select, setTerms, run, toggle, step, runCase,
    lab: computed(() => ['fourier', 'bfs', 'plotter'][Math.max(0, at.value)]),
    /* 창이 화면에 들어와 있는가 */
    get on() { const r = holeRef.value?.getBoundingClientRect(); return !!r && r.height > 0 && r.top < window.innerHeight * 0.72 && r.bottom > 0 },
    /* 지금 보여 줄 그림 이름. 아직 응답이 없으면 null */
    get want() { return key?.startsWith(`H${at.value}`) ? key : null },
    tick(dt, clock) { if (at.value < 0) select(0); if (this.want) advance(dt, clock) },
    ink() {
      const el = inkRef.value, c = el?.getContext('2d')
      if (!c || (at.value === 1 && inkMaze(el, c, passed))) return
      const d = Math.min(window.devicePixelRatio || 1, 2), w = el.clientWidth, h = el.clientHeight
      if (el.width !== Math.round(w * d) || el.height !== Math.round(h * d)) { el.width = Math.round(w * d); el.height = Math.round(h * d) }
      c.setTransform(d, 0, 0, d, 0, 0)
      c.clearRect(0, 0, w, h)
      const k = this.want
      if (!k || at.value === 1 || stage.state.m < 1 || stage.state.to !== k || stage.state.sway) return
      const r = holeRef.value.getBoundingClientRect(), [W, H] = stage.size()
      const v = at.value === 0 ? place(FOURIER_VIEW, FOURIER_WIDE) : place(plotterView(descent.value.fn), 1.7)
      const pr = (p) => { const q = project(p, v, W, H); return [q[0] - r.left, q[1] - r.top] }
      if (at.value === 0) wave.ink(c, pr, t)
      else plotterInk(c, pr, descent.value, { step: shown, axes: true, critical: true })
    },
    /* 그래픽 장치가 초기화되면 다시 연다 */
    restore() { const i = at.value; if (i < 0) return; at.value = -1; key = null; cover = 0; mazeSig = ''; select(i) },
  }
}
