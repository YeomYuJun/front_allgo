// Fourier Series 응용 사례. preset 은 Fourier.vue 의 applyPreset 이 해석한다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 관련된 값을 모두 적는다.
export default [
  {
    title: '노이즈 캔슬링과 이퀄라이저',
    body: '소리는 사인파의 합으로 나타낼 수 있습니다. 노이즈 캔슬링은 소음과 위상이 반대인 소리를 더해 소음을 줄이고, 이퀄라이저는 주파수 대역마다 크기를 조절합니다.',
    preset: { wave: 'square', N: 8, speed: 1, epicyclesOn: true, targetOn: true },
    presetLabel: '사각파 8항 분해 보기',
  },
  {
    title: '손실 압축의 원리',
    body: 'JPEG와 MP3는 신호를 주파수 성분으로 바꾼 뒤, 사람이 잘 느끼지 못하는 성분을 거칠게 저장하거나 버립니다. 항 3개만 남겨도 파형이 대체로 유지되는 데서 그 원리를 볼 수 있습니다.',
    preset: { wave: 'saw', N: 3, speed: 1, epicyclesOn: true, targetOn: true },
    presetLabel: '톱니파 3항 근사 보기',
  },
  {
    title: '깁스 현상',
    body: '값이 갑자기 뛰는 곳 근처의 출렁임은 N을 아무리 키워도 사라지지 않고, 뛰는 폭의 약 9%만큼 남습니다. 점별 수렴과 균등 수렴의 차이를 보여주는 고전적인 예입니다.',
    preset: { wave: 'square', N: 40, speed: 1, epicyclesOn: true, targetOn: true },
    presetLabel: 'N=40 overshoot 보기',
  },
]
