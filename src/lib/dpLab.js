// DP 의 격자와 재생 상태. 그리기는 stage/plots/dp.js, 표 채우기는 백엔드가 한다.
import { cycleValue, randomGrid } from './dpGrid.js'

export function createDpLab({ onStat, onEdit } = {}) {
  const st = { n: 6, mode: 'max', speed: 4 }
  let grid = randomGrid(st.n)
  let dp = null, from = null, path = [], best = 0
  let head = 0, pathHead = 0, phase = 'idle', playing = false, version = 0
  const total = () => (dp ? st.n * st.n : 0)

  // best 는 표를 다 채운 뒤에만 보인다
  function emit() {
    const filled = Math.floor(head)
    onStat?.({ filled, total: st.n * st.n, best: dp && filled >= total() ? best : null, phase, playing })
  }
  function edited() { version++; onEdit?.() }
  function rewind() { head = 0; pathHead = 0; phase = 'idle' }
  function clearTrace() { dp = from = null; path = []; best = 0; playing = false; rewind(); emit() }
  function finish() { head = total(); pathHead = path.length; phase = 'done'; playing = false }

  emit()
  return {
    get version() { return version },
    get table() { return { n: st.n, grid, dp, from, path } },
    get view() { return { filled: Math.floor(head), onPath: Math.floor(pathHead), phase } },
    getState: () => ({ grid, mode: st.mode }),
    setTrace(t) { ({ dp, from, path, best } = t); playing = false; rewind(); version++; emit() },

    tick(dt, calm) {
      if (!playing || !dp) return
      if (calm) { finish(); emit(); return }
      const k = dt * st.speed
      if (phase === 'idle') phase = 'fill'
      if (phase === 'fill') {
        head = Math.min(total(), head + k)
        if (head >= total()) phase = 'path'
      } else {
        pathHead = Math.min(path.length, pathHead + k)
        if (pathHead >= path.length) finish()
      }
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!dp) return
      if (phase === 'done') rewind()
      if (phase === 'idle') phase = 'fill'
      if (phase === 'fill') {
        head = Math.min(total(), Math.floor(head) + 1)
        if (head >= total()) phase = 'path'
      } else {
        pathHead = Math.min(path.length, Math.floor(pathHead) + 1)
        if (pathHead >= path.length) finish()
      }
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
    setSize(n) { st.n = n; grid = randomGrid(n); clearTrace(); edited() },
    setMode(m) { st.mode = m; clearTrace(); edited() },
    randomize() { grid = randomGrid(st.n); clearTrace(); edited() },
    /* 칸의 값을 1 올린다. 9 다음은 1 이다 */
    bump(r, c) { grid[r][c] = cycleValue(grid[r][c]); clearTrace(); edited() },
  }
}
