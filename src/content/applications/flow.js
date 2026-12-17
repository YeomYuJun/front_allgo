// Perlin Flow 응용 카드. preset은 Flow.vue의 applyPreset이 해석한다.
export default [
  {
    title: '바람 지도와 해류 시각화',
    body: '기상 지도는 바람 벡터장 위에 입자 수천 개를 흘려 흐름을 보여줍니다. 이 페이지도 같은 기법입니다. 입자가 많고 노이즈가 완만할수록 실제 기류에 가깝게 보입니다.',
    preset: { scale: 0.8, count: 1200, speed: 60, trailsOn: true },
    presetLabel: '기류 보기(입자 1200)',
  },
  {
    title: '게임 VFX의 입자 연출',
    body: '연기·불꽃·군중의 움직임은 물리 시뮬레이션 없이 노이즈 장만으로도 만들 수 있습니다. 프레임당 비용이 입자 수에 비례해 모바일에서도 실시간으로 동작합니다.',
    preset: { scale: 2.6, count: 700, speed: 60, trailsOn: true },
    presetLabel: '난류 이펙트 보기',
  },
  {
    title: '그래디언트 노이즈의 성질',
    body: '백색소음과 달리 Perlin 노이즈는 미분 가능해 가까운 두 점의 방향이 갑자기 바뀌지 않습니다. Noise scale을 키우면 고주파 성분이 늘어 방향이 촘촘하게 바뀝니다.',
    preset: { scale: 4, count: 500, speed: 60, trailsOn: true },
    presetLabel: '고주파 장 보기',
  },
]
