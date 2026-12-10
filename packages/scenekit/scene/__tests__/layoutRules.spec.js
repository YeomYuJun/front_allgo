import { describe, it, expect } from 'vitest'
import { arrangeViews, sortPointerNames, CATEGORY_LAYOUT } from '../layoutRules.js'
import { layoutBoxes } from '../../render/legacy/genericRenderer.js'

const v = (id, type) => ({ id, type })

describe('layout by problem category', () => {
  it('places the same view types in the same boxes whatever order the views were declared in', () => {
    const a = [v('vars', 'scalars'), v('g', 'graph'), v('q', 'queue'), v('dist', 'array1d')]
    const b = [v('dist', 'array1d'), v('q', 'queue'), v('g', 'graph'), v('vars', 'scalars')]
    const boxesA = layoutBoxes(a, 900, 600, ['graph-traversal'])
    const boxesB = layoutBoxes(b, 900, 600, ['graph-traversal'])
    for (const id of ['vars', 'g', 'q', 'dist']) expect(boxesA.get(id)).toEqual(boxesB.get(id))
    expect(boxesA.get('g').x).toBeLessThan(boxesA.get('dist').x)
  })

  it('puts the scanned array in the wide column for pointer categories', () => {
    const decls = [v('vars', 'scalars'), v('a', 'array1d')]
    expect(arrangeViews(decls, ['two-pointers'])).toEqual({ main: [decls[1]], side: [decls[0]] })
    // 유형이 없으면 array1d 는 오른쪽 열이고, 넓은 열이 비므로 한 열로 쌓는다
    expect(arrangeViews(decls, null)).toEqual({ main: [], side: [decls[1], decls[0]] })
  })

  it('uses the first category only and falls back for unknown ids', () => {
    const decls = [v('a', 'array1d'), v('t', 'array2d')]
    expect(arrangeViews(decls, ['dp-2d', 'dp-1d']).main).toEqual([decls[1]])
    expect(arrangeViews(decls, ['nope']).main).toEqual([decls[1]])
  })

  it('has a rule for every category of the eval set', () => {
    expect(Object.keys(CATEGORY_LAYOUT)).toHaveLength(25)
  })

  it('stacks pointer names on one cell from the left end to the right end', () => {
    expect(sortPointerNames(['hi', 'zeta', 'mid', 'lo', 'alpha'])).toEqual(['lo', 'mid', 'hi', 'alpha', 'zeta'])
    expect(sortPointerNames(['r', 'l'])).toEqual(['l', 'r'])
  })
})
