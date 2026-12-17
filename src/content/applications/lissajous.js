// Lissajous 응용 카드. preset은 Lissajous.vue의 applyPreset이 해석한다 (deltaDeg는 도 단위).
export default [
  {
    angle: 'Case 1',
    title: '음정과 주파수비',
    body: '완전5도는 3:2, 완전4도는 4:3입니다. 협화음으로 들리는 화음은 이렇게 간단한 정수비입니다. 리사주 곡선의 잎 개수는 이 주파수비를 따릅니다.',
    preset: { a: 3, b: 2, deltaDeg: 90, sound: true },
    presetLabel: '완전5도(3:2) 듣기',
  },
  {
    angle: 'Case 2',
    title: '오실로스코프 XY 모드',
    body: '주파수와 진폭이 같은 두 신호를 X·Y축에 넣으면 위상차 0°는 직선, 90°는 원, 그 사이는 타원으로 나타납니다. 아날로그 계측에서 위상 지연을 읽던 방법이고, 오디오 위상 미터도 원리가 같습니다.',
    preset: { a: 1, b: 1, deltaDeg: 90, phaseAnim: true },
    presetLabel: '1:1 위상 스윕 보기',
  },
  {
    angle: 'Case 3',
    title: '닫히는 궤도와 닫히지 않는 궤도',
    body: 'a:b가 유리수이면 곡선은 언젠가 제자리로 돌아와 닫힙니다. 비가 복잡할수록 닫히기까지 오래 걸려 사각형을 더 촘촘하게 채우고, 무리수이면 끝내 닫히지 않습니다.',
    preset: { a: 9, b: 7, deltaDeg: 30 },
    presetLabel: '9:7 촘촘한 궤도 보기',
  },
]
