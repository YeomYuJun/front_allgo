// Bellman-Ford and Floyd-Warshall 의 그래프와 재생 상태. 그래프의 편집은 lib/graphLab.js, 그리기는 stage/flat/bellman.js, 계산은 백엔드가 한다.
// 거리의 null 은 닿지 못했다는 뜻이다. 음수가 정상 값이라 -1 같은 표시값을 쓰지 않는다.
import { createGraphLab } from './graphLab.js'

export const MAX_NODES = 6 // 행렬의 숫자가 폭 390 에서 13px 로 읽히는 가장 큰 노드 수
export const MAX_EDGES = 12
export const WEIGHT = [-9, 9]

/* graphLab 의 load 가 받는 모양. 간선의 순서가 Bellman-Ford 가 한 라운드에서 살펴보는 순서다 */
const SCENES = {
  // 뒤쪽 간선을 먼저 살펴보게 놓아 거리가 한 라운드에 한 간선씩 퍼진다. Dijkstra 는 B 를 2 로 확정한 뒤에 C 의 -5 간선을 본다
  negative: {
    nodes: [[0.04, 0.5], [0.38, 0.08], [0.38, 0.92], [0.7, 0.5], [0.96, 0.5]],
    edges: [[3, 4, 1], [1, 3, 2], [2, 3, 3], [2, 1, -5], [0, 1, 2], [0, 2, 6]],
  },
  // B, C, D 를 한 바퀴 돌면 합이 -1 이다
  cycle: {
    nodes: [[0.04, 0.5], [0.34, 0.5], [0.66, 0.08], [0.66, 0.92], [0.96, 0.5]],
    edges: [[0, 1, 3], [1, 2, 2], [2, 3, -4], [3, 1, 1], [3, 4, 2]],
  },
  plain: {
    nodes: [[0.04, 0.5], [0.32, 0.08], [0.32, 0.92], [0.66, 0.08], [0.66, 0.92], [0.96, 0.5]],
    edges: [[0, 1, 4], [0, 2, 2], [2, 1, 1], [1, 3, 5], [2, 3, 8], [2, 4, 9], [3, 4, 3], [3, 5, 6], [4, 5, 1]],
  },
}
export const sceneOf = (name) => SCENES[name]

/* 응답의 라운드 묶음을 한 줄로 편다. 한 단계는 간선 하나를 살펴본 것 */
export function bellmanSteps(run) {
  return run.rounds.flatMap((r) => r.steps.map((s) => ({ round: r.round, check: r.check, ...s })))
}

/* 한 단계는 경유 노드를 고른 것({ k }) 또는 칸 하나를 고친 것({ k, i, j, value }) */
export function floydSteps(run) {
  return run.rounds.flatMap((r) => [{ k: r.k }, ...r.updates.map((u) => ({ k: r.k, ...u }))])
}

/* 간선만으로 만든 처음 행렬. 응답이 오기 전의 그림에 쓴다 */
export function startMatrix(n, edges) {
  const m = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : null)))
  for (const { u, v, w } of edges) m[u][v] = w
  return m
}

/**
 * Bellman-Ford 를 head 단계까지 재생한 상태.
 * rows[r] 은 r 라운드 뒤의 거리(진행 중인 라운드는 지금까지 고친 값), changed[r] 은 그 라운드에 고친 노드,
 * still 은 확인 라운드에서 아직 줄어든 간선의 순번, now 는 방금 살펴본 간선(before 는 고치기 전의 dist[v])이다.
 */
export function bellmanView(n, edges, source, steps, head) {
  const first = new Array(n).fill(null)
  first[source] = 0
  const rows = [first], changed = [new Set()], parent = new Array(n).fill(-1), still = []
  let now = null, round = 0, relaxations = 0, updates = 0
  for (let s = 0; s < head; s++) {
    const st = steps[s], { u, v } = edges[st.edge]
    if (!st.check && st.round !== round) { rows.push(rows.at(-1).slice()); changed.push(new Set()) }
    round = st.round
    const row = rows.at(-1)
    now = { ...st, u, v, before: row[v] }
    if (st.check) { if (st.updated) still.push(st.edge); continue }
    relaxations++
    if (!st.updated) continue
    row[v] = st.candidate
    parent[v] = u
    changed.at(-1).add(v)
    updates++
  }
  return { rows, changed, parent, still, now, round, check: !!now?.check, relaxations, updates }
}

/**
 * Floyd-Warshall 을 head 단계까지 재생한 상태.
 * changed 는 지금 k 에서 고친 칸(i * n + j), pairs 는 지금까지 살펴본 (i, j) 쌍의 수다.
 */
export function floydView(start, steps, head) {
  const n = start.length, m = start.map((r) => r.slice())
  let k = -1, changed = new Set(), now = null, updates = 0
  for (let s = 0; s < head; s++) {
    const st = steps[s]
    if (st.i === undefined) { k = st.k; changed = new Set(); now = null; continue }
    now = { ...st, before: m[st.i][st.j] }
    m[st.i][st.j] = st.value
    changed.add(st.i * n + st.j)
    updates++
  }
  const done = steps.length > 0 && head >= steps.length
  const pairs = done ? n ** 3 : k < 0 ? 0 : k * n * n + (now ? now.i * n + now.j + 1 : 0)
  return { m, k, changed, now, updates, pairs }
}

export function createBellmanLab({ onStat, onEdit } = {}) {
  const st = { speed: 4 }
  let source = 0, algo = 'bellman'
  let runs = null, steps = { bellman: [], floyd: [] }
  let asked = { n: 0, edges: [], source: 0 } // 기록을 만든 요청. 그래프를 고친 뒤 새 응답이 올 때까지 앞 기록은 이것으로 재생한다
  let head = 0, phase = 'idle', playing = false, version = 0
  let cache = null // [algo, 단계, version, 상태]

  const graph = createGraphLab({
    directed: true, weightMin: WEIGHT[0], weightMax: WEIGHT[1], maxNodes: MAX_NODES, maxEdges: MAX_EDGES,
    onEdit(what) {
      version++
      if (what === 'move') return
      if (source >= graph.nodes.length) source = 0
      if (!runs) asked = request()
      emit()
      onEdit?.()
    },
  })

  const request = () => ({ n: graph.nodes.length, edges: graph.edges.map(({ u, v, w }) => ({ u, v, w })), source })
  const list = () => steps[algo]
  const at = () => Math.floor(head)

  function view() {
    const h = at()
    if (cache && cache[0] === algo && cache[1] === h && cache[2] === version) return cache[3]
    const v = algo === 'bellman'
      ? bellmanView(asked.n, asked.edges, asked.source, list(), h)
      : floydView(runs?.floydWarshall.start || startMatrix(asked.n, asked.edges), list(), h)
    cache = [algo, h, version, v]
    return v
  }

  /* 끝난 뒤에만 아는 것: 음수 사이클의 간선(순번)과, Dijkstra 의 답이 다른 노드 */
  function result() {
    if (phase !== 'done' || !runs) return { negative: null, cycle: [], wrong: [] }
    if (algo === 'floyd') return { negative: runs.floydWarshall.negativeCycle, cycle: [], wrong: [] }
    const { negativeCycle, cycle, dist } = runs.bellmanFord
    const loop = cycle.map((u, i) => asked.edges.findIndex((e) => e.u === u && e.v === cycle[(i + 1) % cycle.length])).filter((i) => i >= 0)
    const wrong = negativeCycle ? [] : dist.map((d, v) => ({ v, right: d, got: runs.dijkstra[v] })).filter((x) => x.right !== x.got)
    return { negative: negativeCycle, cycle: loop, wrong }
  }

  function emit() {
    const v = view(), r = result()
    const shared = {
      algo, phase, playing, source, n: graph.nodes.length, edges: graph.edges.length,
      step: at(), total: list().length, updates: v.updates, wrong: r.wrong, now: v.now,
    }
    if (algo === 'bellman') {
      onStat?.({ ...shared, round: v.round, rounds: Math.max(1, asked.n - 1), check: v.check, relaxations: v.relaxations, negative: r.negative ?? (v.still.length ? true : null) })
    } else {
      onStat?.({ ...shared, k: v.k, relaxations: v.pairs, negative: r.negative })
    }
  }
  function rewind() { head = 0; phase = 'idle' }
  function clearTrace() { runs = null; steps = { bellman: [], floyd: [] }; playing = false; rewind(); asked = request(); version++ }
  function finish() { head = list().length; phase = 'done'; playing = false }
  function advance(n, whole) {
    phase = 'run'
    head = Math.min(list().length, (whole ? at() : head) + n)
    if (head >= list().length) finish()
  }

  graph.load(SCENES.negative)
  return {
    graph,
    get version() { return version },
    get algo() { return algo },
    get source() { return source },
    get phase() { return phase },
    get step() { return at() },
    /* 기록을 만든 요청의 노드 수와 간선. 표와 표시는 이것에 맞춰 그린다 */
    get asked() { return asked },
    get view() { return view() },
    get result() { return result() },
    getState: () => { const { n, edges } = request(); return { nodes: n, edges, source } },

    // t 는 응답 전체({ bellmanFord, floydWarshall, dijkstra })다.
    // preserve 는 실행한 뒤에 그래프를 고친 경우다. 재생하지 않고 끝난 결과를 바로 보인다
    setTrace(t, preserve = false) {
      runs = t
      asked = request()
      steps = { bellman: bellmanSteps(t.bellmanFord), floyd: floydSteps(t.floydWarshall) }
      playing = false
      if (preserve) finish()
      else rewind()
      version++
      emit()
    },

    tick(dt, calm) {
      if (!playing || !list().length) return
      if (calm) finish()
      else advance(dt * st.speed, false) // 속도는 1초에 나아가는 단계 수다
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!list().length) return
      if (phase === 'done') rewind()
      advance(1, true)
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },

    // 두 기록이 이미 있어 다시 요청하지 않는다. 끝난 상태면 다른 쪽의 끝난 결과를, 도중이면 처음부터 보인다
    setAlgo(name) {
      if (name === algo) return
      algo = name
      version++
      if (phase === 'done') finish()
      else { const was = playing; rewind(); playing = was }
      emit()
    },

    /* 그래프를 통째로 바꾼다. 앞 기록은 새 그래프와 맞지 않아 버린다 */
    loadScene(name) { source = 0; graph.load(SCENES[name]); clearTrace(); emit() },
    randomGraph(rand = Math.random) { source = 0; graph.random(rand, graph.nodes.length); clearTrace(); emit() },
    setSource(v) {
      if (v === source || v < 0 || v >= graph.nodes.length) return
      source = v
      version++
      emit()
      onEdit?.()
    },
  }
}
