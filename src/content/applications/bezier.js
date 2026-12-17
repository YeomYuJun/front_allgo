// Bézier 응용 사례. preset 은 Bezier.vue 의 applyPreset 이 해석한다. 제어점은 차수마다 정해 둔 자리로 돌아간다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 관련된 값을 모두 적는다.
export default [
  {
    title: '폰트 렌더링',
    body: '트루타입·오픈타입 폰트의 글리프 윤곽은 2차·3차 베지어 곡선을 이어 붙인 것입니다. 픽셀이 아니라 제어점 몇 개로 정의되기 때문에 어떤 크기로 확대해도 매끄럽습니다.',
    preset: { degree: 3, t: 0.5, animate: false, showPoly: true, showCast: true },
    presetLabel: '3차 곡선 보기',
  },
  {
    title: 'CSS 이징 함수',
    body: 'ease-in, ease-out 같은 CSS 이징은 cubic-bezier(x1, y1, x2, y2)로 나타냅니다. 제어점 두 개가 시간-진행 곡선의 모양, 곧 애니메이션의 가속감을 정합니다.',
    preset: { degree: 3, t: 0, animate: true, showPoly: true, showCast: false },
    presetLabel: '이징 곡선 재생',
  },
  {
    title: '드 카스텔조 작도',
    body: '베지어 곡선은 두 점 사이를 t : 1−t로 내분하는 선형보간을 재귀적으로 반복한 결과입니다. 보조선이 단계마다 줄어 한 점으로 모이는 과정에서 그 구조가 보입니다.',
    preset: { degree: 4, t: 0, animate: true, showPoly: true, showCast: true },
    presetLabel: '4차 작도 과정 보기',
  },
]
