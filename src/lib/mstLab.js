// Kruskal and Prim 의 그래프와 재생 상태. 그래프 편집은 lib/graphLab.js, 그리기는 stage/flat/mst.js, 계산은 백엔드가 한다.
import { createGraphLab } from './graphLab.js'

export const MOST_NODES = 12
export const MOST_EDGES = 24

/* roads 는 일반 그래프, deep 은 find 가 긴 경로를 따라가는 그래프, islands 는 두 덩어리로 나뉜 그래프 */
const SCENES = {
  roads: {
    nodes: [[0.08, 0.5], [0.3, 0.12], [0.3, 0.88], [0.55, 0.5], [0.78, 0.12], [0.78, 0.88], [0.95, 0.5]],
    edges: [[0, 1, 7], [0, 2, 5], [1, 3, 8], [2, 3, 7], [1, 4, 6], [3, 4, 5], [3, 5, 9], [2, 5, 8], [4, 6, 4], [5, 6, 11], [3, 6, 10], [0, 3, 12]],
  },
  deep: {
    nodes: [[0.1, 0.25], [0.1, 0.75], [0.37, 0.25], [0.37, 0.75], [0.63, 0.25], [0.63, 0.75], [0.9, 0.25], [0.9, 0.75]],
    edges: [[0, 1, 1], [2, 3, 2], [4, 5, 3], [6, 7, 4], [1, 3, 5], [5, 7, 6], [0, 3, 7], [4, 7, 8], [3, 5, 9], [0, 2, 10], [2, 4, 11], [4, 6, 12]],
  },
  islands: {
    nodes: [[0.08, 0.3], [0.3, 0.12], [0.3, 0.8], [0.45, 0.45], [0.62, 0.6], [0.72, 0.15], [0.92, 0.35], [0.85, 0.85]],
    edges: [[0, 1, 4], [0, 2, 6], [1, 3, 3], [2, 3, 5], [0, 3, 7], [4, 5, 8], [5, 6, 2], [4, 6, 6], [4, 7, 4], [6, 7, 9]],
  },
}
export const sceneOf = (name) => SCENES[name]

/**
 * parent 배열을 트리들의 자리로 바꾼다. 대표가 맨 위 줄이고 자식은 번호 순으로 놓는다.
 * at[i] 는 [가로 0~1, 깊이], wide 는 잎의 수, deep 은 가장 깊은 노드의 깊이(포레스트의 높이)
 */
export function layoutForest(parent) {
  const kids = parent.map(() => []), at = new Array(parent.length)
  parent.forEach((p, i) => { if (p !== i) kids[p]?.push(i) })
  let slot = 0, deep = 0
  const place = (i, d) => {
    deep = Math.max(deep, d)
    if (!kids[i].length) { at[i] = [slot++, d]; return at[i][0] }
    const xs = kids[i].map((k) => place(k, d + 1))
    at[i] = [(xs[0] + xs[xs.length - 1]) / 2, d]
    return at[i][0]
  }
  parent.forEach((p, i) => { if (p === i) place(i, 0) })
  return { at: at.map(([x, d]) => [(x + 0.5) / Math.max(1, slot), d]), wide: slot, deep }
}

export function createMstLab({ onStat, onEdit, rand = Math.random } = {}) {
  const st = { speed: 2, algo: 'kruskal', start: 0, compress: true, count: 8 }
  let runs = null, sent = [], sentNodes = 0 // sent 는 마지막 요청의 간선 목록. 응답의 간선 번호가 가리키는 것이다
  let head = 0, phase = 'idle', playing = false, version = 0

  const graph = createGraphLab({
    weightMin: 1, weightMax: 20, maxNodes: MOST_NODES, maxEdges: MOST_EDGES,
    onEdit(what) {
      version++
      if (what !== 'graph') return
      st.start = Math.min(st.start, graph.nodes.length - 1)
      emit()
      onEdit?.()
    },
  })

  const steps = () => runs?.[st.algo]?.steps || []
  // Kruskal 은 간선 하나를 두 장면(대표 찾기, 채택 여부)으로 나눠 보인다
  const frames = () => steps().length * (st.algo === 'kruskal' ? 2 : 1)
  const shown = () => Math.floor(head)
  const edgeOf = (i) => sent[i] || null
  const keyOf = (e) => (e && graph.edge(e.u, e.v) ? graph.key(e.u, e.v) : null)
  const own = (n) => Array.from({ length: n }, (_, i) => i)

  /* 지금 장면을 그리는 데 쓰는 값 */
  function view() {
    const list = steps(), k = shown(), nodes = new Map(), edges = new Map()
    const mark = (e, state, ends) => {
      const key = keyOf(e)
      if (!key) return
      edges.set(key, state)
      if (ends) { nodes.set(e.u, ends); nodes.set(e.v, ends) }
    }
    const out = { algo: st.algo, phase, nodes, edges, parent: own(sentNodes), pathA: [], pathB: [], joined: null, same: -1, candidates: null }
    if (st.algo === 'kruskal') {
      const decided = k >> 1, finding = k % 2 ? list[decided] : null
      for (let i = 0; i < decided; i++) mark(edgeOf(list[i].edge), list[i].accepted ? 'path' : 'reject', list[i].accepted ? 'path' : null)
      if (decided) out.parent = list[decided - 1].parent
      if (finding) {
        mark(edgeOf(finding.edge), 'active', 'active')
        out.pathA = finding.findU
        out.pathB = finding.findV
      } else if (decided && phase !== 'done') {
        const last = list[decided - 1], a = last.findU.at(-1), b = last.findV.at(-1)
        if (!last.accepted) out.same = a
        else { const child = last.parent[a] === a ? b : a; out.joined = [child, last.parent[child]] }
      }
      return out
    }
    for (let i = 0; i < k; i++) {
      nodes.set(list[i].node, 'path')
      if (list[i].edge >= 0) mark(edgeOf(list[i].edge), 'path', null)
    }
    if (!k) nodes.set(st.start, 'candidate')
    else if (phase !== 'done') {
      const now = list[k - 1]
      for (const i of now.candidates) if (i !== now.edge) mark(edgeOf(i), 'candidate', null)
      mark(edgeOf(now.edge), 'active', null)
      nodes.set(now.node, 'active')
      out.candidates = now.candidates.map((i) => ({ ...edgeOf(i), chosen: i === now.edge })).filter((e) => e.u !== undefined)
    }
    return out
  }

  function emit() {
    const list = steps(), k = shown()
    let accepted = 0, rejected = null, total = 0, height = null, now = null
    if (st.algo === 'kruskal') {
      const decided = k >> 1
      rejected = 0
      for (let i = 0; i < decided; i++) {
        if (list[i].accepted) { accepted++; total += edgeOf(list[i].edge)?.w || 0 } else rejected++
      }
      height = layoutForest(decided ? list[decided - 1].parent : own(sentNodes)).deep
      const s = k ? list[(k - 1) >> 1] : null
      if (s) now = { stage: k % 2 ? 'find' : 'decide', edge: edgeOf(s.edge), accepted: s.accepted, a: s.findU.at(-1), b: s.findV.at(-1) }
    } else {
      for (let i = 0; i < k; i++) if (list[i].edge >= 0) { accepted++; total += edgeOf(list[i].edge)?.w || 0 }
      const s = k ? list[k - 1] : null
      if (s) now = { stage: 'grow', edge: edgeOf(s.edge), node: s.node, candidates: s.candidates.length }
    }
    onStat?.({
      algo: st.algo, phase, playing, accepted, rejected, total, height, now,
      nodes: graph.nodes.length, edges: graph.edges.length, components: runs?.components ?? null,
      start: st.start, compress: st.compress,
    })
  }
  function rewind() { head = 0; phase = 'idle' }
  function clearTrace() { runs = null; playing = false; rewind() }
  function finish() { head = frames(); phase = 'done'; playing = false }
  function asked() { version++; emit(); onEdit?.() }

  graph.load(SCENES.roads)
  return {
    graph,
    get version() { return version },
    /* 그림이 바뀌었는지 가리는 값 */
    get key() { return { shown: shown(), phase, algo: st.algo, start: st.start } },
    view,
    getState() {
      const req = graph.toRequest()
      sent = req.edges
      sentNodes = req.nodeCount
      return { ...req, start: st.start, compress: st.compress }
    },

    // t 는 응답 전체({ kruskal, prim, components })다.
    // preserve 는 실행한 뒤에 그래프나 설정을 고친 경우다. 재생 도중이면 자리를 지키고 끝나 있었으면 새 결과를 바로 보인다
    setTrace(t, preserve = false) {
      runs = t
      version++
      if (!preserve) { playing = false; rewind() }
      else if (phase === 'done') finish()
      else head = Math.min(head, frames())
      emit()
    },

    tick(dt, calm) {
      if (!playing || !frames()) return
      phase = 'run'
      head = calm ? frames() : Math.min(frames(), head + dt * st.speed) // 속도는 1초에 나아가는 장면 수다
      if (head >= frames()) finish()
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!frames()) return
      if (phase === 'done') rewind()
      phase = 'run'
      head = Math.min(frames(), shown() + 1)
      if (head >= frames()) finish()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },

    // 두 기록이 이미 있어 다시 요청하지 않는다. 끝난 상태면 다른 쪽의 끝난 결과를, 도중이면 처음부터 보인다
    setAlgo(name) {
      if (name === st.algo) return
      st.algo = name
      version++
      if (phase === 'done') finish(); else { const was = playing; rewind(); playing = was }
      emit()
    },
    setStart(id) {
      const to = Math.max(0, Math.min(graph.nodes.length - 1, id))
      if (to === st.start) return
      st.start = to
      asked()
    },
    setCompress(on) {
      if (on === st.compress) return
      st.compress = on
      asked()
    },

    loadScene(name) { clearTrace(); st.start = 0; graph.load(SCENES[name]) },
    randomScene() { clearTrace(); graph.random(rand, st.count) },
    setCount(n) { st.count = n; clearTrace(); graph.random(rand, n) },
  }
}
