// 기존 표기만 쓰는 IR 묶음. irCompat.spec.js 가 판독·생성 결과가 바뀌지 않았는지 고정할 때 쓴다
const v = (name, type, min, max, charset = null) => ({ name, type, min, max, charset })
const base = (vars, input, extra = {}) => ({
  schema: 'agm-ir/1',
  judge: { type: 'exact', floatAbs: null, floatRel: null, specialRule: null },
  vars,
  input,
  multiTest: null,
  structure: { kind: 'none', notes: '' },
  unmodeledConstraints: [],
  output: { summary: '', lines: '1', maxAbs: '1000' },
  ...extra,
})

export const COMPAT_IRS = {
  plain: base([v('N', 'int', 1, 100000), v('A', 'int', -1000, 1000)], [{ line: ['N'] }, { line: [{ array: 'A', len: 'N' }] }]),
  until: base(
    [v('N', 'int', 1, 50), v('T', 'int', 0, 100), v('P', 'int', 1, 'N')],
    [{ line: ['N'] }, { repeat: 'N', body: [{ line: ['T', { array: 'P', len: 'until(-1, N - 1)' }] }] }],
  ),
  bracket: base([v('n', 'int', 0, 30), v('x', 'int', -50, 50)], [{ line: ['n'] }, { line: [{ array: 'x', len: 'bracket(n)' }] }]),
  grid: base(
    [v('R', 'int', 1, 40), v('C', 'int', 1, 40), v('g', 'char', null, null, '.#')],
    [{ line: ['R', 'C'] }, { repeat: 'R', body: [{ line: [{ array: 'g', len: 'C' }] }] }],
    { structure: { kind: 'grid', notes: '' } },
  ),
  multi: base(
    [v('T', 'int', 1, 10), v('N', 'int', 1, 200), v('A', 'int', 1, 1000000000)],
    [{ line: ['T'] }, { line: ['N'] }, { line: [{ array: 'A', len: 'N' }] }],
    { multiTest: { countVar: 'T' }, output: { summary: '', lines: 'T', maxAbs: '1000' } },
  ),
  strings: base(
    [v('N', 'int', 1, 20), v('S', 'string', 1, 'N', 'a-z'), v('W', 'string', 1, 10, 'ab')],
    [{ line: ['N'] }, { line: ['S'] }, { line: ['W', 'W'] }],
  ),
  tree: base(
    [v('N', 'int', 2, 2000), v('u', 'int', 1, 'N'), v('w', 'int', 1, 'N')],
    [{ line: ['N'] }, { repeat: 'N - 1', body: [{ line: ['u', 'w'] }] }],
    { structure: { kind: 'tree', notes: '' } },
  ),
  graph: base(
    [v('N', 'int', 2, 300), v('M', 'int', 1, 2000), v('a', 'int', 1, 'N'), v('b', 'int', 1, 'N'), v('c', 'int', 1, 10000)],
    [{ line: ['N', 'M'] }, { repeat: 'M', body: [{ line: ['a', 'b', 'c'] }] }],
    { structure: { kind: 'connected_graph', notes: '' } },
  ),
  perm: base([v('N', 'int', 1, 500), v('P', 'int', 1, 'N')], [{ line: ['N'] }, { line: [{ array: 'P', len: 'N' }] }], { structure: { kind: 'permutation', notes: '' } }),
  reals: base([v('N', 'int', 1, 30), v('X', 'real', -10, 10), v('c', 'char', null, null, 'A-C')], [{ line: ['N'] }, { repeat: 'N', body: [{ line: ['X', 'c'] }] }]),
}

// 생성 조건: [시드, scale, opts]
export const COMPAT_RUNS = [
  ['s1', 0.0002, {}],
  ['s2', 0.001, {}],
  ['s3', 0.005, { shape: 'sorted' }],
  ['s4', 0.001, { shape: 'same' }],
  ['s5', 0.0002, { counts: 'max' }],
  ['s6', 0.001, { values: 'scaled' }],
]

/* 32비트 FNV-1a 해시(16진). 생성 결과를 짧게 비교한다 */
export function fnv(s) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}
