// Cellular Automata 응용 카드. preset은 CellularAutomata.vue의 applyPreset이 해석한다.
export default [
  {
    angle: 'Case 1',
    title: '확산 현상의 모델',
    body: '산불, 전염병, 소문은 모두 이웃의 상태가 다음 상태를 정하는 식으로 전체에 퍼집니다. Seeds 규칙(B2/S∅)은 폭발적으로 퍼지는 전형적인 모습을 보여줍니다.',
    preset: { rule: 'seeds', pattern: 'random' },
    presetLabel: 'Seeds 확산 보기',
  },
  {
    angle: 'Case 2',
    title: '절차적 맵 생성',
    body: '로그라이크 게임의 동굴 맵은 무작위 노이즈에 CA 스무딩을 몇 세대 적용해 만듭니다. B/S 규칙에서 비트 몇 개만 달라도 질감이 전혀 달라집니다. Day&Night 규칙이 그 예입니다.',
    preset: { rule: 'daynight', pattern: 'random' },
    presetLabel: 'Day&Night 질감 보기',
  },
  {
    angle: 'Case 3',
    title: '단순 규칙과 보편 계산',
    body: '생명 게임은 글라이더로 신호를 보내고 충돌로 논리 게이트를 만들 수 있어 튜링 완전합니다. 이웃만 보는 단순한 규칙으로도 컴퓨터가 할 수 있는 계산을 모두 할 수 있습니다.',
    preset: { rule: 'life', pattern: 'glider' },
    presetLabel: '글라이더 보기',
  },
]
