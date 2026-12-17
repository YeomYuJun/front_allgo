// Greedy 의 작업과 재생 상태. 그리기는 stage/plots/greedy.js, 고르기는 백엔드가 한다.
const END = 100 // 시간의 끝

export function createGreedyLab({ onStat, onEdit } = {}) {
  const st = { count: 9, strategy: 'finish', speed: 2 }
  let tasks = [], lanes = [] // lanes 는 위에서부터 놓을 작업 번호. 응답이 오면 살펴보는 순서로 바뀐다
  let decisions = [], optimal = null
  let head = 0, phase = 'idle', playing = false, version = 0

  function emit() {
    const seen = decisions.slice(0, Math.floor(head)), now = seen.at(-1)
    onStat?.({ considered: seen.length, selected: seen.filter((d) => d.accepted).length, optimal, now, phase, playing })
  }
  function edited() { version++; onEdit?.() }
  function rewind() { head = 0; phase = 'idle' }
  function clearTrace() { decisions = []; optimal = null; playing = false; rewind(); emit() }
  function finish() { head = decisions.length; phase = 'done'; playing = false }
  function put(list) { tasks = list; lanes = list.map((_, i) => i); clearTrace(); edited() }
  function randomize() {
    put(Array.from({ length: st.count }, () => {
      const s = Math.floor(Math.random() * (END - 14))
      return { s, e: Math.min(END, s + 6 + Math.floor(Math.random() * 26)) }
    }))
  }

  randomize()
  return {
    get version() { return version },
    get layout() { return lanes.join() },
    get plan() { return { tasks, lanes } },
    get view() { return { seen: decisions.slice(0, Math.floor(head)), phase } },
    getState: () => ({ tasks, strategy: st.strategy }),
    setTrace(t) { lanes = t.order; decisions = t.decisions; optimal = t.optimal; playing = false; rewind(); version++; emit() },

    tick(dt, calm) {
      if (!playing || !decisions.length) return
      phase = 'scan'
      head = calm ? decisions.length : Math.min(decisions.length, head + dt * st.speed)
      if (head >= decisions.length) finish()
      emit()
    },

    isPlaying: () => playing,
    play() { if (phase === 'done') rewind(); playing = true; emit() },
    pause() { playing = false; emit() },
    step() {
      playing = false
      // 응답이 없으면 나아갈 단계도 없다
      if (!decisions.length) return
      if (phase === 'done') rewind()
      phase = 'scan'
      head = Math.min(decisions.length, Math.floor(head) + 1)
      if (head >= decisions.length) finish()
      emit()
    },
    reset() { playing = false; rewind(); emit() },
    setSpeed(v) { st.speed = v },
    setCount(n) { st.count = n; randomize() },
    setStrategy(s) { st.strategy = s; clearTrace(); edited() },
    setTasks(list) { st.count = list.length; put(list.map(([s, e]) => ({ s, e }))) },
    randomize,
  }
}
