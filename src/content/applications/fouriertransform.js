// Fourier Transform(DFT) 응용 카드. preset은 FourierTransform.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '스펙트럼 기반 음악 검색',
    body: '음악 검색 서비스는 파형이 아니라 스펙트로그램의 피크 지문을 비교합니다. 시간 영역에서 겹쳐 있던 두 성분이 주파수 영역에서는 뚜렷한 스파이크 두 개로 분리됩니다.',
    preset: { reset: true, sweep: true },
    presetLabel: '3Hz+7Hz 스펙트럼 스캔',
  },
  {
    angle: 'Case 2',
    title: 'FFT의 계산량',
    body: '나이브 DFT는 O(n²), FFT는 O(n log n)입니다. 이 차이가 실시간 오디오 필터, 이미지 처리, 통신 변조를 가능하게 했습니다. 성분 간 주파수가 멀수록 스펙트럼 분리가 뚜렷합니다.',
    preset: { reset: true, set: [{ i: 0, f: 2, a: 1 }, { i: 1, f: 11, a: 0.4 }], sweep: true },
    presetLabel: '2Hz+11Hz 분리 보기',
  },
  {
    angle: 'Case 3',
    title: '감기와 질량중심',
    body: '신호를 f Hz로 원에 감으면 f가 실제 성분과 일치할 때만 그래프가 한쪽으로 쏠려 질량중심이 이동합니다. 적분 ∫g(t)e^{−2πift}dt가 측정하는 것이 이 쏠림입니다.',
    preset: { reset: true, windF: 7 },
    presetLabel: '7Hz 정렬(공명) 보기',
  },
]
