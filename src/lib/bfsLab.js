// BFS 의 미로와 재생 상태. 그리기는 stage/plots/bfs.js, 탐색은 백엔드가 한다.
import { createMaze } from './mazeLab.js'

const RATE = 10 // 속도 1 이 1초에 나아가는 칸 수

export function createBfsLab({ onStat, onEdit } = {}) {
  const st = { speed: 8, diag: false }
  const maze = createMaze(24)
  let order = [], dist = [], path = [], found = false
  let head = 0, pathHead = 0, phase = 'idle', playing = false, version = 0

  function emit() {
    const visited = Math.floor(head), last = order[visited - 1]
    onStat?.({ visited, far: last === undefined ? 0 : dist[last], pathLen: Math.max(0, path.length - 1), found, phase, playing })
  }
  function edited() { version++; onEdit?.() }
  function rewind() { head = 0; pathHead = 0; phase = 'idle' }
  function clearTrace() { order = []; dist = []; path = []; found = false; playing = false; rewind(); emit() }
  function finish() { head = order.length; pathHead = path.length; phase = 'done'; playing = false }

  emit()
  return {
    get version() { return version },
    get maze() { return maze.state },
    get trace() { return { order, dist, path } },
    get view() { return { head, pathHead, phase } },
    getState() { return { ...maze.state, diag: st.diag } },

    // 응답은 닿을 수 있는 칸을 모두 담고 있다. 화면에서는 도착점을 꺼낸 데까지만 쓴다.
    // preserve 는 실행한 뒤에 미로를 고친 경우다. 재생 중이면 자리를 지키고 아니면 결과를 바로 보인다
    setTrace(t, preserve = false) {
      found = !!t.found
      order = found ? t.order.slice(0, t.order.indexOf(maze.state.goal) + 1) : t.order
      dist = t.dist
      path = t.path
      version++
      if (!preserve) { playing = false; rewind() }
      else if (phase === 'search') { head = Math.min(head, order.length); pathHead = 0 }
      else if (phase === 'path') { head = order.length; pathHead = Math.min(pathHead, path.length); if (!found) finish() }
      else finish()
      emit()
    },

    tick(dt, calm) {
      if (!playing || !order.length) return
      if (calm) { finish(); emit(); return }
      const n = dt * st.speed * RATE
      if (phase === 'idle') phase = 'search'
      if (phase === 'search') {
        head = Math.min(order.length, head + n)
        if (head >= order.length) { if (found) phase = 'path'; else finish() }
      } else {
        pathHead = Math.min(path.length, pathHead + n)
        if (pathHead >= path.length) finish()
      }
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!order.length) return
      if (phase === 'done') rewind()
      if (phase === 'idle') phase = 'search'
      if (phase === 'search') {
        head = Math.min(order.length, Math.floor(head) + 1)
        if (head >= order.length) { if (found) phase = 'path'; else finish() }
      } else {
        pathHead = Math.min(path.length, Math.floor(pathHead) + 1)
        if (pathHead >= path.length) finish()
      }
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
    setSize(n) { maze.resize(n); clearTrace(); edited() },
    setDiag(on) { st.diag = on; edited() },
    randomMaze() { maze.randomize(); clearTrace(); edited() },
    clearWalls() { maze.clear(); edited() },
    beginPaint(u) { maze.begin(u) },
    paint(tool, u) { if (maze.use(tool, u)) edited() },
  }
}
