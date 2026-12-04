import { describe, it, expect } from 'vitest'
import { validate, generate, parseArrayLen, IrError, STRESS_LADDER } from '../irGen.js'
import { runFormatGate, checkIrSchema } from '../gates/formatGate.js'
import { runSolutionGate } from '../gates/solutionGate.js'

// 평가에서 게이트 A 로 끝난 입력 표기 형태마다, 그 문제의 예제를 새 문법으로 읽고 생성기가 조건을 지키는지 본다.

function baseIr(over) {
  return {
    schema: 'agm-ir/1',
    screen: { isProblem: true, interactive: false, missingContent: false, reason: '' },
    limits: { timeMs: 1000, memoryMb: 256 },
    judge: { type: 'exact', floatAbs: null, floatRel: null, specialRule: null },
    multiTest: null,
    structure: { kind: 'none', notes: '' },
    unmodeledConstraints: [],
    constraintCheck: null,
    restatement: '',
    ambiguities: [],
    difficulty: { tier: 'gold', confidence: 0.5 },
    tags: [],
    ...over,
  }
}

const seeds = (n) => Array.from({ length: n }, (_, i) => [`s${i}`, STRESS_LADDER[i % STRESS_LADDER.length]])

function fakeRun() {
  return async (lang, { code, stdin }) => {
    let out = ''
    const con = { log: (...a) => { out += a.join(' ') + '\n' } }
    const req = () => ({ readFileSync: () => stdin })
    try {
      new Function('require', 'module', 'console', code)(req, { exports: {} }, con)
      return { status: 'ok', stdout: out, stderr: '', error: null, timeMs: 1 }
    } catch (e) {
      return { status: 'error', stdout: out, stderr: '', error: { name: e.name, message: e.message }, timeMs: 1 }
    }
  }
}

describe('marker-ended line', () => {
  const ir = baseIr({
    vars: [
      { name: 'N', type: 'int', min: 1, max: 500, charset: null },
      { name: 'T', type: 'int', min: 1, max: 100000, charset: null },
      { name: 'P', type: 'int', min: 1, max: 'N', charset: null },
    ],
    input: [{ line: ['N'] }, { repeat: 'N', body: [{ line: ['T', { array: 'P', len: 'until(-1, N - 1)' }] }] }],
    output: { summary: '', lines: 'N', maxAbs: '50000000' },
  })
  const example = { input: '4\n5 -1\n3 1 -1\n2 1 -1\n4 2 3 -1', output: '5\n8\n7\n12' }

  it('parses the sample and passes gate A', () => {
    expect(checkIrSchema(ir)).toEqual([])
    expect(validate(ir, example.input).ok).toBe(true)
    expect(runFormatGate(ir, [example]).ok).toBe(true)
  })

  it('rejects a row without the marker or with too many values', () => {
    expect(validate(ir, '2\n10 1\n5 -1').error.message).toContain('line ended before -1')
    expect(validate(ir, '2\n10 1 2 -1\n5 -1').error.message).toContain('more than 1 values')
  })

  it('generates rows that end with the marker and keep values in range', () => {
    for (const [seed, scale] of seeds(30)) {
      const text = generate(ir, seed, scale)
      expect(validate(ir, text).ok).toBe(true)
      const lines = text.trim().split('\n')
      const n = Number(lines[0])
      for (const row of lines.slice(1)) {
        const t = row.split(' ').map(Number)
        expect(t.at(-1)).toBe(-1)
        expect(t.length - 2).toBeLessThanOrEqual(n - 1)
        for (const p of t.slice(1, -1)) expect(p >= 1 && p <= n).toBe(true)
      }
    }
  })

  it('reports len notations it cannot read in the schema check', () => {
    const at = (len) => checkIrSchema({ ...ir, input: [{ line: ['N'] }, { line: [{ array: 'P', len }] }] }).join(' ')
    expect(at('until(-1)')).toContain('must be until(marker, max)')
    expect(at('bracket()')).toContain('must be bracket(count)')
    expect(at('list(N)')).toContain('must be an expression, until(marker, max), bracket(count) or rest(max)')
    expect(at('until(-1, K)')).toContain('unknown variable K')
  })

  it('reads the notations case-insensitively and keeps a plain len as a space-separated array', () => {
    expect(parseArrayLen(' UNTIL( -1 ,N - 1 ) ')).toEqual({ kind: 'until', expr: 'N - 1', marker: '-1' })
    expect(parseArrayLen('Bracket(n)')).toEqual({ kind: 'bracket', expr: 'n', marker: null })
    expect(parseArrayLen('N * (N - 1) / 2')).toEqual({ kind: 'plain', expr: 'N * (N - 1) / 2', marker: null })
    const plain = { ...ir, input: [{ line: ['N'] }, { line: [{ array: 'P', len: 'N' }] }] }
    expect(checkIrSchema(plain)).toEqual([])
    expect(validate(plain, '3\n1 2 3').ok).toBe(true)
    expect(generate(plain, 'p', 0.001).trim().split('\n')[1]).toMatch(/^\d+( \d+)*$/)
  })
})

describe('bracket array token', () => {
  const ir = baseIr({
    vars: [
      { name: 'T', type: 'int', min: 1, max: 100, charset: null },
      { name: 'p', type: 'string', min: 1, max: 100000, charset: 'RD' },
      { name: 'n', type: 'int', min: 0, max: 100000, charset: null },
      { name: 'x', type: 'int', min: 1, max: 100, charset: null },
    ],
    input: [{ line: ['p'] }, { line: ['n'] }, { line: [{ array: 'x', len: 'bracket(n)' }] }],
    multiTest: { countVar: 'T' },
    unmodeledConstraints: ['p 길이의 합과 n 의 합이 각각 700000 이하'],
    constraintCheck: [
      'function check(input) {',
      "  var L = input.split('\\n').filter(function (s) { return s.trim().length })",
      '  var t = Number(L[0]), sp = 0, sn = 0',
      '  for (var i = 0; i < t; i++) { sp += L[1 + 3 * i].trim().length; sn += Number(L[2 + 3 * i]) }',
      '  return sp <= 700000 && sn <= 700000',
      '}',
    ].join('\n'),
    output: { summary: '', lines: 'T', maxAbs: '100' },
  })
  const example = { input: '3\nRD\n3\n[4,5,6]\nDDD\n2\n[7,9]\nR\n0\n[]', output: '[5,4]\nerror\n[]' }

  const SOLUTION = [
    "const lines = require('fs').readFileSync(0, 'utf8').split('\\n')",
    'const t = Number(lines[0])',
    'const out = []',
    'let li = 1',
    'for (let k = 0; k < t; k++) {',
    '  const p = lines[li].trim()',
    '  const n = Number(lines[li + 1])',
    '  const body = lines[li + 2].trim().slice(1, -1)',
    '  li += 3',
    "  const a = body === '' ? [] : body.split(',')",
    '  let lo = 0',
    '  let hi = n',
    '  let rev = false',
    '  let err = false',
    '  for (const c of p) {',
    "    if (c === 'R') {",
    '      rev = !rev',
    '    } else if (lo === hi) {',
    '      err = true',
    '      break',
    '    } else if (rev) {',
    '      hi--',
    '    } else {',
    '      lo++',
    '    }',
    '  }',
    '  if (err) {',
    "    out.push('error')",
    '  } else {',
    '    const r = a.slice(lo, hi)',
    '    if (rev) {',
    '      r.reverse()',
    '    }',
    "    out.push('[' + r.join(',') + ']')",
    '  }',
    '}',
    "console.log(out.join('\\n'))",
  ].join('\n')
  const BRUTE = [
    "const L = require('fs').readFileSync(0, 'utf8').split('\\n')",
    'const res = []',
    'for (let k = 0, li = 1; k < Number(L[0]); k++, li += 3) {',
    '  let a = JSON.parse(L[li + 2].trim())',
    '  let bad = false',
    "  for (const c of L[li].trim()) { if (c === 'R') a.reverse(); else if (!a.length) { bad = true; break } else a.shift() }",
    "  res.push(bad ? 'error' : JSON.stringify(a))",
    '}',
    "console.log(res.join('\\n'))",
  ].join('\n')

  it('parses the sample, including the empty list, and passes gate A', () => {
    const r = validate(ir, example.input)
    expect(r.ok).toBe(true)
    expect(runFormatGate(ir, [example]).ok).toBe(true)
    expect(validate(ir, '1\nR\n2\n[1,2,3]').error.message).toContain('expected 2 values, got 3')
    expect(validate(ir, '1\nR\n2\n1,2').error.message).toContain('is not a [a,b,...] list')
    expect(validate(ir, '1\nR\n1\n[101]').error.message).toContain('outside')
  })

  it('generates well-formed lists whose length is n', () => {
    for (const [seed, scale] of seeds(30)) {
      const text = generate(ir, seed, scale)
      expect(validate(ir, text).ok).toBe(true)
      const L = text.trim().split('\n')
      for (let i = 0; i < Number(L[0]); i++) {
        expect(L[3 + 3 * i]).toMatch(/^\[(\d+(,\d+)*)?\]$/)
        expect(JSON.parse(L[3 + 3 * i]).length).toBe(Number(L[2 + 3 * i]))
      }
    }
  })

  it('runs the random comparison with generated inputs instead of falling back to the examples', async () => {
    const r = await runSolutionGate({ ir, solution: { code: SOLUTION }, brute: { code: BRUTE }, examples: [example], run: fakeRun(), stressCount: 60 })
    expect(r.ok).toBe(true)
    expect(r.examplesOnly).toBe(false)
    expect(r.stats.constraint.passed).toBeGreaterThanOrEqual(30)
    expect(r.stats.stressExecuted).toBeGreaterThanOrEqual(30)
    expect(r.checks.map((c) => c.check)).toContain('stress')
  }, 60000)
})

describe('graph edge endpoints keep their own bounds', () => {
  const ir = baseIr({
    vars: [
      { name: 'N', type: 'int', min: 3, max: 100, charset: null },
      { name: 'M', type: 'int', min: 3, max: 100, charset: null },
      { name: 'X', type: 'int', min: 1, max: 'N', charset: null },
      { name: 'Y', type: 'int', min: 1, max: 'N - 1', charset: null },
      { name: 'K', type: 'int', min: 1, max: 2147483647, charset: null },
    ],
    input: [{ line: ['N'] }, { line: ['M'] }, { repeat: 'M', body: [{ line: ['X', 'Y', 'K'] }] }],
    structure: { kind: 'dag', notes: '' },
    output: { summary: '', lines: 'var', maxAbs: '2147483647' },
  })
  const example = { input: '5\n5\n3 1 2\n3 2 1\n4 3 2\n4 1 1\n5 4 1', output: '1 5\n2 2' }

  it('passes gate A with the sample and every generated dag stays acyclic and in range', () => {
    expect(runFormatGate(ir, [example]).ok).toBe(true)
    for (const [seed, scale] of [...seeds(30), ['big', 1]]) {
      for (const shape of ['random', 'sorted']) {
        const text = generate(ir, seed, scale, { shape })
        expect(validate(ir, text).ok).toBe(true)
        const L = text.trim().split('\n')
        const n = Number(L[0])
        const adj = Array.from({ length: n + 1 }, () => [])
        const indeg = new Array(n + 1).fill(0)
        for (const row of L.slice(2)) {
          const [x, y] = row.split(' ').map(Number)
          expect(y).toBeLessThan(n)
          adj[x].push(y)
          indeg[y]++
        }
        const q = []
        for (let i = 1; i <= n; i++) if (!indeg[i]) q.push(i)
        let seen = 0
        while (q.length) { const u = q.pop(); seen++; for (const v of adj[u]) if (--indeg[v] === 0) q.push(v) }
        expect(seen).toBe(n)
      }
    }
  })

  it('keeps bounds for tree and connected graph edges too', () => {
    for (const kind of ['tree', 'connected_graph']) {
      const g = baseIr({
        vars: [
          { name: 'N', type: 'int', min: 2, max: 50, charset: null },
          { name: 'M', type: 'int', min: 1, max: 'N * (N - 1) / 2', charset: null },
          { name: 'u', type: 'int', min: 1, max: 'N - 1', charset: null },
          { name: 'v', type: 'int', min: 2, max: 'N', charset: null },
        ],
        input: kind === 'tree'
          ? [{ line: ['N'] }, { repeat: 'N - 1', body: [{ line: ['u', 'v'] }] }]
          : [{ line: ['N', 'M'] }, { repeat: 'M', body: [{ line: ['u', 'v'] }] }],
        structure: { kind, notes: '' },
        output: { summary: '', lines: '1', maxAbs: '1' },
      })
      for (const [seed, scale] of [...seeds(20), ['big', 1]]) {
        for (const shape of ['random', 'sorted']) {
          const text = generate(g, seed, scale, { shape })
          expect(validate(g, text).ok).toBe(true)
        }
      }
    }
  })

  it('reports a conflict when a vertex fits neither endpoint', () => {
    const g = baseIr({
      vars: [
        { name: 'N', type: 'int', min: 3, max: 10, charset: null },
        { name: 'u', type: 'int', min: 1, max: 'N - 1', charset: null },
        { name: 'v', type: 'int', min: 1, max: 'N - 1', charset: null },
      ],
      input: [{ line: ['N'] }, { repeat: 'N - 1', body: [{ line: ['u', 'v'] }] }],
      structure: { kind: 'tree', notes: '' },
      output: { summary: '', lines: '1', maxAbs: '1' },
    })
    expect(() => generate(g, 'c', 1)).toThrow(IrError)
  })
})

describe('data-dependent output line count', () => {
  const ir = baseIr({
    vars: [
      { name: 'M', type: 'int', min: 1, max: 1000000, charset: null },
      { name: 'N', type: 'int', min: 'M', max: 1000000, charset: null },
    ],
    input: [{ line: ['M', 'N'] }],
    output: { summary: '', lines: 'var', maxAbs: '1000000' },
  })
  const example = { input: '10 20', output: '11\n13\n17\n19' }

  it('skips the line count check for var and still fails a wrong fixed count', () => {
    expect(runFormatGate(ir, [example]).ok).toBe(true)
    expect(runFormatGate({ ...ir, output: { ...ir.output, lines: 'N' } }, [example]).failed).toBe('outputLines')
  })
})
