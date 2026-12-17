// 홈(Landing)과 내비가 함께 읽는 상태. 홈은 주소 하나(/)이고 화면은 #motion 과 #home 이다.
import { reactive } from 'vue'

export const homeNav = reactive({
  view: '', // 지금 보이는 홈의 화면. motion 이나 home
  deep: false, // home 에서 목록을 지나 내려갔는가. 내비를 숨긴다
  lab: 1, // 지금 고른 실험의 번호. 1~16
  y: undefined, // home 을 떠날 때의 스크롤 위치
  viaLink: false, // 목록 링크로 돌아오는 중인가. 목록의 처음보다 위로는 가지 않는다
})

/* 홈의 목록으로 가는 주소. i 는 골라 둘 실험의 번호, y 는 스크롤 위치(없으면 목록의 처음) */
export const toList = (i, y) => ({ path: '/', hash: '#home', state: { at: 'list', lab: i || 1, y } })
export const toHow = () => ({ path: '/', hash: '#home', state: { at: 'how' } })
export const toTop = () => ({ path: '/', hash: '#home', state: { at: 'top' } })
export const toMotion = (i) => ({ path: '/', hash: '#motion', state: { at: 'scene', lab: i } })
