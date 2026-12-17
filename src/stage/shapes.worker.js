// 홈의 그림 좌표를 작업 스레드에서 계산한다. 먼저 { N } 을 받고, 그다음부터 그림 이름을 받는다.
import { createShapes } from './shapes.js'

let shapes = null
onmessage = (e) => {
  if (e.data.N) { shapes = createShapes(e.data.N); return }
  const data = shapes[e.data.key]()
  postMessage({ key: e.data.key, data }, [data.buffer])
}
