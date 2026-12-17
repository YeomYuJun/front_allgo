// w x h 들판. h 를 주지 않으면 정사각형이다
export function spawn(w, h = w) {
  return [Math.random() * w, Math.random() * h]
}

export function outOfBounds(x, y, w, h = w) {
  return x < 0 || x > w || y < 0 || y > h
}
