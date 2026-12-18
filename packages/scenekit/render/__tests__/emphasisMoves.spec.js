import { describe, it, expect } from 'vitest'
import { changedKeys, decorate } from '../../scene/emphasis.js'
import { findMoves, blendScenes } from '../transition.js'
import { parseLine, checkFormat } from '../../scene/compose.js'
import { getComponent, makeReader } from '../../scene/registry.js'

const cell = (line, idx, text, x, y = 0, extra = {}) => ({ key: `${line}:cell:${idx}`, kind: 'rect', x, y, w: 40, h: 40, text, src: { name: 'a' }, ...extra })

describe('frame emphasis', () => {
  it('marks the value that changed and the row and column heads of a grid cell', () => {
    const head = (role, i) => ({ key: `0:${role}:${i}`, kind: 'text', x: 0, y: 0, text: String(i) })
    const grid = (v) => [cell(0, '0,0', '1', 0), cell(0, '0,1', '', 40), cell(0, '1,0', '', 0, 40), cell(0, '1,1', v, 40, 40), head('row', 0), head('row', 1), head('col', 0), head('col', 1)]
    const prev = grid(''), cur = grid('7')
    const changed = changedKeys(prev, cur)
    expect([...changed]).toEqual(['0:cell:1,1'])
    const out = decorate(cur, changed)
    expect(out.filter((n) => n.recent).map((n) => n.key).sort()).toEqual(['0:cell:1,1', '0:col:1', '0:row:1'])
    const bands = out.filter((n) => n.key.includes(':band:'))
    expect(bands.map((n) => [n.x, n.y, n.w, n.h])).toEqual([[0, 40, 80, 40], [40, 0, 40, 80]])
  })

  it('marks a cell that gets a new tag even when its value is written again unchanged', () => {
    const prev = [cell(0, 0, '0', 0, 0, { tag: 'active' }), cell(0, 1, '0', 40), cell(0, 2, '0', 80)]
    const cur = [cell(0, 0, '0', 0, 0, { tag: 'active' }), cell(0, 1, '0', 40, 0, { tag: 'active' }), cell(0, 2, '0', 80)]
    expect([...changedKeys(prev, cur)]).toEqual(['0:cell:1'])
  })

  it('marks nothing when most values change at once', () => {
    const prev = Array.from({ length: 10 }, (_, i) => cell(0, i, '', i * 40))
    const cur = Array.from({ length: 10 }, (_, i) => cell(0, i, '0', i * 40))
    expect(changedKeys(prev, cur).size).toBe(0)
  })
})

describe('value moves', () => {
  it('draws two swapped cells from each other position', () => {
    const prev = [cell(0, 0, '5', 0), cell(0, 1, '2', 40), cell(0, 2, '9', 80)]
    const next = [cell(0, 0, '2', 0), cell(0, 1, '5', 40), cell(0, 2, '9', 80)]
    const { from } = findMoves(prev, next)
    expect(from.get('0:cell:0').x).toBe(40)
    expect(from.get('0:cell:1').x).toBe(0)
    const mid = blendScenes(prev, next, 0.5)
    expect(mid.find((n) => n.key === '0:cell:0')).toMatchObject({ x: 20, text: '2', flash: 0 })
  })

  it('slides a queue forward when the front leaves and fades the front in place', () => {
    const q = (texts) => texts.map((t, i) => cell(1, i, t, i * 50, 0, { flow: 'shift' }))
    const prev = q(['a', 'b', 'c']), next = q(['b', 'c', 'd'])
    const { from, gone } = findMoves(prev, next)
    expect(from.get('1:cell:0').x).toBe(50)
    expect(from.get('1:cell:1').x).toBe(100)
    expect(gone.map((n) => n.text)).toEqual(['a'])
    const mid = blendScenes(prev, next, 0.5)
    expect(mid.find((n) => n.key === '1:cell:0').x).toBe(25)
    expect(mid.find((n) => n.key === '1:cell:0:gone')).toMatchObject({ text: 'a', opacity: 0.5 })
  })
})

describe('grid cell position from a row path and a column path', () => {
  it('accepts [row, column] for pointer at and resolves it to the cell', () => {
    const { opts } = parseLine("kit.grid('g', { pointers: [{ name: 'cur', at: ['r', 'c'] }] })")
    const paths = []
    expect(checkFormat(opts.pointers, 'pointers', paths)).toBeNull()
    expect(paths).toEqual(['r', 'c'])
    const values = new Map([['g', { kind: 'table', value: [[1, 2, 3], [4, 5, 6]] }], ['r', { kind: 'scalar', value: 1 }], ['c', { kind: 'scalar', value: 2 }]])
    const props = getComponent('grid').fromValues('g', opts, makeReader(values))
    expect(props.pointers).toMatchObject([{ name: 'cur', at: 5 }])
  })
})
