// 3차원 장면의 좌표 변환(살아 있는 DOM 의 호모그래피). three 와 DOM 에 기대지 않는 순수 함수만 둔다.
// 행렬은 열 우선 16칸 배열이다(three 의 Matrix4.elements, DOMMatrix 의 16칸 초기값과 같은 순서).

/* 열 우선 4x4 행렬의 곱 a * b */
export function multiply(a, b) {
  const out = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]
      out[c * 4 + r] = s
    }
  }
  return out
}

/* 행렬 m 으로 점 (x, y, 0, 1) 을 옮기고 w 로 나눈 [x, y]. w 가 0 이하면(카메라 뒤) null */
export function projectPoint(m, x, y) {
  const w = m[3] * x + m[7] * y + m[15]
  if (!(w > 0)) return null
  return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w]
}

/*
 * 평면 메시에 붙인 DOM 요소의 좌표를 캔버스 CSS 픽셀 좌표로 옮기는 행렬(HTML-in-Canvas 의 canvasTransform).
 * 요소 좌표는 요소 왼쪽 위가 원점인 CSS 픽셀, 결과는 캔버스 왼쪽 위가 원점인 CSS 픽셀이다.
 * mvp: 투영 * 뷰 * 모델(평면 메시의 월드 행렬), planeW/planeH: 평면 크기(장면 단위),
 * elW/elH: 요소 크기(CSS 픽셀), canvasW/canvasH: 캔버스 크기(CSS 픽셀).
 * z 행은 (0, 0, 1, 0) 으로 둔다. 요소는 z = 0 평면에 있으므로 결과의 z 도 0 이고 행렬은 역행렬을 가진다.
 */
export function elementToCanvasMatrix({ mvp, planeW, planeH, elW, elH, canvasW, canvasH }) {
  const sx = planeW / elW, sy = planeH / elH
  // 요소 픽셀 -> 평면 좌표: X = x * sx - planeW / 2, Y = planeH / 2 - y * sy
  const toPlane = [sx, 0, 0, 0, 0, -sy, 0, 0, 0, 0, 1, 0, -planeW / 2, planeH / 2, 0, 1]
  // 클립 좌표 -> 캔버스 픽셀(w 는 그대로 둬 나눗셈을 브라우저가 한다)
  const toCanvas = [canvasW / 2, 0, 0, 0, 0, -canvasH / 2, 0, 0, 0, 0, 0, 0, canvasW / 2, canvasH / 2, 0, 1]
  const m = multiply(toCanvas, multiply(mvp, toPlane))
  m[2] = 0; m[6] = 0; m[10] = 1; m[14] = 0
  return m
}

/* 요소의 네 모서리가 모두 카메라 앞에 있는지. 하나라도 뒤면 히트 테스트에 쓸 수 없다 */
export function isProjectable(m, elW, elH) {
  return [[0, 0], [elW, 0], [0, elH], [elW, elH]].every(([x, y]) => projectPoint(m, x, y) !== null)
}
