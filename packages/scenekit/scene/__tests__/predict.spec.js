import { describe, it, expect } from 'vitest'
import { cellsOf, mainLine, diffCells, findCandidates, isAnswer, nextCandidate, srcLabel } from '../predict.js'
import { getComponent, makeReader, makeEnv } from '../registry.js'
import { buildScene } from '../layout.js'
import { createTracer } from '../../trace/runtime.js'
import { createKitRenderer } from '../../render/kitRenderer.js'

const cell = (line, i, text, src = { name: 'a', at: i }) => ({ key: `${line}:cell:${i}`, kind: 'rect', x: i * 10, y: 0, w: 10, h: 10, text, src })

describe('predict candidates', () => {
  it('takes cells from the first line that has value cells', () => {
    const nodes = [
      { key: '0:title:0', kind: 'text', x: 0, y: 0, text: 'a' },
      cell(1, 0, '1'), cell(2, 0, '5'),
      { key: '1:label:0', kind: 'text', x: 0, y: 0, text: 'x', src: { name: 'l', at: 0 } },
    ]
    expect(mainLine(nodes)).toBe(1)
    expect(cellsOf(nodes, 1).map((n) => n.key)).toEqual(['1:cell:0'])
  })

  it('picks frames where exactly one main cell changes and the cell count stays', () => {
    const scenes = [
      [cell(0, 0, '0'), cell(0, 1, '0'), cell(1, 0, '9')],
      [cell(0, 0, '3'), cell(0, 1, '0'), cell(1, 0, '8')], // 주 줄 1칸 + 다른 줄 변화: 후보
      [cell(0, 0, '3'), cell(0, 1, '0'), cell(1, 0, '7')], // 주 줄 변화 없음
      [cell(0, 0, '4'), cell(0, 1, '1'), cell(1, 0, '7')], // 2칸 변화
      [cell(0, 0, '4'), cell(0, 1, '1'), cell(0, 2, '0'), cell(1, 0, '7')], // 칸 추가
      [cell(0, 0, '4'), cell(0, 1, '2'), cell(0, 2, '0'), cell(1, 0, '7')], // 후보
    ]
    const c = findCandidates((k) => scenes[Math.min(k, scenes.length - 1)], scenes.length - 1)
    expect(c.map((x) => [x.k, x.key, x.before, x.after])).toEqual([[1, '0:cell:0', '0', '3'], [5, '0:cell:1', '1', '2']])
    expect(c[0].src).toEqual({ name: 'a', at: 0 })
    expect(diffCells(scenes[3], scenes[4], 0)).toMatchObject({ added: 1, removed: 0 })
    expect(findCandidates(() => [], 3)).toEqual([])
  })

  it('works on scenes built by real components', () => {
    const grid = getComponent('grid')
    const states = [[[0, 0], [0, 0]], [[0, 1], [0, 0]], [[0, 1], [2, 0]]]
    const sceneAt = (k) => {
      const read = makeReader(new Map([['g', { kind: 'table', value: states[Math.min(k, 2)] }]]))
      return buildScene([{ comp: grid, props: grid.fromValues('g', {}, read) }], 400, 300, makeEnv)
    }
    const c = findCandidates(sceneAt, 2)
    expect(c.map((x) => [x.k, x.src])).toEqual([[1, { name: 'g', at: [0, 1] }], [2, { name: 'g', at: [1, 0] }]])
  })

  it('counts a heap value drawn as an array cell and a tree node once', () => {
    const heap = getComponent('heap')
    const states = [[1, 5, 3], [1, 4, 3]]
    const sceneAt = (k) => {
      const read = makeReader(new Map([['h', { kind: 'list', value: states[Math.min(k, 1)] }]]))
      return buildScene([{ comp: heap, props: heap.fromValues('h', {}, read) }], 400, 300, makeEnv)
    }
    expect(findCandidates(sceneAt, 1).map((x) => [x.k, x.src, x.before, x.after])).toEqual([[1, { name: 'h', at: 1 }, '5', '4']])
  })

  it('asks the next candidate after the head, labels sources and compares answers by name and index', () => {
    const cands = [{ k: 3 }, { k: 8 }]
    expect(nextCandidate(cands, 0).k).toBe(3)
    expect(nextCandidate(cands, 3).k).toBe(8)
    expect(nextCandidate(cands, 8).k).toBe(3)
    expect(nextCandidate([], 0)).toBeNull()
    expect(srcLabel({ name: 'g', at: [1, 2] })).toBe('g[1, 2]')
    expect(srcLabel({ view: 'dp', at: 4 })).toBe('dp (4)')
    expect(isAnswer({ name: 'g', at: [1, 0], line: 7 }, { name: 'g', at: [1, 0] })).toBe(true)
    expect(isAnswer({ name: 'g', at: [1, 1] }, { name: 'g', at: [1, 0] })).toBe(false)
    expect(isAnswer({ name: 'h', at: 0 }, { name: 'g', at: 0 })).toBe(false)
    expect(isAnswer({ view: 'dp', at: 3 }, { view: 'dp', at: 3 })).toBe(true)
    expect(isAnswer(null, { name: 'g', at: 0 })).toBe(false)
  })
})

describe('predict on a recorded envelope', () => {
  it('finds single-cell changes of a legacy array view through the kit renderer', () => {
    const { __t, envelope } = createTracer()
    __t.view('a', 'array1d', { size: 3, fill: 0 })
    __t.__l(2); __t.set('a', 0, 5)
    __t.__l(3); __t.swap('a', 0, 2)
    __t.__l(4); __t.set('a', 1, 4)
    __t.__l(5); __t.mark('a', 1, 'active')
    const env = envelope()
    const r = createKitRenderer()
    r.stat({ meta: env.meta, frames: env.frames, head: 0, phase: 'idle', W: 800, H: 480, input: null })
    const c = findCandidates((k) => r.sceneAt(k), env.frames.length)
    expect(c.map((x) => [x.k, x.src, x.before, x.after])).toEqual([
      [1, { view: 'a', at: 0 }, '0', '5'],
      [3, { view: 'a', at: 1 }, '0', '4'],
    ])
  })
})
