// DFS 의 미로와 재생 상태. 그리기는 stage/flat/dfs.js, 탐색은 백엔드가 한다.
import { createMaze } from './mazeLab.js'

export function createDfsLab({ onStat, onEdit } = {}) {
  const st = { speed: 10 }
  const maze = createMaze(24)
  let events = [], path = [], found = false
  let marks = [{ depth: 0, visited: 0, cell: -1, back: false }] // 단계마다의 깊이, 들른 칸 수, 지금 칸
  let head = 0, phase = 'idle', playing = false, version = 0

  function emit() { onStat?.({ ...marks[Math.floor(head)], pathLen: Math.max(0, path.length - 1), found, phase, playing }) }
  function edited() { version++; onEdit?.() }
  function rewind() { head = 0; phase = 'idle' }
  function finish() { head = events.length; phase = 'done'; playing = false }
  function load(list) {
    const stack = []
    let visited = 0
    events = list
    marks = [{ depth: 0, visited: 0, cell: -1, back: false }]
    for (const e of list) {
      if (e.type === 'push') { stack.push(e.cell); visited++ } else stack.pop()
      marks.push({ depth: Math.max(0, stack.length - 1), visited, cell: stack.at(-1) ?? -1, back: e.type === 'pop' })
    }
  }
  function clearTrace() { load([]); path = []; found = false; playing = false; rewind(); emit() }

  emit()
  return {
    get version() { return version },
    get maze() { return maze.state },
    get trace() { return { events, found, deepest: Math.max(1, ...marks.map((m) => m.depth)) } },
    get view() { return { head: Math.floor(head), phase } },
    getState: () => ({ ...maze.state }),

    // preserve 는 실행한 뒤에 미로를 고친 경우다. 탐색 도중이면(멈춤 포함) 자리를 지키고 아니면 결과를 바로 보인다
    setTrace(t, preserve = false) {
      load(t.events)
      path = t.path
      found = !!t.found
      version++
      if (!preserve) { playing = false; rewind() }
      else if (phase === 'search') head = Math.min(head, events.length)
      else finish()
      emit()
    },

    tick(dt, calm) {
      if (!playing || !events.length) return
      phase = 'search'
      head = calm ? events.length : Math.min(events.length, head + dt * st.speed) // 속도는 1초에 나아가는 단계 수다
      if (head >= events.length) finish()
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!events.length) return
      if (phase === 'done') rewind()
      phase = 'search'
      head = Math.min(events.length, Math.floor(head) + 1)
      if (head >= events.length) finish()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
    setSize(n) { maze.resize(n); clearTrace(); edited() },
    loadMaze(text) { maze.load(text); clearTrace(); edited() },
    randomMaze() { maze.randomize(); clearTrace(); edited() },
    clearWalls() { maze.clear(); edited() },
    beginPaint(u) { maze.begin(u) },
    paint(tool, u) { if (maze.use(tool, u)) edited() },
  }
}
