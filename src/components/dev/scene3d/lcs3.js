// 개발용 예시: 세 문자열의 최장 공통 부분 수열(3차원 DP 표).
// states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다. 층 l 의 구성 줄은 dp[l], filled[l], deps[l], act[l] 을 읽는다.

const A = 'ACBD', B = 'ABCD', C = 'ACDB'

export const CODE = [
  'for (let i = 1; i <= a.length; i++)',
  '  for (let j = 1; j <= b.length; j++)',
  '    for (let k = 1; k <= c.length; k++)',
  '      if (a[i - 1] === b[j - 1] && b[j - 1] === c[k - 1])',
  '        dp[i][j][k] = dp[i - 1][j - 1][k - 1] + 1',
  '      else',
  '        dp[i][j][k] = Math.max(dp[i - 1][j][k], dp[i][j - 1][k], dp[i][j][k - 1])',
]

function build() {
  const L = A.length + 1, R = B.length + 1, W = C.length + 1
  const cube = (fill) => Array.from({ length: L }, (_, i) => Array.from({ length: R }, (_, j) => Array.from({ length: W }, (_, k) => fill(i, j, k))))
  const dp = cube((i, j, k) => (i === 0 || j === 0 || k === 0 ? 0 : null))
  const filled = cube(() => false)
  const copy = (t) => t.map((layer) => layer.map((row) => row.slice()))
  const perLayer = (make) => Array.from({ length: L }, (_, l) => make(l))
  const states = []

  states.push({
    dp: copy(dp), filled: copy(filled), act: perLayer(() => null), deps: perLayer(() => []),
    i: null, j: null, k: null, line: null, same: null, best: 0,
  })

  for (let i = 1; i < L; i++) {
    for (let j = 1; j < R; j++) {
      for (let k = 1; k < W; k++) {
        const same = A[i - 1] === B[j - 1] && B[j - 1] === C[k - 1]
        const from = same ? [[i - 1, j - 1, k - 1]] : [[i - 1, j, k], [i, j - 1, k], [i, j, k - 1]]
        dp[i][j][k] = same ? dp[i - 1][j - 1][k - 1] + 1 : Math.max(...from.map(([x, y, z]) => dp[x][y][z]))
        filled[i][j][k] = true
        states.push({
          dp: copy(dp), filled: copy(filled),
          act: perLayer((l) => (l === i ? [j, k] : null)),
          deps: perLayer((l) => from.filter((f) => f[0] === l).map((f) => [f[1], f[2]])),
          i, j, k, line: same ? 5 : 7, same, best: dp[i][j][k],
        })
      }
    }
  }
  return { L, states }
}

const { L, states } = build()

export default {
  id: 'lcs3',
  title: '세 문자열의 최장 공통 부분 수열',
  strings: { a: A, b: B, c: C },
  layers: L,
  states,
  /* 층 l 을 그리는 구성 줄 */
  linesOf(l) {
    return [{
      kit: 'grid', ref: 'dp',
      opts: {
        layer: l,
        title: `a = "${A.slice(0, l)}"`,
        marks: [
          { tag: 'done', mask: `filled[${l}]` },
          { tag: 'compare', each: `deps[${l}]` },
          { tag: 'active', at: `act[${l}]` },
        ],
      },
    }]
  },
}
