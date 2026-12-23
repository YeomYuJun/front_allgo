// Dijkstra and A* 의 미로, 지형, 재생 상태. 그리기는 stage/flat/pathfinding.js, 탐색은 백엔드가 한다.
import { createMaze } from './mazeLab.js'

const COST = [1, 3, 5] // 지형 0 평지, 1 진흙, 2 물의 이동 비용
const KIND = { mud: 1, water: 2 }
const OTHER = { dijkstra: 'astar', astar: 'dijkstra' }
const EMPTY = { order: [], cost: [], path: [], pathCost: -1, found: false }

/* 칸 범위는 [행 시작, 행 끝, 열 시작, 열 끝](끝 포함) */
const SCENES = {
  open: { width: 40, walls: [[6, 20, 20, 20]], mud: [], water: [] },
  lake: { width: 24, walls: [], mud: [[13, 15, 9, 14]], water: [[3, 12, 9, 14]] },
  pocket: { width: 24, walls: [[4, 4, 12, 17], [11, 11, 12, 17], [4, 11, 17, 17]], mud: [], water: [] },
}

/* 요청의 costs 배열. 벽은 0 */
export const costsOf = (walls, terrain) => walls.map((on, u) => (on ? 0 : COST[terrain[u]]))

export function manhattan(u, goal, cols) {
  return Math.abs(Math.floor(u / cols) - Math.floor(goal / cols)) + Math.abs(u % cols - goal % cols)
}

/* 벽이 아닌 칸의 최소 비용. 지나갈 칸이 없으면 0 */
export function minCost(costs) {
  const m = costs.reduce((a, v) => (v > 0 && v < a ? v : a), Infinity)
  return m === Infinity ? 0 : m
}

/* other 는 확인했고 trace 는 확인하지 않은 칸 */
export const onlyOther = (trace, other) => other.order.filter((u) => trace.cost[u] < 0)

export const sceneOf = (name) => SCENES[name]

const cellsOf = (boxes, cols) => boxes.flatMap(([r0, r1, c0, c1]) => {
  const list = []
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) list.push(r * cols + c)
  return list
})

function joined(rows, cols, walls, start, goal) {
  const seen = new Set([start]), list = [start]
  for (const u of list) {
    const r = Math.floor(u / cols), c = u % cols
    for (const [a, b] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      const v = a * cols + b
      if (a >= 0 && a < rows && b >= 0 && b < cols && !walls[v] && !seen.has(v)) { seen.add(v); list.push(v) }
    }
  }
  return seen.has(goal)
}

/* 벽 12%, 진흙 덩어리 2개, 물 덩어리 2개(반지름 2~4칸의 원). 시작과 도착이 이어지지 않으면 다시 만든다 */
export function randomScene(rows, cols, rand, start, goal) {
  const n = rows * cols
  let walls, terrain
  for (let t = 0; t < 60; t++) {
    walls = Array.from({ length: n }, () => rand() < 0.12)
    terrain = new Array(n).fill(0)
    for (const kind of [1, 1, 2, 2]) {
      const cr = rand() * rows, cc = rand() * cols, rad = 2 + rand() * 2
      for (let u = 0; u < n; u++) if (Math.hypot(Math.floor(u / cols) - cr, u % cols - cc) <= rad) { terrain[u] = kind; walls[u] = false }
    }
    walls[start] = walls[goal] = false
    if (joined(rows, cols, walls, start, goal)) break
  }
  return { walls, terrain }
}

export function createPathLab({ onStat, onEdit, rand = Math.random } = {}) {
  const st = { speed: 30 }
  const maze = createMaze(24)
  let terrain = [], runs = null, algo = 'dijkstra'
  let head = 0, pathHead = 0, phase = 'idle', playing = false, version = 0
  let pressed = null // 끌기를 시작한 칸의 벽과 지형

  const run = () => runs?.[algo] || EMPTY
  const rest = () => runs?.[OTHER[algo]] || EMPTY

  function emit() {
    const { order, cost, pathCost, found } = run(), { cols, goal, walls } = maze.state
    const visited = Math.floor(head), last = order[visited - 1]
    onStat?.({
      visited, otherVisited: rest().order.length, pathCost, found, phase, playing, algo,
      g: last === undefined ? 0 : cost[last],
      h: last === undefined ? 0 : manhattan(last, goal, cols) * minCost(costsOf(walls, terrain)),
    })
  }
  function edited() { version++; onEdit?.() }
  function rewind() { head = 0; pathHead = 0; phase = 'idle' }
  function clearTrace() { runs = null; playing = false; rewind(); emit() }
  function finish() { head = run().order.length; pathHead = run().path.length; phase = 'done'; playing = false }
  function advance(n, whole) {
    const { order, path, found } = run()
    if (phase === 'idle') phase = 'search'
    if (phase === 'search') {
      head = Math.min(order.length, (whole ? Math.floor(head) : head) + n)
      if (head >= order.length) { if (found) phase = 'path'; else finish() }
    } else {
      pathHead = Math.min(path.length, (whole ? Math.floor(pathHead) : pathHead) + n)
      if (pathHead >= path.length) finish()
    }
  }
  function put(scene) { maze.put(scene.walls); terrain = scene.terrain }
  function scatter() { const { rows, cols, start, goal } = maze.state; put(randomScene(rows, cols, rand, start, goal)) }

  function loadScene(name) {
    const s = SCENES[name]
    maze.resize(s.width)
    const { rows, cols } = maze.state, walls = new Array(rows * cols).fill(false), land = new Array(rows * cols).fill(0)
    for (const u of cellsOf(s.walls, cols)) walls[u] = true
    for (const u of cellsOf(s.mud, cols)) land[u] = 1
    for (const u of cellsOf(s.water, cols)) land[u] = 2
    put({ walls, terrain: land })
  }

  loadScene('lake')
  emit()
  return {
    get version() { return version },
    get maze() { return maze.state },
    get terrain() { return terrain },
    get trace() { return run() },
    get other() { return rest() },
    get algo() { return algo },
    get view() { return { head, pathHead, phase } },
    getState() {
      const { rows, cols, walls, start, goal } = maze.state
      return { rows, cols, costs: costsOf(walls, terrain), start, goal }
    },

    // t 는 응답 전체({ dijkstra, astar })다. 기록은 도착점을 확정한 데서 끝나 있다.
    // preserve 는 실행한 뒤에 지형을 고친 경우다. 탐색이나 경로 표시 도중이면(멈춤 포함) 자리를 지키고 아니면 결과를 바로 보인다
    setTrace(t, preserve = false) {
      runs = t
      const { order, path, found } = run()
      version++
      if (!preserve) { playing = false; rewind() }
      else if (phase === 'search') { head = Math.min(head, order.length); pathHead = 0 }
      else if (phase === 'path') { head = order.length; pathHead = Math.min(pathHead, path.length); if (!found) finish() }
      else finish()
      emit()
    },

    tick(dt, calm) {
      if (!playing || !run().order.length) return
      if (calm) finish()
      else advance(dt * st.speed, false) // 속도는 1초에 나아가는 칸 수다
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!run().order.length) return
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
      if (phase === 'done') { finish() } else { const was = playing; rewind(); playing = was }
      emit()
    },

    setSize(n) { maze.resize(n); scatter(); clearTrace(); edited() },
    loadScene(name) { loadScene(name); clearTrace(); edited() },
    randomScene() { scatter(); clearTrace(); edited() },
    clearWalls() { maze.clear(); terrain = terrain.map(() => 0); edited() },

    beginPaint(u) { maze.begin(u); pressed = u >= 0 ? { wall: maze.state.walls[u], kind: terrain[u] } : null },
    /* 도구를 칸 하나에 쓴다. 진흙과 물은 누른 칸이 이미 그 지형이었으면 이번에 끄는 동안 평지로 되돌린다 */
    paint(tool, u) {
      if (u < 0) return
      const kind = KIND[tool]
      let changed = false
      if (kind) {
        const to = pressed && !pressed.wall && pressed.kind === kind ? 0 : kind
        changed = maze.use('erase', u)
        if (terrain[u] !== to) { terrain[u] = to; changed = true }
      } else {
        changed = maze.use(tool, u)
        // 벽을 그리거나 지운 칸에는 지형을 남기지 않는다
        const clears = tool === 'erase' || (tool === 'wall' && maze.state.walls[u])
        if (clears && terrain[u]) { terrain[u] = 0; changed = true }
      }
      if (changed) edited()
    },
  }
}
