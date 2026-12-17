// 움직임 시간(초). 스크립트는 TIME 을 읽고 CSS 는 --t-<이름> 변수로 읽는다.
// fade 화면이 바뀔 때 글이 빠지고 들어옴, move 무대가 자리와 크기를 바꿈, morph 점이 새 그림으로 옮겨 감,
// line 글이 가려진 틈에서 올라옴, scroll 버튼으로 화면 안을 이동함
export const TIME = { fade: 0.14, move: 0.6, morph: 0.8, line: 0.45, scroll: 0.6 }

export function applyMotionTime() {
  for (const k in TIME) document.documentElement.style.setProperty(`--t-${k}`, `${TIME[k]}s`)
}
