import { describe, it, expect, vi } from 'vitest'
import { attacks, createQueensLab } from '../queensLab.js'

const watch = () => { const onStat = vi.fn(), onEdit = vi.fn(), lab = createQueensLab({ onStat, onEdit }); return { lab, onEdit, stat: () => onStat.mock.lastCall[0] } }

// 4 x 4 판의 앞부분을 직접 적은 기록: 0 에 놓고, 6 에 놓았다 떼고, 7 에 놓은 뒤 해 하나를 찾은 것으로 끝낸다
const STEPS = [[0, 0, -1], [1, 4, 0], [0, 6, -1], [1, 8, 0], [2, 6, -1], [0, 7, -1], [3, -1, -1], [2, 7, -1], [2, 0, -1]]
const trace = (over = {}) => ({ n: 4, steps: STEPS, solutions: 2, truncated: false, conflict: false, ...over })

describe('queens lab', () => {
  it('tells which cells attack each other', () => {
    expect(attacks(0, 3, 4)).toBe(true)
    expect(attacks(0, 12, 4)).toBe(true)
    expect(attacks(0, 15, 4)).toBe(true)
    expect(attacks(3, 12, 4)).toBe(true)
    expect(attacks(0, 6, 4)).toBe(false)
  })

  it('replays the board step by step and counts tries, backtracks and solutions', () => {
    const { lab, stat } = watch()
    lab.setBoard(4)
    lab.setTrace(trace())
    expect(stat()).toMatchObject({ phase: 'idle', solutions: 2, tries: 0 })
    for (let i = 0; i < 3; i++) lab.step()
    expect(lab.board.placed).toEqual([0, 6])
    expect(lab.board.attacked[5]).toBe(1)
    expect(stat()).toMatchObject({ tries: 2, backs: 0, last: 0, cell: 6 })
    lab.step()
    lab.step()
    expect(lab.board.placed).toEqual([0])
    expect(stat()).toMatchObject({ backs: 1, last: 2 })
  })

  it('pauses on a solution while playing and jumps to the next one on request', () => {
    const { lab, stat } = watch()
    lab.setBoard(4)
    lab.setTrace(trace())
    lab.play()
    lab.tick(100)
    expect(stat()).toMatchObject({ found: 1, last: 3, playing: false, phase: 'search' })
    expect(lab.board.solved).toBe(true)
    expect(lab.board.placed).toEqual([0, 7])
    lab.nextSolution()
    expect(stat()).toMatchObject({ phase: 'done', found: 1 })
    expect(lab.board.placed).toEqual([])
    lab.reset()
    lab.nextSolution()
    expect(lab.view.head).toBe(7)
  })

  it('keeps user queens, reports clashes and clears the trace on edit', () => {
    const { lab, stat, onEdit } = watch()
    lab.setBoard(4)
    lab.setTrace(trace())
    lab.step()
    expect(lab.toggle(1)).toBe(true)
    expect(stat()).toMatchObject({ tries: 0, steps: 0, solutions: null, clash: false })
    expect(lab.toggle(6)).toBe(true)
    expect(stat().clash).toBe(true)
    expect(lab.board.clashes).toEqual([[1, 6]])
    expect(lab.getState()).toEqual({ n: 4, queens: [1, 6] })
    lab.toggle(6)
    expect(lab.getState().queens).toEqual([1])
    expect(onEdit).toHaveBeenCalledTimes(4)
    for (const u of [7, 8, 14]) lab.toggle(u)
    expect(lab.toggle(15)).toBe(false)
    expect(lab.toggle(99)).toBe(false)
  })
})
