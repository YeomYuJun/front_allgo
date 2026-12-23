// N-Queens 의 판과 재생 상태. 그리기는 stage/flat/queens.js, 탐색은 백엔드가 한다.
// 단계는 [종류, 칸, 막은 퀸의 칸] 이고 칸 번호는 행 * n + 열이다.
export const STEP = { place: 0, conflict: 1, remove: 2, solution: 3 }

/* 칸 a 와 b 의 퀸이 서로 공격하는가 */
export function attacks(a, b, n) {
  const dr = Math.abs(Math.floor(a / n) - Math.floor(b / n)), dc = Math.abs(a % n - b % n)
  return dr === 0 || dc === 0 || dr === dc
}

export function createQueensLab({ onStat, onEdit } = {}) {
  const st = { n: 8, speed: 30 }
  let fixed = [] // 사용자가 놓은 퀸의 칸
  let steps = [], stops = [], solutions = null, truncated = false
  let tries = [0], backs = [0], found = [0] // 단계마다의 놓아 본 횟수, 되돌아간 횟수, 찾은 해의 수
  let head = 0, phase = 'idle', playing = false, version = 0, cache = null

  const at = () => Math.floor(head)
  function clashes() {
    const list = []
    for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) if (attacks(fixed[i], fixed[j], st.n)) list.push([fixed[i], fixed[j]])
    return list
  }
  function emit() {
    const h = at(), last = h > 0 ? steps[h - 1] : null
    onStat?.({
      tries: tries[h], backs: backs[h], found: found[h], solutions, truncated, steps: steps.length,
      clash: clashes().length > 0, last: last ? last[0] : -1, cell: last ? last[1] : -1, phase, playing,
    })
  }
  function edited() { version++; onEdit?.() }
  function rewind() { head = 0; phase = 'idle' }
  function finish() { head = steps.length; phase = 'done'; playing = false }
  function load(list) {
    steps = list
    stops = []
    tries = new Int32Array(list.length + 1)
    backs = new Int32Array(list.length + 1)
    found = new Int32Array(list.length + 1)
    list.forEach(([type], i) => {
      tries[i + 1] = tries[i] + (type === STEP.place)
      backs[i + 1] = backs[i] + (type === STEP.remove)
      found[i + 1] = found[i] + (type === STEP.solution)
      if (type === STEP.solution) stops.push(i + 1)
    })
  }
  function clearTrace() { load([]); solutions = null; truncated = false; playing = false; rewind(); emit() }
  /* 지금 자리 다음에 해를 찾는 단계의 끝. 없으면 undefined */
  const nextStop = () => stops.find((p) => p > at())

  emit()
  return {
    get version() { return version },
    get n() { return st.n },
    get view() { return { head: at(), phase } },
    /* 지금 단계의 판: 사용자가 놓은 퀸, 탐색이 놓은 퀸, 마지막 단계, 서로 공격하는 사용자 퀸의 쌍, 공격받는 칸 */
    get board() {
      const h = at(), key = `${version}:${h}`
      if (cache?.key === key) return cache.board
      const n = st.n, placed = []
      for (let i = 0; i < h; i++) {
        if (steps[i][0] === STEP.place) placed.push(steps[i][1])
        else if (steps[i][0] === STEP.remove) placed.pop()
      }
      const queens = [...fixed, ...placed], attacked = new Uint8Array(n * n)
      for (let u = 0; u < n * n; u++) attacked[u] = queens.some((q) => q !== u && attacks(q, u, n)) ? 1 : 0
      const last = h > 0 ? steps[h - 1] : null
      const board = { n, fixed, placed, last, solved: !!last && last[0] === STEP.solution, clashes: clashes(), attacked }
      cache = { key, board }
      return board
    },
    getState: () => ({ n: st.n, queens: [...fixed] }),

    // 판을 고친 뒤에 다시 받은 기록도 처음부터 보인다. 앞 탐색의 자리는 새 기록에서 뜻이 없다
    setTrace(t) {
      load(t.steps)
      solutions = t.solutions
      truncated = !!t.truncated
      version++
      playing = false
      rewind()
      emit()
    },

    // 해를 찾으면 멈춘다. 재생을 다시 누르면 다음 해를 찾는다
    tick(dt, calm) {
      if (!playing || !steps.length) return
      phase = 'search'
      const stop = nextStop(), to = calm ? steps.length : Math.min(steps.length, head + dt * st.speed) // 속도는 1초에 나아가는 단계 수다
      if (stop !== undefined && to >= stop) { head = stop; playing = false } else head = to
      if (head >= steps.length) finish()
      emit()
    },

    isPlaying: () => playing,
    play() {
      if (!steps.length) return
      if (phase === 'done') rewind()
      playing = true
      emit()
    },
    pause() { playing = false; emit() },
    step() {
      playing = false
      if (!steps.length) return
      if (phase === 'done') rewind()
      phase = 'search'
      head = Math.min(steps.length, at() + 1)
      if (head >= steps.length) finish()
      emit()
    },
    /* 다음 해를 찾은 단계로 건너뛴다. 남은 해가 없으면 끝으로 간다 */
    nextSolution() {
      playing = false
      if (!steps.length) return
      if (phase === 'done') rewind()
      const stop = nextStop()
      phase = 'search'
      head = stop ?? steps.length
      if (head >= steps.length) finish()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
    setSize(n) { st.n = n; fixed = []; clearTrace(); edited() },
    /* 칸의 퀸을 놓거나 뗀다. 퀸은 n 개까지 놓는다. 바뀌었으면 true */
    toggle(u) {
      if (u < 0 || u >= st.n * st.n) return false
      if (fixed.includes(u)) fixed = fixed.filter((q) => q !== u)
      else if (fixed.length < st.n) fixed = [...fixed, u].sort((a, b) => a - b)
      else return false
      clearTrace()
      edited()
      return true
    },
    /* 판의 크기와 놓인 퀸을 한 번에 정한다 */
    setBoard(n, queens = []) { st.n = n; fixed = [...queens].sort((a, b) => a - b); clearTrace(); edited() },
    clearQueens() { fixed = []; clearTrace(); edited() },
  }
}
