import { describe, it, expect } from 'vitest'
import { validate, generate, countVars, fitsScale, evalExpr, IrError, STRESS_LADDER } from '../irGen.js'

const tree = {
  vars: [
    { name: 'N', type: 'int', min: 2, max: 100000 },
    { name: 'u', type: 'int', min: 1, max: 'N' },
    { name: 'v', type: 'int', min: 1, max: 'N' },
    { name: 'w', type: 'int', min: 1, max: '1000000000000000000' },
  ],
  input: [{ line: ['N'] }, { repeat: 'N-1', body: [{ line: ['u', 'v', 'w'] }] }],
  structure: { kind: 'tree' },
}

function isTree(text) {
  const lines = text.trim().split('\n')
  const n = Number(lines[0])
  const parent = Array.from({ length: n + 1 }, (_, i) => i)
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])))
  for (const l of lines.slice(1)) {
    const [a, b] = l.split(' ').map(Number)
    if (find(a) === find(b)) return false
    parent[find(a)] = find(b)
  }
  return lines.length - 1 === n - 1
}

describe('irGen', () => {
  it('evaluates bound expressions with BigInt', () => {
    expect(evalExpr('N*(N-1)/2', { N: 5n })).toBe(10n)
    expect(evalExpr('1e18', {})).toBe(10n ** 18n)
    expect(() => evalExpr('N+', { N: 1n })).toThrow(IrError)
  })

  it('treats repeat counts and lengths as count variables', () => {
    expect([...countVars(tree)]).toEqual(['N'])
  })

  it('accepts a valid example and reports the line of a range error', () => {
    expect(validate(tree, '3\n1 2 5\n2 3 1000000000000000000\n').ok).toBe(true)
    const r = validate(tree, '3\n1 2 5\n2 4 1\n')
    expect(r.ok).toBe(false)
    expect(r.error.line).toBe(3)
    expect(validate(tree, '3\n1 2 5\n').error.message).toMatch(/ended early/)
    expect(validate(tree, '2\n1 2 5\n9\n').error.message).toMatch(/extra input/)
  })

  it('generates the same text for the same seed and valid trees', () => {
    const a = generate(tree, 'h:1', 0.001)
    expect(generate(tree, 'h:1', 0.001)).toBe(a)
    expect(generate(tree, 'h:2', 0.001)).not.toBe(a)
    expect(validate(tree, a).ok).toBe(true)
    expect(isTree(a)).toBe(true)
  })

  it('scales count variables only and supports max shapes', () => {
    const small = generate(tree, 's', 0.0002)
    expect(Number(small.split('\n')[0])).toBeLessThanOrEqual(2 + 20)
    const path = generate(tree, 's', 0.0002, { shape: 'sorted', counts: 'max' })
    const n = Number(path.split('\n')[0])
    expect(n).toBe(2 + Math.floor((100000 - 2) * 0.0002))
    expect(isTree(path)).toBe(true)
    expect(fitsScale(tree, small, 0.005)).toBe(true)
  })

  it('keeps permutations, connected graphs, and multi tests valid', () => {
    const perm = {
      vars: [{ name: 'T', type: 'int', min: 1, max: 3 }, { name: 'N', type: 'int', min: 1, max: 50 }, { name: 'A', type: 'int', min: 1, max: 'N' }],
      multiTest: { countVar: 'T' },
      input: [{ line: ['T'] }, { line: ['N'] }, { line: [{ array: 'A', len: 'N' }] }],
      structure: { kind: 'permutation' },
    }
    const p = generate(perm, 'p', 1, { counts: 'max' })
    expect(validate(perm, p).ok).toBe(true)
    const rows = p.trim().split('\n')
    expect(rows[2].split(' ').map(Number).sort((x, y) => x - y)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))

    const g = {
      vars: [{ name: 'N', type: 'int', min: 2, max: 6 }, { name: 'M', type: 'int', min: 1, max: 15 }, { name: 'u', type: 'int', min: 1, max: 'N' }, { name: 'v', type: 'int', min: 1, max: 'N' }],
      input: [{ line: ['N', 'M'] }, { repeat: 'M', body: [{ line: ['u', 'v'] }] }],
      structure: { kind: 'connected_graph' },
    }
    for (let i = 0; i < 20; i++) {
      const t = generate(g, `g${i}`, 1)
      expect(validate(g, t).ok).toBe(true)
      const [n, m] = t.split('\n')[0].split(' ').map(Number)
      expect(m).toBeGreaterThanOrEqual(n - 1)
      expect(m).toBeLessThanOrEqual((n * (n - 1)) / 2)
    }
  })

  it('scales the vertex count of connected graphs and dags with the edge count', () => {
    const edgeVars = (max) => [{ name: 'u', type: 'int', min: 1, max }, { name: 'v', type: 'int', min: 1, max }]
    const dense = {
      vars: [{ name: 'N', type: 'int', min: 2, max: 1000 }, { name: 'M', type: 'int', min: 'N-1', max: 'N*(N-1)/2' }, ...edgeVars('N')],
      input: [{ line: ['N', 'M'] }, { repeat: 'M', body: [{ line: ['u', 'v'] }] }],
      structure: { kind: 'connected_graph' },
    }
    // 끝점 상한이 변수가 아닌 숫자인 형태
    const literal = {
      vars: [{ name: 'N', type: 'int', min: 2, max: 1000 }, { name: 'M', type: 'int', min: 1, max: 5000 }, ...edgeVars(1000)],
      input: [{ line: ['N', 'M'] }, { repeat: 'M', body: [{ line: ['u', 'v'] }] }],
      structure: { kind: 'connected_graph' },
    }
    const connected = (text) => {
      const lines = text.trim().split('\n')
      const [n] = lines[0].split(' ').map(Number)
      const parent = Array.from({ length: n + 1 }, (_, i) => i)
      const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])))
      for (const l of lines.slice(1)) { const [a, b] = l.split(' ').map(Number); parent[find(a)] = find(b) }
      return new Set(Array.from({ length: n }, (_, i) => find(i + 1))).size === 1
    }
    for (const g of [dense, literal]) {
      expect(countVars(g).has('N')).toBe(true)
      for (const scale of STRESS_LADDER) {
        for (const counts of ['random', 'max']) {
          for (let i = 0; i < 5; i++) {
            const t = generate(g, `c${i}`, scale, { counts })
            expect(validate(g, t).ok).toBe(true)
            expect(connected(t)).toBe(true)
            expect(fitsScale(g, t, scale)).toBe(true)
          }
        }
      }
    }
    const dag = { ...literal, structure: { kind: 'dag' } }
    expect(countVars(dag).has('N')).toBe(true)
    expect(Number(generate(dag, 'd', STRESS_LADDER[0], { counts: 'max' }).split(' ')[0])).toBeLessThanOrEqual(8)
  })

  it('throws INPUT_TOO_LARGE past the byte cap', () => {
    expect(() => generate(tree, 'big', 1, { counts: 'max', maxBytes: 1000 })).toThrow(/exceeds/)
  })
})
