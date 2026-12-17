// Plotter 응용 사례. preset 은 Plotter.vue 의 applyPreset 이 해석한다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 관련된 값을 모두 적는다.
export default [
  {
    title: '지도 위의 지형',
    body: '등고선 지도의 능선과 계곡, 봉우리는 결국 고도 함수 f(x, y)의 그래프입니다. 빗물은 가장 가파른 내리막인 그래디언트의 반대 방향으로 흐릅니다.',
    preset: { fn: 'gaussian', range: 2.4, startX: 1.4, startY: 0.1, learningRate: 0.08, maxIterations: 60, heightColorOn: true, criticalOn: true },
    presetLabel: '봉우리 지형 보기',
  },
  {
    title: '손실 함수 위의 학습',
    body: '신경망 학습은 손실 함수라는 지형에서 가장 낮은 지점을 찾아 내려가는 과정입니다. 좁고 휘어진 Rosenbrock 계곡에서는 학습률이 크면 발산하고, 작으면 좀처럼 바닥에 닿지 못합니다.',
    preset: { fn: 'rosenbrock', range: 2.4, startX: 0, startY: 2, learningRate: 0.002, maxIterations: 500, heightColorOn: true, criticalOn: true },
    presetLabel: 'Rosenbrock 계곡 하강',
  },
  {
    title: '기울기가 0인 지점',
    body: '안장점에서는 그래디언트가 0이지만 극값은 아닙니다. 한 축으로는 오르막, 다른 축으로는 내리막이기 때문입니다.',
    preset: { fn: 'saddle', range: 2.4, startX: 0.3, startY: 0.1, learningRate: 0.08, maxIterations: 60, heightColorOn: true, criticalOn: true },
    presetLabel: '안장점 관찰하기',
  },
]
