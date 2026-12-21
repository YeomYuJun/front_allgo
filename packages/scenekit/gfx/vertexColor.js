// 정점 색 계산. sRGB(0..1) 색 목록을 렌더러가 쓰는 선형 색으로 바꾼다. three 의 SRGBToLinear 와 같은 식이다.

/* sRGB 성분 하나(0..1)를 선형 값으로 */
export function srgbToLinear(c) {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4)
}

/* sRGB 색 목록(r, g, b 반복)을 선형 색 Float32Array 로. gains 가 있으면 색마다(3개마다) 그 배수를 곱한다 */
export function linearRgb(list, gains = null) {
  const out = new Float32Array(list.length)
  // 한 도형의 정점은 같은 색이 이어지므로 바로 앞 색과 같으면 계산한 값을 다시 쓴다
  let r = NaN, g = NaN, b = NaN, lr = 0, lg = 0, lb = 0
  for (let i = 0; i + 2 < list.length; i += 3) {
    if (list[i] !== r || list[i + 1] !== g || list[i + 2] !== b) {
      r = list[i]; g = list[i + 1]; b = list[i + 2]
      lr = srgbToLinear(r); lg = srgbToLinear(g); lb = srgbToLinear(b)
    }
    const k = gains ? gains[i / 3] : 1
    out[i] = lr * k; out[i + 1] = lg * k; out[i + 2] = lb * k
  }
  return out
}
