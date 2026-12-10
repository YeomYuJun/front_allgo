// 정점 색 계산. sRGB(0..1) 색 목록을 렌더러가 쓰는 선형 색으로 바꾼다. three 의 SRGBToLinear 와 같은 식이다.

/* sRGB 성분 하나(0..1)를 선형 값으로 */
export function srgbToLinear(c) {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4)
}

/* sRGB 색 목록(r, g, b 반복)을 선형 색 Float32Array 로. gains 가 있으면 색마다(3개마다) 그 배수를 곱한다 */
export function linearRgb(list, gains = null) {
  const out = new Float32Array(list.length)
  for (let i = 0; i < list.length; i++) out[i] = srgbToLinear(list[i]) * (gains ? gains[Math.floor(i / 3)] : 1)
  return out
}
