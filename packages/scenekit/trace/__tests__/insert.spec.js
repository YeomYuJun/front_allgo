import { describe, it, expect } from 'vitest'
import { instrument, observeCode, checkPlacement } from '../insert.js'
import { createTracer } from '../runtime.js'
import { validateTrace } from '../schema.js'

const SOLUTION = [
  "const [n, k] = [3, 4];",
  "const w = [1, 2, 3], val = [10, 15, 40];",
  "const dp = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(0));",
  "for (let i = 1; i <= n; i++) {",
  "  for (let c = 0; c <= k; c++) {",
  "    dp[i][c] = dp[i - 1][c];",
  "    if (c >= w[i - 1]) dp[i][c] = Math.max(dp[i][c], dp[i - 1][c - w[i - 1]] + val[i - 1]);",
  "  }",
  "}",
  "out.push(dp[n][k]);",
].join('\n')

const PLAN = {
  insertions: [
    { afterLine: 3, call: "__t.view('dp', 'array2d', { rows: n + 1, cols: k + 1, fill: 0, title: 'dp[i][c]' })" },
    { afterLine: 7, call: "__t.set('dp', [i, c], dp[i][c])" },
  ],
  notes: [{ afterLine: 7, text: 'take or skip item i' }],
  verify: [{ id: 'dp', bind: 'dp' }],
}

const run = (code) => {
  const tracer = createTracer()
  const out = []
  new Function('__t', 'out', code)(tracer.__t, out)
  return { env: tracer.envelope(), out }
}

const one = (source, ins) => instrument(source, { insertions: [ins] }).violations.map((v) => v.code)

describe('tracer insert', () => {
  it('inserts calls after the given lines, appends verify, and runs on the runtime', () => {
    const res = instrument(SOLUTION, PLAN)
    expect(res.violations).toEqual([])
    expect(res.verifyTargets).toEqual(['dp'])
    const lines = res.code.split('\n')
    expect(lines[3]).toBe("__t.__l(3); __t.view('dp', 'array2d', { rows: n + 1, cols: k + 1, fill: 0, title: 'dp[i][c]' });")
    // 삽입한 줄을 빼면 풀이 코드와 같다
    expect(lines.filter((l) => !l.startsWith('__t.')).join('\n')).toBe(SOLUTION)

    const { env, out } = run(res.code)
    const plain = []
    new Function('out', SOLUTION)(plain)
    expect(out).toEqual(plain)
    expect(env.violation).toBeUndefined()
    expect(validateTrace(env)).toEqual([])
    expect(env.frames.length).toBe(15)
    expect(env.frames[0].line).toBe(7)
    expect(env.meta.verify).toEqual([{ id: 'dp', ok: true }])
    expect(env.meta.unverifiedViews).toEqual([])
  })

  it('rejects a call that is not a single __t method call', () => {
    expect(one(SOLUTION, { afterLine: 3, call: "console.log(dp)" })).toEqual(['BAD_CALL'])
    expect(one(SOLUTION, { afterLine: 3, call: "__t.set('dp', [0, 0], 1); __t.set('dp', [0, 1], 1)" })).toEqual(['BAD_CALL'])
    expect(one(SOLUTION, { afterLine: 3, call: "__t.__verify('dp', dp)" })).toEqual(['BAD_CALL'])
    expect(one(SOLUTION, { afterLine: 3, call: "__t['set']('dp', [0, 0], 1)" })).toEqual(['BAD_CALL'])
  })

  it('rejects arguments that call, assign or increment', () => {
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], f(1))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], Math.random())" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], a.push(1))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], a.slice(f(0)))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], a.map((x) => { x++; return x }))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], a.map(parseInt))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], Array.from({ length: c }, (_, r) => { return r }))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], Array.from(a, parseInt))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], Array.from(a, (x) => a.push(x)))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], t.get(1))" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], c = 1)" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i++, c], 1)" })).toEqual(['IMPURE_ARG'])
  })

  it('accepts a conditional expression whose three parts are pure', () => {
    const ok = instrument(SOLUTION, { ...PLAN, insertions: [PLAN.insertions[0], { afterLine: 7, call: "__t.set('dp', [i, c], c > 0 ? dp[i][c - 1] : dp[i][c])" }] })
    expect(ok.violations).toEqual([])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], f(i) ? 1 : 0)" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], i ? a.push(1) : 0)" })).toEqual(['IMPURE_ARG'])
    expect(one(SOLUTION, { afterLine: 7, call: "__t.set('dp', [i, c], i ? 0 : c++)" })).toEqual(['IMPURE_ARG'])
  })

  it('accepts calls that only read values', () => {
    for (const v of ['Math.max(1, 2)', 'String(c)', 'a.slice(1)', "a.join(' ')", 'Array.from(a)', 's.has(c)', 'a.map((x) => x[0])', 'a.map(function (x) { return x * 2 })',
      'Array.from({ length: c }, (_, r) => Array.from(a.slice(r * c, r * c + c)))']) {
      // dp 를 선언하지 않은 삽입 하나라서 UNKNOWN_VIEW 만 남는다
      expect(one(SOLUTION, { afterLine: 7, call: `__t.set('dp', [i, c], ${v})` })).toEqual(['UNKNOWN_VIEW'])
    }
  })

  it('accepts a line that opens a block', () => {
    const src = ['let x = 0;', 'for (let i = 0; i < 3; i++) {', '  if (i) {', '    x += i;', '  } else {', '    x--;', '  }', '}', 'function f(a) {', '  return a;', '}'].join('\n')
    const call = '__t.begin()'
    expect(one(src, { afterLine: 2, call })).toEqual([])
    expect(one(src, { afterLine: 3, call })).toEqual([])
    expect(one(src, { afterLine: 5, call })).toEqual([])
    expect(one(src, { afterLine: 9, call })).toEqual([])
  })

  it('rejects a line that does not end a statement directly inside a block', () => {
    const src = ['let x = 0;', 'if (x) { x = 1; }', 'if (x) {', '  x = 2;', '}', 'else { x = 3; }', 'const y = x +', '  1;'].join('\n')
    const call = '__t.begin()'
    expect(one(src, { afterLine: 1, call })).toEqual([])
    expect(one(src, { afterLine: 2, call })).toEqual([])
    expect(one(src, { afterLine: 4, call })).toEqual([])
    // '}' 다음 줄에 else 가 이어지는 줄, 여러 줄 식의 중간 줄
    expect(one(src, { afterLine: 5, call })).toEqual(['BAD_POSITION'])
    expect(one(src, { afterLine: 7, call })).toEqual(['BAD_POSITION'])
    // 한 줄 블록 안 문장 뒤에 같은 줄의 '}' 가 남고 if 문은 다음 줄 else 로 이어진다
    expect(one('if (x) { a(); }\nelse b();', { afterLine: 1, call })).toEqual(['BAD_POSITION'])
  })

  it('rejects a position after break, continue, return or throw in the same block', () => {
    const call = '__t.begin()'
    const loop = ['for (const x of xs) {', '  if (x < 0) {', '    n++;', '    continue;', '  }', '  if (x > 9) {', '    break;', '  }', '  sum += x;', '}'].join('\n')
    expect(one(loop, { afterLine: 4, call })).toEqual(['UNREACHABLE'])
    expect(one(loop, { afterLine: 7, call })).toEqual(['UNREACHABLE'])
    // break 앞 문장 뒤, break 를 품은 if 문 뒤, 블록을 여는 줄 뒤는 실행된다
    expect(one(loop, { afterLine: 3, call })).toEqual([])
    expect(one(loop, { afterLine: 5, call })).toEqual([])
    expect(one(loop, { afterLine: 8, call })).toEqual([])
    expect(one(loop, { afterLine: 6, call })).toEqual([])
    const fn = ['function f(a) {', '  if (!a) {', "    throw new Error('x');", '  }', '  return a;', '}'].join('\n')
    expect(one(fn, { afterLine: 3, call })).toEqual(['UNREACHABLE'])
    expect(one(fn, { afterLine: 5, call })).toEqual(['UNREACHABLE'])
    expect(one(fn, { afterLine: 4, call })).toEqual([])
    // switch 의 case 안에서 break 뒤
    const sw = ['switch (k) {', '  case 1:', '    a();', '    break;', '  default:', '    b();', '}'].join('\n')
    expect(one(sw, { afterLine: 4, call })).toEqual(['UNREACHABLE'])
    expect(one(sw, { afterLine: 3, call })).toEqual([])
  })

  it('rejects a line number outside the source', () => {
    expect(one(SOLUTION, { afterLine: 99, call: "__t.begin()" })).toEqual(['BAD_LINE'])
  })

  it('rejects source that does not parse', () => {
    expect(one('for (', { afterLine: 0, call: "__t.begin()" })).toEqual(['PARSE_ERROR'])
  })

  it('rejects a plan without an insertions array and malformed notes', () => {
    expect(instrument(SOLUTION, {}).violations.map((v) => v.code)).toEqual(['BAD_PLAN'])
    const res = instrument(SOLUTION, { insertions: [], notes: [{ afterLine: 99, text: 'x' }, { afterLine: 7, text: '' }] })
    expect(res.violations.map((v) => v.code)).toEqual(['BAD_NOTE', 'BAD_NOTE'])
    expect(res.code).toBeNull()
  })

  it('does not verify views bound to non top-level variables', () => {
    const res = instrument(SOLUTION, { insertions: [], verify: [{ id: 'row', bind: 'c' }] })
    expect(res.unbound).toEqual(['row'])
    expect(res.code).not.toContain('__verify')
  })
})

describe('static check before running', () => {
  const codes = (insertions, views = []) => instrument(SOLUTION, { insertions, views }).violations.map((v) => v.code)

  it('collects every violation in one pass', () => {
    const res = instrument(SOLUTION, {
      insertions: [
        { afterLine: 3, call: "__t.view('dp', 'array2d', { rows: n + 1, cols: k + 1, colour: 1 })" },
        { afterLine: 7, call: "__t.set('dp', [i, c])" },
        { afterLine: 7, call: "__t.mark('dp', [i, c], 'visited')" },
        { afterLine: 7, call: "__t.push('dp', 1)" },
        { afterLine: 7, call: "__t.set('row', 0, 1)" },
        { afterLine: 7, call: "__t.sync('dp')" },
      ],
      views: [{ id: 'dp', type: 'array1d' }, { id: 'best', type: 'scalars' }],
    })
    expect(res.code).toBeNull()
    expect(res.violations.map((v) => v.code)).toEqual(['BAD_SHAPE', 'VIEW_TYPE_MISMATCH', 'BAD_ARGS', 'BAD_TAG', 'BAD_VERB', 'UNKNOWN_VIEW', 'BAD_ARGS', 'VIEW_UNUSED'])
    expect(res.violations.find((v) => v.code === 'VIEW_UNUSED').view).toBe('best')
  })

  it('reports a planned view that only has its declaration', () => {
    expect(codes([{ afterLine: 3, call: "__t.view('dp', 'array2d', { rows: n + 1, cols: k + 1 })" }], [{ id: 'dp', type: 'array2d' }])).toEqual(['VIEW_UNUSED'])
  })

  it('reports a call in an earlier top-level statement than the declaration, including a loop body', () => {
    expect(codes([
      { afterLine: 6, call: "__t.set('w', 0, 1)" },
      { afterLine: 9, call: "__t.view('w', 'array1d', { size: 3 })" },
    ])).toEqual(['CALL_BEFORE_VIEW'])
    expect(codes([
      { afterLine: 3, call: "__t.set('w', 0, 1)" },
      { afterLine: 3, call: "__t.view('w', 'array1d', { size: 3 })" },
    ])).toEqual(['CALL_BEFORE_VIEW'])
    expect(codes([
      { afterLine: 3, call: "__t.view('w', 'array1d', { size: 3 })" },
      { afterLine: 6, call: "__t.set('w', 0, 1)" },
    ])).toEqual([])
  })

  it('does not judge calls whose view id is not a string literal', () => {
    expect(codes([{ afterLine: 7, call: "__t.set(name, 0, 1)" }], [{ id: 'dp', type: 'array1d' }])).toEqual([])
  })
})

describe('record placement', () => {
  // 1-4 입력 읽기, 5-12 반복문 안 갱신
  const SRC = [
    'const a = [];',
    'for (let i = 0; i < 3; i++) {',
    '  a.push(i);',
    '}',
    'const dp = new Array(3).fill(0);',
    'let best = 0;',
    'for (let i = 0; i < 3; i++) {',
    '  const v = a[i] + 1;',
    '  dp[i] = v;',
    '  if (dp[i] > best) {',
    '    best = dp[i];',
    '  }',
    '}',
    'console.log(best);',
  ].join('\n')
  const codesOf = (list) => list.map((v) => v.code)

  it('accepts a record after the statements that write its value, a branch close and a begin-end group', () => {
    const p = checkPlacement(SRC, { insertions: [
      { afterLine: 1, call: '__t.rec({ a })' },
      { afterLine: 9, call: '__t.rec({ dp })' },
      { afterLine: 12, call: '__t.begin()' },
      { afterLine: 12, call: '__t.rec({ i })' },
      { afterLine: 12, call: '__t.rec({ best })' },
      { afterLine: 12, call: '__t.end()' },
    ] }, { mode: 'kit', binds: ['dp', 'best'] })
    expect(p).toEqual({ warnings: [], violations: [] })
  })

  it('warns on a record after a loop and reports the unrecorded write inside it', () => {
    const plan = { insertions: [{ afterLine: 5, call: '__t.rec({ dp })' }, { afterLine: 13, call: '__t.rec({ dp })' }] }
    const p = checkPlacement(SRC, plan, { mode: 'kit', binds: ['dp'] })
    expect(codesOf(p.warnings)).toEqual(['REC_NOT_AT_WRITE'])
    expect(p.warnings[0]).toMatchObject({ afterLine: 13, name: 'dp', index: 1 })
    expect(p.violations).toEqual([
      expect.objectContaining({ code: 'REC_MISPLACED', index: 1, afterLine: 13, name: 'dp', writeLine: 9 }),
      expect.objectContaining({ code: 'WRITE_UNRECORDED', index: null, afterLine: null, name: 'dp', writeLine: 9 }),
    ])
    // bind 가 없으면 WRITE_UNRECORDED 는 보지 않는다
    expect(codesOf(checkPlacement(SRC, plan, { mode: 'kit' }).violations)).toEqual(['REC_MISPLACED'])
  })

  it('does not ask for a record of a write inside a helper function with parameters, and still asks inside a wrapper without parameters', () => {
    const UF = [
      'const parent = [0, 1, 2, 3];',
      'function find(x) {',
      '  while (parent[x] !== x) {',
      '    parent[x] = parent[parent[x]];',
      '    x = parent[x];',
      '  }',
      '  return x;',
      '}',
      'const edges = [[0, 1], [2, 3]];',
      'for (const [a, b] of edges) {',
      '  const ra = find(a);',
      '  const rb = find(b);',
      '  parent[ra] = rb;',
      '}',
      'console.log(parent.join(" "));',
    ].join('\n')
    const views = [{ id: 'parent', type: 'array1d', bind: 'parent' }]
    const ins = (lines) => ({ insertions: [{ afterLine: 1, call: "__t.view('parent', 'array1d')" }, { afterLine: 1, call: "__t.sync('parent', parent)" }, ...lines.map((l) => ({ afterLine: l, call: "__t.sync('parent', parent)" }))], views })
    // 합치는 줄(13) 뒤에만 기록: find 안의 경로 압축(4번 줄)은 위반이 아니다
    expect(checkPlacement(UF, ins([13])).violations).toEqual([])
    // 합치는 줄의 기록도 없으면 반복문 안의 쓰기(13번 줄)는 여전히 위반이다
    expect(checkPlacement(UF, ins([])).violations).toEqual([expect.objectContaining({ code: 'WRITE_UNRECORDED', name: 'parent', writeLine: 13 })])

    const WRAPPED = [
      'const dp = [0, 0, 0, 0];',
      'function main() {',
      '  for (let i = 1; i < 4; i++) {',
      '    dp[i] = dp[i - 1] + i;',
      '  }',
      '}',
      'main();',
      'console.log(dp[3]);',
    ].join('\n')
    const p = checkPlacement(WRAPPED, { insertions: [{ afterLine: 1, call: "__t.view('dp', 'array1d')" }, { afterLine: 1, call: "__t.sync('dp', dp)" }, { afterLine: 7, call: "__t.sync('dp', dp)" }], views: [{ id: 'dp', type: 'array1d', bind: 'dp' }] })
    expect(p.violations).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'WRITE_UNRECORDED', name: 'dp', writeLine: 4 })]))
  })

  it('still asks for a record inside a function with parameters that has a record of its own, or has no name', () => {
    const dpViews = [{ id: 'dp', type: 'array1d', bind: 'dp' }]
    const insDp = (lines) => ({ insertions: [{ afterLine: 1, call: "__t.view('dp', 'array1d')" }, { afterLine: 1, call: "__t.sync('dp', dp)" }, ...lines.map((l) => ({ afterLine: l, call: "__t.sync('dp', dp)" }))], views: dpViews })
    // 풀이를 감싼 solve(n): 본문에 기록(2번 줄 뒤)이 있으므로 보조 함수가 아니다. 4번 줄의 쓰기는 같은 반복문에서 기록이 없다
    const SOLVE = [
      'const dp = [0, 0, 0, 0];',
      'function solve(n) {',
      '  for (let i = 1; i < n; i++) {',
      '    dp[i] = dp[i - 1] + i;',
      '  }',
      '}',
      'solve(4);',
      'console.log(dp[3]);',
    ].join('\n')
    expect(checkPlacement(SOLVE, insDp([2])).violations).toEqual([expect.objectContaining({ code: 'WRITE_UNRECORDED', name: 'dp', writeLine: 4 })])
    // 이름 없는 콜백: 기록이 없어도 보조 함수로 보지 않는다
    const CALLBACK = [
      'const dp = [0, 0, 0, 0];',
      '[1, 2, 3].forEach((x) => {',
      '  for (let i = x; i < 4; i++) {',
      '    dp[i] = dp[i] + x;',
      '  }',
      '});',
      'console.log(dp[3]);',
    ].join('\n')
    expect(checkPlacement(CALLBACK, insDp([6])).violations).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'WRITE_UNRECORDED', name: 'dp', writeLine: 4 })]))
  })

  it('skips input reading before the first record and verbs calls covered by the view bind', () => {
    const p = checkPlacement(SRC, { insertions: [
      { afterLine: 5, call: "__t.view('dp', 'array1d', { size: 3 })" },
      { afterLine: 5, call: "__t.sync('dp', dp)" },
      { afterLine: 9, call: "__t.swap('dp', 0, i)" },
    ], views: [{ id: 'dp', type: 'array1d', bind: 'dp' }] })
    expect(p.violations).toEqual([])
  })

  it('comes back on instrument without blocking the code', () => {
    const res = instrument(SRC, { insertions: [
      { afterLine: 5, call: "__t.view('dp', 'array1d', { size: 3 })" },
      { afterLine: 5, call: "__t.sync('dp', dp)" },
      { afterLine: 13, call: "__t.sync('dp', dp)" },
    ], views: [{ id: 'dp', type: 'array1d', bind: 'dp' }] })
    expect(res.violations).toEqual([])
    expect(res.code).toBeTypeOf('string')
    expect(codesOf(res.placement.violations)).toEqual(['REC_MISPLACED', 'WRITE_UNRECORDED'])
    expect(instrument('for (', { insertions: [] }).placement).toEqual({ warnings: [], violations: [] })
  })
})

describe('observeCode', () => {
  it('appends one call that reads top-level variables only', () => {
    const code = observeCode('const a = [1, 2];\nlet { b, c: [d] } = { b: 1, c: [2] };\nfunction f() {}\nvar __x = 1;\n')
    const got = []
    new Function('__agmObserve', code)((pairs) => pairs.forEach(([n, get]) => got.push([n, get()])))
    expect(got).toEqual([['a', [1, 2]], ['b', 1], ['d', 2]])
    expect(observeCode('function f() {}')).toBeNull()
    expect(observeCode('for (')).toBeNull()
  })
})
