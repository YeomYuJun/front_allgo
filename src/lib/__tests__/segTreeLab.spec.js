import { describe, it, expect, vi } from 'vitest'
import { SEG_SIZE, SEG_VALUE_MAX, createSegTreeLab } from '../segTreeLab.js'

// 배열 [5, 3, 8, 6] 의 합 트리. 백엔드 응답과 같은 모양으로 직접 적었다
const tree = () => [
  { id: 1, lo: 0, hi: 3, value: 22 }, { id: 2, lo: 0, hi: 1, value: 8 }, { id: 3, lo: 2, hi: 3, value: 14 },
  { id: 4, lo: 0, hi: 0, value: 5 }, { id: 5, lo: 1, hi: 1, value: 3 }, { id: 6, lo: 2, hi: 2, value: 8 }, { id: 7, lo: 3, hi: 3, value: 6 },
]
const step = (type, node, value) => ({ type, node, value })
const QUERY = { nodes: tree(), result: 11, steps: [step('partial', 1, 22), step('partial', 2, 8), step('outside', 4, 5), step('inside', 5, 3), step('partial', 3, 14), step('inside', 6, 11), step('outside', 7, 6)] }

function watch() {
  const onStat = vi.fn(), onEdit = vi.fn(), lab = createSegTreeLab({ onStat, onEdit })
  lab.load([5, 3, 8, 6], 1, 2)
  onEdit.mockClear()
  return { lab, onEdit, stat: () => onStat.mock.lastCall[0] }
}

describe('segment tree lab', () => {
  it('sends the array, the operation and the dragged range', () => {
    const { lab, onEdit } = watch()
    expect(lab.getState()).toEqual({ values: [5, 3, 8, 6], op: 'sum', action: 'query', left: 1, right: 2 })
    lab.setQuery(3, 0)
    expect(lab.getState()).toMatchObject({ left: 0, right: 3 })
    expect(onEdit).toHaveBeenCalledTimes(1)
    lab.setQuery(0, 3)
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('replays a query and counts visited and used nodes', () => {
    const { lab, stat } = watch()
    lab.setTrace(QUERY)
    lab.step()
    expect(stat().now).toMatchObject({ type: 'partial', lo: 0, hi: 3 })
    expect(stat().visited).toBe(1)
    lab.play()
    lab.tick(0, true)
    expect(stat()).toMatchObject({ visited: 7, used: 2, acc: 11, result: 11, phase: 'done', playing: false })
    expect(lab.view.mark.get(5)).toBe('inside')
    expect(lab.view.mark.get(4)).toBe('outside')
    lab.reset()
    expect(stat()).toMatchObject({ visited: 0, used: 0, phase: 'idle' })
    expect(lab.view.mark.size).toBe(0)
  })

  it('a bumped cell sends the array before the change and the next query starts from the updated tree', () => {
    const { lab, stat } = watch()
    lab.setTrace(QUERY)
    lab.bump(2)
    expect(lab.getState()).toEqual({ values: [5, 3, 8, 6], op: 'sum', action: 'update', index: 2, value: 9 })
    expect(lab.view.values).toEqual([5, 3, 9, 6])
    lab.setTrace({ nodes: tree(), result: 23, steps: [step('descend', 1, 22), step('descend', 3, 14), step('set', 6, 9), step('pull', 3, 15), step('pull', 1, 23)] })
    expect(lab.view.cur.get(1)).toBe(22)
    lab.play()
    lab.tick(0, true)
    expect(stat().visited).toBe(3)
    expect(lab.view.cur.get(1)).toBe(23)
    lab.setQuery(0, 3)
    expect(lab.view.nodes.find((n) => n.id === 1).value).toBe(23)
    expect(lab.getState()).toEqual({ values: [5, 3, 9, 6], op: 'sum', action: 'query', left: 0, right: 3 })
    // 가장 큰 값 다음은 1
    lab.bump(2)
    expect(lab.getState()).toMatchObject({ values: [5, 3, 9, 6], index: 2, value: 1 })
    expect(SEG_VALUE_MAX).toBe(9)
  })

  it('build hides node values until their step', () => {
    const { lab } = watch()
    lab.build()
    expect(lab.getState()).toEqual({ values: [5, 3, 8, 6], op: 'sum', action: 'build' })
    lab.setTrace({ nodes: tree(), result: 22, steps: [4, 5, 2, 6, 7, 3, 1].map((id) => step('build', id, tree().find((n) => n.id === id).value)) })
    expect(lab.view.cur.size).toBe(0)
    lab.step()
    expect([...lab.view.cur]).toEqual([[4, 5]])
  })

  it('a new size is clamped and asks for the range without both ends', () => {
    const { lab } = watch()
    lab.setSize(99)
    const { values, left, right } = lab.getState()
    expect(values).toHaveLength(SEG_SIZE.max)
    expect(values.every((v) => v >= 1 && v <= SEG_VALUE_MAX)).toBe(true)
    expect([left, right]).toEqual([1, SEG_SIZE.max - 2])
  })
})
