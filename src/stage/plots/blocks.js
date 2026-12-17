// 높이와 밝기가 바뀌는 기둥들. 기둥마다 점 수와 점의 자리가 정해져 있어 하나가 바뀌어도 다른 점은 움직이지 않는다.
export const HIDDEN = -0.05 // 보이지 않는 점의 밝기

/* 정사각형을 고르게 채우는 j 번째 자리(0~1). 줄을 맞추지 않아 화면의 화소와 겹쳐 생기는 무늬가 없다 */
export const scatter = (j) => [(0.5 + j * 0.7548776662466927) % 1, (0.5 + j * 0.5698402909980532) % 1]

/*
 * list 는 기둥의 바닥 [x0, x1, z0, z1], base 는 바닥의 높이, tall 은 가장 높은 기둥의 높이, share 는 윗면이 쓰는 점의 비율이다.
 * set(i, 높이, 윗면 밝기, 앞면 밝기) 는 값이 바뀐 기둥만 다시 쓰고, 바뀌었으면 true 를 돌려준다.
 */
export function createBlocks(N, list, { base = 0, tall, share }) {
  const each = Math.floor(N / list.length), top = Math.round(each * share)
  const data = new Float32Array(N * 5), was = []
  for (let j = 0; j < N; j++) data[j * 5 + 3] = HIDDEN

  // 앞면의 점은 줄을 맞춰 높이를 정해 두고, 기둥보다 높은 점만 숨긴다. 그래서 높이가 달라도 밀도가 같다
  const front = each - top
  list.forEach(([x0, x1, z0, z1], i) => {
    const wide = Math.max(1, Math.round(Math.sqrt(front * (x1 - x0) / tall))), lines = Math.ceil(front / wide)
    for (let j = 0, o = i * each * 5; j < each; j++, o += 5) {
      const k = j - top, [a, b] = k < 0 ? scatter(j) : [(k % wide + 0.5) / wide, (Math.floor(k / wide) + 0.5) / lines]
      data[o] = x0 + (x1 - x0) * a
      data[o + 1] = base + (j < top ? 0 : tall * b)
      data[o + 2] = j < top ? z0 + (z1 - z0) * b : z1
    }
  })

  return {
    data,
    set(i, h, v, side) {
      const sig = `${h.toFixed(4)} ${v.toFixed(3)} ${side.toFixed(3)}`
      if (was[i] === sig) return false
      was[i] = sig
      const big = v > 0.15 ? 0 : -1 // 켜진 기둥은 점을 크게 그린다
      for (let j = 0, o = i * each * 5; j < each; j++, o += 5) {
        if (j < top) { data[o + 1] = base + h; data[o + 3] = v }
        else { const y = data[o + 1] - base; data[o + 3] = y <= h ? side * (0.7 + 0.3 * y / h) : HIDDEN }
        data[o + 4] = big
      }
      return true
    },
  }
}
