// log: 한 줄 글. 캔버스에 칸을 두지 않고 상태 줄(stat 의 log)로만 보인다

export default {
  type: 'log',
  weight: 0,
  main: false,
  draw: null,
  stat(st) { return st.text },
}
