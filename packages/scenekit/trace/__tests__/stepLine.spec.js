import { describe, it, expect } from 'vitest'
import { createStepLines } from '../stepLine.js'

const CODE = [
  'function walk(T, s, rev) {', // 1
  '  const res = new Array(s.length + 1).fill(0);', // 2
  '  for (let d = 1; d <= s.length; d++) res[d] = T.get(rev ? s.slice(-d) : s.slice(0, d)) || 0;', // 3
  '  return res;', // 4
  '}', // 5
  'const out = [];', // 6
  'for (let i = 0; i < t.length; i++) {', // 7
  '  const s = t[i];', // 8
  '  const n = s.length;', // 9
  '  const pa = walk(TA, s, false);', // 10
  '  const sb = walk(TB, s, true);', // 11
  '  let ans = 0;', // 12
  '  for (let k = 1; k < n; k++) {', // 13
  '    ans += pa[k] * sb[n - k];', // 14
  '  }', // 15
  '  out.push(String(ans));', // 16
  '}', // 17
].join('\n')

const INS = [
  { afterLine: 8, call: '__t.rec({ query: s })' },
  { afterLine: 11, call: '__t.rec({ pa })' },
  { afterLine: 11, call: '__t.rec({ sb })' },
  { afterLine: 12, call: '__t.rec({ ans })' },
  { afterLine: 14, call: '__t.rec({ ans, k })' },
  { afterLine: 15, call: '__t.rec({ total: ans })' },
  { afterLine: 16, call: "__t.set('outs', i, ans)" },
]

describe('createStepLines', () => {
  const lineOf = createStepLines(CODE, INS)

  it('shows the line that wrote the recorded value when two values are recorded at one place', () => {
    expect(lineOf(11, ['pa'])).toBe(10)
    expect(lineOf(11, ['sb'])).toBe(11)
  })

  it('keeps the line when the value was written on it', () => {
    expect(lineOf(8, ['query'])).toBe(8)
    expect(lineOf(12, ['ans'])).toBe(12)
    expect(lineOf(14, ['ans', 'k'])).toBe(14)
  })

  it('does not reach past the previous record point or into another function', () => {
    // 15번 줄 앞의 기록 자리는 14번 줄이고 그 뒤에 ans 를 쓴 줄이 없다
    expect(lineOf(15, ['total'])).toBe(15)
    // walk 안의 res 쓰기는 다른 함수다
    expect(createStepLines(CODE, [{ afterLine: 11, call: '__t.rec({ res: sb })' }])(11, ['res'])).toBe(11)
  })

  it('shows the branch head when the value was written in one of two branches', () => {
    const code = [
      'for (let i = 1; i <= n; i++) {', // 1
      '  if (top > 0) {', // 2
      '    ans[i - 1] = st[top - 1];', // 3
      '  } else {', // 4
      '    ans[i - 1] = 0;', // 5
      '  }', // 6
      '  st[top++] = i;', // 7
      '}', // 8
    ].join('\n')
    const ins = [{ afterLine: 6, call: '__t.rec({ ans })' }, { afterLine: 3, call: '__t.rec({ hit: ans[i - 1] })' }]
    const lineOf = createStepLines(code, ins)
    expect(lineOf(6, ['ans'])).toBe(2)
    // 같은 갈래 안의 기록은 그 갈래의 쓰기 줄이다
    expect(lineOf(3, ['hit'])).toBe(3)
  })

  it('reads verb calls by view id and falls back to the line', () => {
    expect(lineOf(16, ['outs'])).toBe(16)
    expect(lineOf(99, ['x'])).toBe(99)
    expect(createStepLines('this is not code', INS)(11, ['pa'])).toBe(11)
  })
})
