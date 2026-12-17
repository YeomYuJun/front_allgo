// 경로가 바뀔 때 앞 화면이 빠지고 새 화면이 들어온 시점을 알린다. 스크롤 위치를 그 뒤에 정하려고 쓴다.
let entered = Promise.resolve(), done = () => {}

/* 화면 바꾸기를 시작한다 */
export function startPageSwap() {
  done()
  entered = new Promise((ok) => { done = ok })
}

/* 새 화면이 문서에 들어왔다 */
export function endPageSwap() { done() }

export function pageEntered() { return entered }
