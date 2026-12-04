// 개발용 예시: 최소 힙으로 작업 처리(heap, queue). states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

function heapStates() {
  const input = [7, 3, 9, 1, 6, 2, 8]
  const h = []
  const done = []
  let pending = input.slice()
  const states = []
  const snap = (touch) => states.push({ h: h.slice(), pending: pending.slice(), done: done.slice(), touch: touch.slice() })
  const swap = (a, b) => { const t = h[a]; h[a] = h[b]; h[b] = t; snap([a, b]) }
  snap([])
  while (pending.length) {
    h.push(pending[0]); pending = pending.slice(1)
    let i = h.length - 1
    snap([i])
    while (i > 0 && h[(i - 1) >> 1] > h[i]) { swap(i, (i - 1) >> 1); i = (i - 1) >> 1 }
  }
  while (h.length) {
    done.push(h[0])
    h[0] = h[h.length - 1]; h.pop()
    snap(h.length ? [0] : [])
    let i = 0
    for (;;) {
      const l = 2 * i + 1, r = l + 1
      let m = i
      if (l < h.length && h[l] < h[m]) m = l
      if (r < h.length && h[r] < h[m]) m = r
      if (m === i) break
      swap(i, m); i = m
    }
  }
  return states
}

export default [
  {
    id: 'min-heap',
    title: '최소 힙 (heap, queue)',
    scene: [
      { kit: 'heap', ref: 'h', opts: { title: 'heap', marks: [{ tag: 'compare', each: 'touch' }] } },
      { kit: 'queue', ref: 'pending', opts: { title: 'input queue' } },
      { kit: 'queue', ref: 'done', opts: { title: 'popped' } },
    ],
    states: heapStates(),
  },
]
