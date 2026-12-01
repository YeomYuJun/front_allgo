// Plotter 응용 카드. preset은 Plotter.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '지도 위의 지형',
    body: '등고선 지도의 능선과 계곡, 봉우리는 결국 고도 함수 f(x, y)의 그래프입니다. 등산로가 능선을 따라 이어지는 동안, 빗물은 가장 가파른 내리막인 그래디언트의 반대 방향으로 흐릅니다.',
    preset: { fn: 'gaussian', heightColorOn: true, criticalOn: true },
    presetLabel: '봉우리 지형 보기',
  },
  {
    angle: 'Case 2',
    title: '손실 함수 위의 학습',
    body: '신경망 학습은 손실 함수라는 지형에서 가장 낮은 지점을 찾아 내려가는 과정입니다. 옵티마이저 벤치마크의 고전인 Rosenbrock 계곡이 그 어려움을 잘 보여줍니다. 좁고 휘어진 골짜기에서 학습률이 크면 발산하고, 작으면 좀처럼 바닥에 닿지 못합니다.',
    preset: { fn: 'rosenbrock', startX: -1.8, startY: 1.6, learningRate: 0.005, maxIterations: 120 },
    presetLabel: 'Rosenbrock 계곡 하강',
  },
  {
    angle: 'Case 3',
    title: '기울기가 0인 지점',
    body: '안장점에서는 그래디언트가 0이지만 극값은 아닙니다. 한 축으로는 오르막, 다른 축으로는 내리막이기 때문입니다. 고차원 딥러닝에서 학습을 지연시키는 주범은 극소점보다 오히려 이런 안장점이라고 알려져 있습니다.',
    preset: { fn: 'saddle', criticalOn: true, startX: 0.3, startY: 0.1 },
    presetLabel: '안장점 관찰하기',
  },
]
