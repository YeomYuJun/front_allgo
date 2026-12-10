// 3차원 장면의 배치와 좌표 변환. three 와 DOM 에 기대지 않는 순수 함수만 둔다.
// 행렬은 열 우선 16칸 배열이다(three 의 Matrix4.elements, DOMMatrix 의 16칸 초기값과 같은 순서).

export function clamp01(t) { return Math.max(0, Math.min(1, t)) }

// 층 사이 간격(층 한 변에 대한 비율). explode 0 이면 MIN, 1 이면 MAX
export const GAP_MIN = 0.03
export const GAP_MAX = 0.34
// 초점 층보다 카메라 쪽에 있는 층과 뒤에 있는 층의 불투명도
export const FRONT_OPACITY = 0.035
export const BACK_OPACITY = 0.62

/*
 * 층 n 개를 깊이(z) 방향으로 쌓는 배치. 층은 모두 화면을 향한 같은 크기의 평면이고 0번 층이 가장 뒤다.
 * size: 층 한 변의 길이(장면 단위), explode: 0..1 벌림 정도, focus: 초점 층 번호(없으면 null).
 * 가장 앞 층의 자리는 벌림 정도와 무관하게 같다(벌리지 않은 묶음이 z = 0 에 가운데를 둘 때의 앞면).
 * 벌리면 뒤 층들이 뒤로 물러나므로 앞 층이 카메라 쪽으로 튀어나오지 않는다.
 * 반환: [{ position: [x, y, z], opacity }]. 초점 층은 불투명, 초점보다 앞(카메라 쪽)의 층은 흐리게 한다.
 */
export function stackLayout(n, { size = 1, explode = 0, focus = null } = {}) {
  const count = Math.max(0, Math.trunc(n) || 0)
  const gap = size * (GAP_MIN + (GAP_MAX - GAP_MIN) * clamp01(explode))
  const front = ((count - 1) / 2) * size * GAP_MIN
  const f = Number.isInteger(focus) && focus >= 0 && focus < count ? focus : null
  return Array.from({ length: count }, (_, i) => ({
    position: [0, 0, front - (count - 1 - i) * gap],
    opacity: f === null || i === f ? 1 : i > f ? FRONT_OPACITY : BACK_OPACITY,
  }))
}

/* 평면의 uv(왼쪽 아래가 0,0)를 그 평면에 붙인 W x H 캔버스의 픽셀 좌표(왼쪽 위가 0,0)로 */
export function uvToPx(u, v, W, H) { return [u * W, (1 - v) * H] }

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

/* 지수 감쇠 보간. dt 초 동안 현재 값이 목표에 다가간 뒤의 값(rate 가 클수록 빠르다) */
export function approach(current, target, dt, rate = 10) {
  return target + (current - target) * Math.exp(-rate * Math.max(0, dt))
}
