// Fractal 응용 카드. preset은 Fractal.vue의 applyPreset이 해석한다 (view는 lab.setView로 전달).
export default [
  {
    angle: 'Case 1',
    title: '해안선 길이 문제',
    body: '해안선은 자를 짧게 잡을수록 측정 길이가 늘어납니다. 확대할수록 새로운 굴곡이 계속 나타나는 프랙탈 구조이기 때문입니다. 만델브로 집합의 경계에서도 같은 성질을 볼 수 있습니다.',
    preset: { type: 'mandelbrot', maxIter: 500, view: { cx: -0.7435, cy: 0.1314, span: 0.005 } },
    presetLabel: '경계 확대하기',
  },
  {
    angle: 'Case 2',
    title: '절차적 생성',
    body: '게임의 지형, 구름, 행성 텍스처는 직접 그리는 대신 수식으로 만들기도 합니다. 짧은 식을 반복하기만 해도 복잡한 모양이 나온다는 점이 프랙탈과 같습니다.',
    preset: { type: 'burningship', scheme: 'fire', maxIter: 300, view: { cx: -1.755, cy: -0.03, span: 0.1 } },
    presetLabel: 'Burning Ship 보기',
  },
  {
    angle: 'Case 3',
    title: '만델브로와 줄리아의 대응',
    body: '복소평면의 점 c마다 줄리아 집합이 하나씩 있습니다. c가 만델브로 집합 안이면 그 줄리아 집합은 이어져 있고, 밖이면 먼지처럼 흩어집니다.',
    preset: { type: 'julia', jRe: -0.8, jIm: 0.156, scheme: 'ice', maxIter: 300 },
    presetLabel: 'c = −0.8+0.156i 줄리아',
  },
]
