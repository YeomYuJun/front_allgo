// Double Pendulum 응용 사례. preset 은 DoublePendulum.vue 의 applyPreset 이 해석한다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 관련된 값을 모두 적는다.
export default [
  {
    title: '일기예보의 예측 한계',
    body: '대기는 카오스계입니다. 관측 오차가 아무리 작아도 지수적으로 커져서 일정 시간이 지나면 예측이 실제와 무관해집니다. 그래서 수치예보의 유효 기간은 약 2주로 제한됩니다.',
    preset: { theta1Deg: 120, theta2Deg: -10, gravity: 1, armRatio: 1, damping: 0, speed: 30, twin: true, trail: true },
    presetLabel: '고에너지 카오스 보기',
  },
  {
    title: '물리 엔진의 수치 적분',
    body: '게임 물리는 강성이 큰 계를 큰 타임스텝으로 적분할 때 불안정해집니다. 중력을 키워 진동을 빠르게 만들면 수치 적분이 어려워지는 조건을 재현할 수 있습니다.',
    preset: { theta1Deg: 150, theta2Deg: 0, gravity: 2.6, armRatio: 0.5, damping: 0, speed: 30, twin: true, trail: true },
    presetLabel: '고강성 빠른 진동 보기',
  },
  {
    title: '초기 조건 민감성',
    body: '약 0.7° 차이로 시작한 두 진자는 처음에는 겹쳐 보이지만 시간이 지나면 완전히 갈라집니다. 갈라지는 속도를 나타내는 값이 리아푸노프 지수이고, 이 값이 양수이면 카오스로 봅니다.',
    preset: { theta1Deg: 179, theta2Deg: 0, gravity: 1.2, armRatio: 1, damping: 0, speed: 30, twin: true, trail: true },
    presetLabel: '179° 쌍둥이 진자 보기',
  },
]
