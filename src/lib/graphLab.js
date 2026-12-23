// 가중치 그래프의 상태와 편집. Kruskal and Prim, Bellman-Ford and Floyd-Warshall 페이지가 함께 쓴다.
// 그리기와 화면 좌표는 stage/flat/graph.js 가 맡는다. 노드의 x, y 는 0~1 이고 id 는 늘 배열의 자리와 같다.

/* 노드의 이름. 0 은 A */
export const nameOf = (id) => String.fromCharCode(65 + id)

const STEP = 0.03 // 방향키 한 번에 노드가 옮겨 가는 거리
const APART = 0.07 // 새 노드가 다른 노드와 떨어져야 하는 거리
const NEAR = 0.06 // 무작위 그래프에서 간선이 다른 노드를 이보다 가까이 지나면 만들지 않는다

const fit = (v) => Math.max(0, Math.min(1, v))
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/* 점 p 에서 선분 ab 까지의 거리 */
export function toSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy
  const t = len ? fit(((p.x - a.x) * dx + (p.y - a.y) * dy) / len) : 0
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
}

/**
 * @param {object} o
 * @param {boolean} [o.directed]  방향 그래프. 아니면 (u, v) 와 (v, u) 가 같은 간선이고 u < v 로 저장한다
 * @param {number} [o.weightMin]  가중치의 범위(정수)
 * @param {number} [o.weightMax]
 * @param {number} [o.maxNodes]
 * @param {number} [o.maxEdges]
 * @param {(what:'graph'|'move') => void} [o.onEdit]  'move' 는 노드의 자리만 바뀐 것이라 계산 결과가 달라지지 않는다
 */
export function createGraphLab({ directed = false, weightMin = 1, weightMax = 20, maxNodes = 12, maxEdges = maxNodes * 2, onEdit } = {}) {
  let nodes = [], edges = [], version = 0

  const weight = (w) => Math.max(weightMin, Math.min(weightMax, Math.round(w)))
  const index = (u, v) => edges.findIndex((e) => (e.u === u && e.v === v) || (!directed && e.u === v && e.v === u))
  const has = (id) => Number.isInteger(id) && id >= 0 && id < nodes.length
  function changed(what = 'graph') { version++; onEdit?.(what) }
  function put(points, list) {
    nodes = points.slice(0, maxNodes).map(([x, y], id) => ({ id, x: fit(x), y: fit(y) }))
    edges = []
    for (const [u, v, w] of list) link(u, v, w)
  }
  function link(u, v, w) {
    if (!has(u) || !has(v) || u === v) return false
    const i = index(u, v), to = weight(w ?? Math.max(1, far(nodes[u], nodes[v]) * 20))
    if (i >= 0) { if (edges[i].w === to) return false; edges[i].w = to; return true }
    if (edges.length >= maxEdges) return false
    edges.push(directed || u < v ? { u, v, w: to } : { u: v, v: u, w: to })
    return true
  }

  return {
    directed, weightMin, weightMax, maxNodes, maxEdges,
    get version() { return version },
    get nodes() { return nodes },
    get edges() { return edges },
    /* 간선 하나를 가리키는 문자열. 그리기의 marks.edges 가 이것으로 찾는다 */
    key: (u, v) => (directed ? `${u}>${v}` : `${Math.min(u, v)}-${Math.max(u, v)}`),
    edge: (u, v) => edges[index(u, v)] || null,

    /* 새 노드의 id 를 돌려준다. 다 찼거나 다른 노드와 겹치면 -1 */
    addNode(x, y) {
      const p = { x: fit(x), y: fit(y) }
      if (nodes.length >= maxNodes || nodes.some((n) => far(n, p) < APART)) return -1
      nodes.push({ id: nodes.length, ...p })
      changed()
      return nodes.length - 1
    },
    moveNode(id, x, y) {
      const n = nodes[id], to = { x: fit(x), y: fit(y) }
      if (!n || (n.x === to.x && n.y === to.y)) return false
      Object.assign(n, to)
      changed('move')
      return true
    },
    /* 노드와 그 노드의 간선을 지운다. 뒤의 노드는 id 가 하나씩 당겨진다. 마지막 하나는 지우지 않는다 */
    removeNode(id) {
      if (!has(id) || nodes.length < 2) return false
      const down = (v) => (v > id ? v - 1 : v)
      nodes = nodes.filter((n) => n.id !== id).map((n, i) => ({ ...n, id: i }))
      edges = edges.filter((e) => e.u !== id && e.v !== id).map((e) => ({ u: down(e.u), v: down(e.v), w: e.w }))
      changed()
      return true
    },
    /* 간선을 만들거나 가중치를 바꾼다. w 가 없으면 두 노드의 거리에 비례하는 값을 쓴다 */
    setEdge(u, v, w) {
      const done = link(u, v, w)
      if (done) changed()
      return done
    },
    removeEdge(u, v) {
      const i = index(u, v)
      if (i < 0) return false
      edges.splice(i, 1)
      changed()
      return true
    },

    /* preset 은 { nodes: [[x, y]], edges: [[u, v, w]] } */
    load(preset) { put(preset.nodes, preset.edges); changed() },

    /* 노드 count 개를 흩어 놓고 가까운 노드끼리 이어 한 덩어리로 만든다. 음수 범위가 있으면 간선 다섯에 하나가 음수다 */
    random(rand = Math.random, count = nodes.length || 8) {
      const n = Math.max(2, Math.min(maxNodes, count)), points = []
      for (let gap = 0.95 / Math.sqrt(n), tries = 0; points.length < n; tries++) {
        const p = { x: rand(), y: rand() }
        if (points.every((q) => far(p, q) >= gap)) points.push(p)
        if (tries % 200 === 199) gap *= 0.85
      }
      const pairs = []
      for (let u = 0; u < n; u++) for (let v = u + 1; v < n; v++) pairs.push([u, v, far(points[u], points[v])])
      pairs.sort((a, b) => a[2] - b[2])
      const clear = ([u, v]) => points.every((p, i) => i === u || i === v || toSegment(p, points[u], points[v]) >= NEAR)
      const group = points.map((_, i) => i), top = (i) => { while (group[i] !== i) i = group[i]; return i }
      const picked = [], most = Math.min(maxEdges, n + Math.floor(n / 2))
      // 가까운 쌍부터 이어 모두 한 덩어리로 만든 뒤, 남은 짧은 쌍을 더한다
      for (const strict of [true, false]) for (const p of pairs) {
        const a = top(p[0]), b = top(p[1])
        if (a === b || (strict && !clear(p))) continue
        group[a] = b
        picked.push(p)
      }
      for (const p of pairs) if (picked.length < most && !picked.includes(p) && clear(p)) picked.push(p)
      const low = Math.max(1, weightMin)
      const value = () => (weightMin < 0 && rand() < 0.2 ? weightMin + Math.floor(rand() * -weightMin) : low + Math.floor(rand() * (weightMax - low + 1)))
      put(points.map((p) => [0.04 + p.x * 0.92, 0.04 + p.y * 0.92]), picked.slice(0, maxEdges).map(([u, v]) => (directed && rand() < 0.5 ? [v, u, value()] : [u, v, value()])))
      changed()
    },

    toRequest: () => ({ nodeCount: nodes.length, edges: edges.map(({ u, v, w }) => ({ u, v, w })) }),
  }
}

const NODE_MOVES = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }
const KEYS = new Set([...Object.keys(NODE_MOVES), 'Enter', 'Delete', 'Backspace', 'Escape', 'n', 'N', 'e', 'E', 'c', 'C', '+', '=', '-'])

/**
 * 포인터와 키보드로 그래프를 고친다. 돌려주는 down, drag, up, hover, key 를 useLabStage 의 같은 이름에 넘긴다.
 * 도구 'move': 빈 곳을 누르면 노드가 생기고 노드를 끌면 옮겨진다. 'link': 노드에서 노드로 끌면 간선이 생긴다.
 * 'erase': 누른 노드나 간선을 지운다. 간선을 누르면 골라지고, 고른 간선의 가중치는 setWeight 나 +, - 키로 바꾼다.
 * 키보드: N 다음 노드, E 다음 간선, 방향키로 고른 노드 옮기기(간선이면 위아래로 가중치), Enter 새 노드,
 * C 를 두 노드에서 한 번씩 눌러 잇기, Delete 지우기, Escape 고르기 풀기.
 *
 * @param {object} graph  createGraphLab 이 돌려준 것
 * @param {object} o
 * @param {() => object|null} o.at  stage/flat/graph.js 의 fitGraph 가 돌려준 자리. pick(x, y, graph) 와 unit(x, y) 를 쓴다
 * @param {() => boolean} [o.locked]  true 인 동안에는 고치지 않는다
 * @param {(picked:object|null) => void} [o.onPick]  고른 것이 바뀔 때. { node: id } 나 { edge: [u, v] }
 */
export function createGraphEditor(graph, { at, locked = () => false, onPick } = {}) {
  let tool = 'move', picked = null, over = null, grab = null, rubber = null, anchor = -1, full = false

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  function pick(to) { if (same(picked, to)) return; picked = to; onPick?.(picked) }
  function drop() { pick(null); over = null; grab = null; rubber = null; anchor = -1 }
  const hit = (x, y) => at()?.pick(x, y, graph) || null
  function remove(target) {
    if (!target) return false
    const done = target.edge ? graph.removeEdge(...target.edge) : graph.removeNode(target.node)
    if (done) drop()
    return done
  }
  function join(u, v) {
    const made = !graph.edge(u, v) && graph.setEdge(u, v)
    full = !made && !graph.edge(u, v)
    if (graph.edge(u, v)) { const e = graph.edge(u, v); pick({ edge: [e.u, e.v] }) }
  }
  /* 다른 노드에서 가장 먼 빈 자리 */
  function room() {
    let best = [0.5, 0.5], most = -1
    for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) {
      const p = { x: 0.06 + i * 0.11, y: 0.08 + j * 0.14 }, d = Math.min(...graph.nodes.map((n) => far(n, p)))
      if (d > most) { most = d; best = [p.x, p.y] }
    }
    return best
  }
  function weigh(by) {
    const e = picked?.edge && graph.edge(...picked.edge)
    return !!e && graph.setEdge(e.u, e.v, e.w + by)
  }

  return {
    get tool() { return tool },
    setTool(v) { tool = v; grab = rubber = null; anchor = -1 },
    get picked() { return picked },
    /* 더 만들 수 없는데 만들려고 했다. 다음 조작에서 풀린다 */
    get full() { return full },
    /* 그리기에 넘길 표시. 바뀌면 다시 그려야 한다 */
    marks: () => ({ picked, over: grab || rubber ? null : over, rubber, anchor }),
    /* 그래프를 통째로 바꾼 뒤에 부른다 */
    clear: drop,
    setWeight(w) { const e = picked?.edge && graph.edge(...picked.edge); return !!e && graph.setEdge(e.u, e.v, w) },
    removePicked: () => remove(picked),

    down(x, y) {
      if (locked() || !at()) return
      const on = hit(x, y)
      full = false
      anchor = -1
      if (tool === 'erase') { remove(on); return }
      pick(on)
      if (on?.node === undefined || on === null) {
        if (on || tool !== 'move') return
        const id = graph.addNode(...at().unit(x, y))
        full = id < 0 && graph.nodes.length >= graph.maxNodes
        if (id >= 0) { pick({ node: id }); grab = { id, dx: 0, dy: 0 } }
        return
      }
      if (tool === 'link') { rubber = { from: on.node, x, y }; return }
      const [nx, ny] = at().xy(graph.nodes[on.node])
      grab = { id: on.node, dx: x - nx, dy: y - ny }
    },
    drag(x, y) {
      if (grab) graph.moveNode(grab.id, ...at().unit(x - grab.dx, y - grab.dy))
      else if (rubber) rubber = { ...rubber, x, y }
    },
    up() {
      if (rubber) {
        const to = hit(rubber.x, rubber.y)?.node
        if (to !== undefined && to !== rubber.from) join(rubber.from, to)
      }
      grab = rubber = null
    },
    hover(x, y) { over = x === null || locked() ? null : hit(x, y) },

    key(e) {
      if (!KEYS.has(e.key)) return false
      // 같은 키를 쓰는 페이지 단축키(다음 단계)가 함께 눌리지 않게 한다
      e.stopPropagation()
      if (locked()) return true
      const { nodes, edges } = graph, k = e.key.toLowerCase(), move = NODE_MOVES[e.key]
      full = false
      if (k === 'escape') drop()
      else if (k === 'n') pick({ node: ((picked?.node ?? -1) + 1) % nodes.length })
      else if (k === 'e') {
        if (!edges.length) return true
        const i = picked?.edge ? edges.indexOf(graph.edge(...picked.edge)) : -1, next = edges[(i + 1) % edges.length]
        pick({ edge: [next.u, next.v] })
      } else if (k === 'enter') {
        const id = graph.addNode(...room())
        full = id < 0
        if (id >= 0) pick({ node: id })
      } else if (k === 'delete' || k === 'backspace') remove(picked)
      else if (k === 'c') {
        const id = picked?.node
        if (id === undefined) return true
        if (anchor < 0 || anchor === id) anchor = anchor === id ? -1 : id
        else { const from = anchor; anchor = -1; join(from, id) }
      } else if (k === '+' || k === '=') weigh(1)
      else if (k === '-') weigh(-1)
      else if (picked?.edge) { if (move[1]) weigh(-Math.sign(move[1])) }
      else if (picked?.node !== undefined) { const n = nodes[picked.node]; graph.moveNode(n.id, n.x + move[0], n.y + move[1]) }
      else pick({ node: 0 })
      return true
    },
  }
}
