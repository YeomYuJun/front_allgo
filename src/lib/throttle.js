// 드래그처럼 연속으로 들어오는 이벤트를 최소 간격 ms로 묶는다.
// 첫 호출은 즉시, 창 안의 나머지는 하나의 트레일링 호출로 합쳐지고,
// flush()로 드래그 종료 시점의 마지막 상태를 바로 확정할 수 있다.
export function createThrottle(fn, ms) {
  let last = -Infinity
  let timer = null

  function invoke() {
    timer = null
    last = Date.now()
    fn()
  }

  return {
    call() {
      if (timer) return
      const wait = ms - (Date.now() - last)
      if (wait <= 0) invoke()
      else timer = setTimeout(invoke, wait)
    },
    flush() {
      if (!timer) return
      clearTimeout(timer)
      invoke()
    },
    cancel() {
      if (!timer) return
      clearTimeout(timer)
      timer = null
    },
  }
}
