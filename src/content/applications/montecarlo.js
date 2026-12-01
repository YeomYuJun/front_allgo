// Monte Carlo 응용 카드. preset은 MonteCarlo.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '표본 조사',
    body: '전수 조사 없이도 무작위 표본 1,000명이면 오차 ±3% 수준으로 전체를 추정할 수 있습니다. 무작위 점을 뿌려 넓이 비율을 세는 이 화면과 같은 원리입니다.',
    preset: { functionType: 'ellipse', iterations: 3000 },
    presetLabel: '표본 3000 추정 보기',
  },
  {
    angle: 'Case 2',
    title: '레이트레이싱과 금융 리스크',
    body: '영화 렌더링은 픽셀마다 광선을 무작위로 쏘아 평균하고, 금융권은 시장 시나리오를 수만 번 시뮬레이션해 리스크를 계산합니다. 해석적 적분이 불가능한 영역에서 몬테카를로가 실전 해법이 됩니다.',
    preset: { functionType: 'sin_product', iterations: 1500 },
    presetLabel: '복잡한 영역 적분 보기',
  },
  {
    angle: 'Case 3',
    title: '수렴 속도 1/√n',
    body: '오차는 1/√n으로 줄어들어, 정밀도를 한 자리 높이려면 표본이 100배 필요합니다. 차원과 무관하다는 점이 고차원 적분을 가능하게 하는 동시에 느린 수렴의 원인이 됩니다.',
    preset: { functionType: 'square', iterations: 100 },
    presetLabel: '표본 100 오차 보기',
  },
]
