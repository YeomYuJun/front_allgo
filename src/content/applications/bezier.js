// Bezier 응용 카드. preset은 Bezier.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '폰트 렌더링',
    body: '트루타입·오픈타입 폰트의 글리프 윤곽은 2차·3차 베지어 곡선을 이어 붙인 것입니다. 픽셀이 아니라 소수의 제어점으로 정의되기 때문에 어떤 크기로 확대해도 매끄럽습니다.',
    preset: { degree: 3, showPoly: true, animate: false, t: 0.5 },
    presetLabel: '3차 곡선(폰트 표준) 보기',
  },
  {
    angle: 'Case 2',
    title: 'CSS 이징 함수',
    body: 'ease-in, ease-out 같은 CSS 이징은 모두 cubic-bezier(x1, y1, x2, y2)입니다. 제어점 두 개가 시간-진행 곡선의 형태, 곧 애니메이션의 가속감을 결정합니다.',
    preset: { degree: 3, animate: true, showCast: false },
    presetLabel: '이징 곡선 재생',
  },
  {
    angle: 'Case 3',
    title: '드 카스텔조 작도',
    body: '베지어 곡선은 두 점 사이를 t : 1−t로 내분하는 선형보간을 재귀적으로 반복한 결과입니다. 보조선이 단계별로 줄어들며 한 점으로 수렴하는 과정이 그 구조를 보여줍니다.',
    preset: { degree: 4, animate: true, showCast: true, showPoly: true },
    presetLabel: '4차 작도 과정 보기',
  },
]
