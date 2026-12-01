// Fourier(에피사이클) 응용 카드. preset은 Fourier.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '노이즈 캔슬링과 이퀄라이저',
    body: '소리는 사인파의 합입니다. 노이즈 캔슬링은 소음을 성분으로 분해해 반대 위상을 더하고, 이퀄라이저는 특정 성분의 크기만 조절합니다. 모두 푸리에 분해 위에서 이루어집니다.',
    preset: { wave: 'square', N: 8 },
    presetLabel: '사각파 8항 분해',
  },
  {
    angle: 'Case 2',
    title: '손실 압축의 원리',
    body: 'JPEG와 MP3은 신호를 주파수 성분으로 바꾼 뒤 지각에 덜 중요한 고차 성분을 버립니다. 항 3개만 남겨도 원형이 대체로 유지된다는 사실이 손실 압축이 성립하는 근거입니다.',
    preset: { wave: 'saw', N: 3 },
    presetLabel: '톱니파 3항 근사',
  },
  {
    angle: 'Case 3',
    title: '기브스 현상',
    body: '불연속점 근처의 물결침은 N을 아무리 키워도 약 9% 수준으로 수렴할 뿐 사라지지 않습니다. 점별 수렴과 균등 수렴의 차이를 보여주는 고전적 사례입니다.',
    preset: { wave: 'square', N: 40 },
    presetLabel: 'N=40에서 overshoot 확인',
  },
]
