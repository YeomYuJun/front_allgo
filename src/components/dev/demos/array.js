// 개발용 예시: 동전 거스름 1차원 DP. states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

function coinStates() {
  const coins = [1, 3, 4], amount = 10
  const dp = new Array(amount + 1).fill(Infinity)
  const used = new Array(amount + 1).fill(null)
  dp[0] = 0
  const states = []
  const snap = (i, from, ci) => states.push({ dp: dp.slice(), used: used.slice(), coins, i, from, ci, best: dp[amount] })
  snap(null, null, null)
  for (let i = 1; i <= amount; i++) {
    for (let k = 0; k < coins.length; k++) {
      const from = i - coins[k]
      if (from < 0) continue
      if (dp[from] + 1 < dp[i]) { dp[i] = dp[from] + 1; used[i] = coins[k] }
      snap(i, from, k)
    }
  }
  return states
}

export default [
  {
    id: 'coin-dp',
    title: '동전 거스름 DP',
    scene: [
      { kit: 'array', ref: 'dp', opts: { title: 'dp', labels: 'used', ramp: 'dp', marks: [{ tag: 'compare', at: 'from' }, { tag: 'active', at: 'i' }], pointers: [{ name: 'i', at: 'i' }, { name: 'from', at: 'from' }], links: [{ from: 'from', to: 'i' }] } },
      { kit: 'array', ref: 'coins', opts: { title: 'coins', area: 'side', marks: [{ tag: 'active', at: 'ci' }] } },
    ],
    states: coinStates(),
  },
]
