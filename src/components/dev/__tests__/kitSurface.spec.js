import { describe, it, expect } from 'vitest'
import { kindOf, valuesOf, kitScene } from '@allgomath/scenekit/render/stage3d/kitSurface.js'
import { checkScene } from '@allgomath/scenekit/scene/node.js'
import demo from '../scene3d/lcs3.js'

describe('kindOf', () => {
  it('tells scalars, lists, tables and cubes apart', () => {
    expect(kindOf(3)).toBe('scalar')
    expect(kindOf(null)).toBe('scalar')
    expect(kindOf([1, 2])).toBe('list')
    expect(kindOf([])).toBe('list')
    expect(kindOf([[1], [2]])).toBe('table')
    expect(kindOf([[[1]], [[2]]])).toBe('cube')
    expect(kindOf({ a: 1 })).toBe('record')
  })
})

describe('valuesOf', () => {
  it('wraps each name with its kind', () => {
    const v = valuesOf({ n: 1, row: [1, 2] })
    expect(v.get('n')).toEqual({ kind: 'scalar', value: 1 })
    expect(v.get('row')).toEqual({ kind: 'list', value: [1, 2] })
  })
})

describe('kitScene with the three-string LCS demo', () => {
  it('binds every layer at every state without errors and builds a valid scene', () => {
    for (let k = 0; k < demo.states.length; k++) {
      const values = valuesOf(demo.states[k])
      for (let l = 0; l < demo.layers; l++) {
        const { nodes, errors } = kitScene(demo.linesOf(l), values, 440, 440)
        expect(errors, `state ${k} layer ${l}`).toEqual([])
        expect(checkScene(nodes), `state ${k} layer ${l}`).toEqual([])
        expect(nodes.length).toBeGreaterThan(0)
      }
    }
  })

  it('marks the active cell only on the layer being filled', () => {
    const k = 30
    const s = demo.states[k]
    const values = valuesOf(s)
    for (let l = 0; l < demo.layers; l++) {
      const { nodes } = kitScene(demo.linesOf(l), values, 440, 440)
      const active = nodes.filter((n) => n.tag === 'active')
      expect(active.length).toBe(l === s.i ? 1 : 0)
      if (l === s.i) expect(active[0].src.at).toEqual([s.j, s.k])
    }
  })

  it('reports a line whose value is missing instead of throwing', () => {
    const { nodes, errors } = kitScene([{ kit: 'grid', ref: 'nope' }], valuesOf({}), 440, 440)
    expect(nodes).toEqual([])
    expect(errors.length).toBe(1)
    expect(errors[0]).toMatch(/BIND_MISSING/)
  })

  it('fills the last cell with the length of the longest common subsequence', () => {
    const last = demo.states[demo.states.length - 1]
    const { a, b, c } = demo.strings
    // 완전 탐색으로 구한 값과 비교한다
    const subs = (str) => {
      const out = new Set()
      for (let m = 0; m < 1 << str.length; m++) out.add([...str].filter((_, i) => m & (1 << i)).join(''))
      return out
    }
    const sb = subs(b), sc = subs(c)
    const best = Math.max(...[...subs(a)].filter((x) => sb.has(x) && sc.has(x)).map((x) => x.length))
    expect(last.dp[a.length][b.length][c.length]).toBe(best)
  })
})
