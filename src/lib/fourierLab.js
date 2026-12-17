// 신호의 성분과 원점 둘레에 감은 신호의 무게중심. 스펙트럼은 백엔드의 DFT 응답을 쓴다.

export const DUR = 2 // 신호의 길이(초)
export const NS = 480 // 표본 수
export const FMIN = 0.5, FMAX = 14 // 감는 주파수의 범위(Hz)
export const SWEEP = 7 // 주파수를 처음부터 끝까지 훑는 시간(초)
export const MAX_COMPS = 5

export const firstComps = () => [{ f: 3, a: 1 }, { f: 7, a: 0.5 }]

/* t 초의 신호 값 */
export function signalAt(comps, t) {
  let s = 0
  for (const c of comps) s += c.a * Math.cos(2 * Math.PI * c.f * t)
  return s
}

export const maxAmp = (comps) => Math.max(0.0001, comps.reduce((m, c) => m + Math.abs(c.a), 0))

/* 주파수 f 로 감은 신호의 무게중심 */
export function centerOfMass(comps, f) {
  let x = 0, y = 0
  for (let i = 0; i < NS; i++) {
    const t = i / NS * DUR, v = signalAt(comps, t), a = 2 * Math.PI * f * t
    x += v * Math.cos(a)
    y -= v * Math.sin(a)
  }
  return [x / NS, y / NS]
}

/* 백엔드에 보낼 표본 */
export const sampleSignal = (comps) => ({ signal: Array.from({ length: NS }, (_, i) => signalAt(comps, i / NS * DUR)), sampleRate: NS / DUR })

/* 성분 하나를 더한 목록. 아직 쓰지 않은 주파수를 고른다 */
export function addComp(comps) {
  if (comps.length >= MAX_COMPS) return comps
  const used = new Set(comps.map((c) => c.f))
  let f = 2
  while (used.has(f) && f < FMAX) f++
  return [...comps, { f, a: 0.5 }]
}

/* 응답에서 화면에 그리는 범위만 남긴다. top 은 그중 가장 큰 크기, main 은 그 주파수 */
export function readSpectrum({ spectrum, peaks }) {
  const inside = (f) => f >= FMIN && f <= FMAX
  const bins = (spectrum || []).filter((b) => inside(b.freq)).map((b) => ({ f: b.freq, mag: b.mag }))
  const best = bins.reduce((m, b) => (b.mag > m.mag ? b : m), { f: FMIN, mag: 0.0001 })
  return { bins, top: best.mag, main: best.f, peaks: (peaks || []).filter(inside) }
}
