import { describe, it, expect } from 'vitest'
import { createTracer } from '../runtime.js'
import { validateTrace, LIMITS } from '../schema.js'
import { initStates, applyFrame } from '../state.js'

const codeOf = (fn) => { try { fn() } catch (e) { return e.code } return null }
const codesOf = (t) => (t.envelope().violations || []).map((v) => v.code)

/* 봉투의 프레임을 처음부터 적용한 최종 상태(렌더러와 같은 규칙) */
function replay(env) {
  const decls = new Map(env.meta.views.map((d) => [d.id, d]))
  const states = initStates(env.meta.views)
  env.frames.forEach((f, k) => applyFrame(decls, states, f, k))
  return states
}

describe('__t.sync', () => {
  it('sizes an array1d view on the first sync, records only changed cells and verifies', () => {
    const t = createTracer()
    const pos = []
    t.__t.view('pos', 'array1d', { fill: -1 })
    for (const x of [5, 3, 9]) pos.push(x)
    t.__t.__l(18); t.__t.sync('pos', pos)
    pos[1] = -1
    t.__t.sync('pos', pos)
    t.__t.sync('pos', pos)
    t.__t.__verify('pos', pos)
    const env = t.envelope()
    expect(env.meta.views[0]).toEqual({ id: 'pos', type: 'array1d', fill: -1, size: 3 })
    expect(env.frames).toEqual([
      { op: 'group', args: { ops: [
        { op: 'array1d.set', args: { v: 'pos', at: 0, value: 5 } },
        { op: 'array1d.set', args: { v: 'pos', at: 1, value: 3 } },
        { op: 'array1d.set', args: { v: 'pos', at: 2, value: 9 } },
      ] }, line: 18 },
      { op: 'array1d.set', args: { v: 'pos', at: 1, value: -1 }, line: 18 },
    ])
    expect(env.meta.verify).toEqual([{ id: 'pos', ok: true }])
    expect(validateTrace(env)).toEqual([])
    expect(replay(env).get('pos').values).toEqual([5, -1, 9])
  })

  it('accepts a redeclaration without size after sync sized the view', () => {
    const t = createTracer()
    t.__t.view('a', 'array1d'); t.__t.sync('a', [1, 2])
    t.__t.view('a', 'array1d')
    expect(t.envelope().violations).toBeUndefined()
  })

  it('rejects set before the size is known and a sync of another length', () => {
    const t = createTracer()
    t.__t.view('a', 'array1d')
    t.__t.set('a', 0, 1)
    t.__t.sync('a', [])
    t.__t.sync('a', [1, 2])
    t.__t.sync('a', [1, 2, 3])
    expect(codesOf(t)).toEqual(['BAD_SHAPE', 'SYNC_MISMATCH'])
    expect(t.envelope().meta.views[0].size).toBe(2)
  })

  it('syncs array2d from rows of arrays or strings and sizes rows and cols', () => {
    const t = createTracer()
    t.__t.view('g', 'array2d', { fill: '.' })
    t.__t.sync('g', ['.#', '#.'])
    t.__t.sync('g', [['.', '#'], ['#', '#']])
    const env = t.envelope()
    expect(env.meta.views[0]).toMatchObject({ rows: 2, cols: 2 })
    expect(env.frames[1]).toEqual({ op: 'array2d.set', args: { v: 'g', at: [1, 1], value: '#' } })
    expect(validateTrace(env)).toEqual([])
    t.__t.sync('g', [['.'], ['#', '#']])
    expect(codesOf(t)).toEqual(['SYNC_MISMATCH'])
  })

  it('syncs a map from an array with shape.empty, a Map and a Set', () => {
    const t = createTracer()
    t.__t.view('dp', 'map', { empty: -1 })
    const dp = Int32Array.from([0, -1, 4, -1])
    t.__t.sync('dp', dp)
    dp[2] = -1; dp[3] = 7
    t.__t.sync('dp', dp)
    t.__t.__verify('dp', dp)
    const env = t.envelope()
    expect(env.frames[1].args.ops.map((o) => o.op)).toEqual(['map.put', 'map.remove'])
    expect(env.meta.verify).toEqual([{ id: 'dp', ok: true }])

    const m = createTracer()
    m.__t.view('m', 'map'); m.__t.view('s', 'map')
    m.__t.sync('m', new Map([['a', 1], ['b', 2]]))
    m.__t.sync('m', new Map([['a', 1]]))
    m.__t.sync('s', new Set([3, 4]))
    const frames = m.envelope().frames
    expect(frames[1]).toEqual({ op: 'map.remove', args: { v: 'm', key: 'b' } })
    expect(frames[2].args.ops).toEqual([{ op: 'map.put', args: { v: 's', key: 3 } }, { op: 'map.put', args: { v: 's', key: 4 } }])
  })

  it('syncs stack, queue, heap and scalars with their own verbs', () => {
    const t = createTracer()
    t.__t.view('st', 'stack'); t.__t.view('q', 'queue'); t.__t.view('h', 'heap', { capacity: 8 }); t.__t.view('v', 'scalars')
    t.__t.sync('st', [1, 2, 3]); t.__t.sync('st', [1, 5])
    t.__t.sync('q', [1, 2, 3]); t.__t.sync('q', [2, 3, 4])
    t.__t.sync('h', [1, 3]); t.__t.sync('h', [1, 3, 2])
    t.__t.sync('v', { lo: 0, hi: 9 }); t.__t.sync('v', { lo: 5, hi: 9 })
    const env = t.envelope()
    const ops = (f) => (f.op === 'group' ? f.args.ops : [f]).map((o) => o.op.split('.')[1])
    expect(env.frames.map(ops)).toEqual([
      ['push', 'push', 'push'], ['pop', 'pop', 'push'],
      ['pushBack', 'pushBack', 'pushBack'], ['popFront', 'pushBack'],
      ['set', 'set', 'size'], ['set', 'size'],
      ['set', 'set'], ['set'],
    ])
    const st = replay(env)
    expect(st.get('st').items).toEqual([1, 5])
    expect(st.get('q').items).toEqual([2, 3, 4])
    expect(st.get('h').values.slice(0, st.get('h').size)).toEqual([1, 3, 2])
  })

  it('rejects sync on graph-like views and values of the wrong kind without recording', () => {
    const t = createTracer()
    t.__t.view('g', 'graph'); t.__t.view('a', 'array1d', { size: 2 })
    t.__t.sync('g', [1])
    t.__t.sync('a', 'ab')
    t.__t.sync('a', [{ x: 1 }, 2])
    expect(codesOf(t)).toEqual(['BAD_VERB', 'BAD_VALUE'])
    expect(t.envelope().frames).toHaveLength(0)
  })

  it('adds sync operations to an open group', () => {
    const t = createTracer()
    t.__t.view('a', 'array1d'); t.__t.view('v', 'scalars')
    t.__t.begin(); t.__t.sync('a', [1, 2]); t.__t.set('v', 'i', 0); t.__t.end()
    expect(t.envelope().frames).toHaveLength(1)
    expect(t.envelope().frames[0].args.ops).toHaveLength(3)
  })

  it('stops recording once the run compares more cells than the sync budget', () => {
    const t = createTracer()
    t.__t.view('a', 'array1d')
    const big = new Array(LIMITS.maxArray1d).fill(0)
    const times = Math.ceil(LIMITS.maxSyncCells / big.length)
    expect(codeOf(() => { for (let i = 0; i <= times; i++) t.__t.sync('a', big) })).toBe('SYNC_BUDGET')
    expect(t.envelope().violation.code).toBe('SYNC_BUDGET')
  })
})

describe('map shape.empty in verify', () => {
  it('treats cells equal to shape.empty as empty when comparing with an array', () => {
    const t = createTracer()
    t.__t.view('dp', 'map', { empty: -1 })
    t.__t.put('dp', 0, 0); t.__t.put('dp', 2, 4)
    t.__t.__verify('dp', [0, -1, 4])
    expect(t.envelope().meta.verify).toEqual([{ id: 'dp', ok: true }])
  })
})
