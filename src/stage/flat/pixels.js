// 배율이 정수가 아니면 요소의 크기가 화소와 딱 맞지 않는다. 브라우저가 실제로 쓰는 화소 수를 받아 캔버스의 크기로 쓴다.
export function createPixels() {
  let got = null
  const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([e]) => {
    const b = e.devicePixelContentBoxSize?.[0]
    got = b ? [b.inlineSize, b.blockSize] : null
  })
  return {
    // 이 크기를 알려 주지 않는 브라우저는 배율로 계산한다
    watch(el) { try { watcher?.observe(el, { box: 'device-pixel-content-box' }) } catch { got = null } },
    /* 크기가 w x h(CSS px)인 요소의 화소 수 */
    of(w, h, d) {
      const want = [Math.round(w * d), Math.round(h * d)]
      return got && got.every((v, i) => Math.abs(v - want[i]) < 2) ? got : want
    },
    stop() { watcher?.disconnect() },
  }
}
