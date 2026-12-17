// Fourier Transform(DFT) 응용 사례. preset 은 FourierTransform.vue 의 applyPreset 이 해석한다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 관련된 값을 모두 적는다.
export default [
  {
    title: '스펙트럼으로 하는 음악 검색',
    body: '음악 검색 서비스는 파형이 아니라 스펙트로그램의 피크 지문을 비교합니다. 시간 영역에서 겹쳐 있던 두 성분이 주파수 영역에서는 뚜렷한 스파이크 두 개로 나뉩니다.',
    preset: { comps: [{ f: 3, a: 1 }, { f: 7, a: 0.5 }], windF: 3, sweep: true, path: true, com: true },
    presetLabel: '3Hz+7Hz 스펙트럼 스캔',
  },
  {
    title: 'FFT의 계산량',
    body: '단순 DFT는 O(n²), FFT는 O(n log n)입니다. 이 차이로 실시간 오디오 필터, 이미지 처리, 통신 변조가 가능해졌습니다. 성분끼리 주파수가 멀수록 스펙트럼에서 뚜렷이 나뉩니다.',
    preset: { comps: [{ f: 2, a: 1 }, { f: 11, a: 0.4 }], windF: 2, sweep: true, path: true, com: true },
    presetLabel: '2Hz+11Hz 분리 보기',
  },
  {
    title: '원에 감기와 질량중심',
    body: '신호를 f Hz로 원에 감으면 f가 실제 성분과 일치할 때 그래프가 한쪽으로 쏠려 질량중심이 원점에서 크게 벗어납니다. 적분 ∫g(t)e^{−2πift}dt는 이 쏠림을 측정합니다.',
    preset: { comps: [{ f: 3, a: 1 }, { f: 7, a: 0.5 }], windF: 7, sweep: false, path: true, com: true },
    presetLabel: '7Hz에서 쏠림 보기',
  },
]
