// 개발용 예시: 괄호 짝 검사(stack, vars, text). states[k] 는 프레임 k개를 적용한 뒤의 이름별 값이다.

function bracketStates() {
  const s = '([]{()}[)'
  const pair = { ')': '(', ']': '[', '}': '{' }
  const st = []
  const states = []
  const snap = (i, msg) => states.push({ st: st.slice(), i, ch: i === null ? null : s[i], depth: st.length, msg, chars: [...s].map((c) => c.charCodeAt(0)) })
  snap(null, 'start')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (pair[c]) {
      if (st[st.length - 1] !== pair[c]) { snap(i, `mismatch at ${i}`); break }
      st.pop()
      snap(i, `pop for ${c}`)
    } else {
      st.push(c)
      snap(i, `push ${c}`)
    }
  }
  return states
}

export default [
  {
    id: 'bracket-stack',
    title: '괄호 짝 검사 (stack)',
    scene: [
      { kit: 'array', ref: 'chars', opts: { title: 'input', chars: true, marks: [{ tag: 'active', at: 'i' }], pointers: [{ name: 'i', at: 'i' }] } },
      { kit: 'stack', ref: 'st', opts: { title: 'stack', area: 'side' } },
      { kit: 'vars', ref: ['i', 'ch', 'depth'], opts: { title: 'state' } },
      { kit: 'text', ref: 'msg', opts: {} },
    ],
    states: bracketStates(),
  },
]
