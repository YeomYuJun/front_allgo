import { describe, it, expect, vi } from 'vitest'
import { createBfsLab } from '../bfsLab.js'
import { createDfsLab } from '../dfsLab.js'
import { createDpLab } from '../dpLab.js'
import { createGreedyLab } from '../greedyLab.js'
import { createMaze } from '../mazeLab.js'
import { createSortLab } from '../sortLab.js'

const watch = (create) => { const onStat = vi.fn(), onEdit = vi.fn(), lab = create({ onStat, onEdit }); return { lab, onEdit, stat: () => onStat.mock.lastCall[0] } }

describe('maze', () => {
  it('keeps start and goal open and connected', () => {
    for (let i = 0; i < 20; i++) {
      const { walls, start, goal, cols, rows } = createMaze(24).state
      expect(walls).toHaveLength(cols * rows)
      expect(walls[start] || walls[goal]).toBe(false)
    }
  })

  it('the wall tool clears when the stroke starts on a wall and never covers start or goal', () => {
    const maze = createMaze(12)
    maze.clear()
    const { start } = maze.state
    maze.begin(0)
    expect(maze.use('wall', 0)).toBe(true)
    expect(maze.use('wall', 0)).toBe(false)
    expect(maze.use('wall', start)).toBe(false)
    maze.begin(0)
    expect(maze.use('wall', 0)).toBe(true)
    expect(maze.state.walls[0]).toBe(false)
  })
})

describe('bfs lab', () => {
  it('stops at the goal, then walks the path', () => {
    const { lab, stat } = watch(createBfsLab), { goal } = lab.maze
    lab.setTrace({ order: [0, 1, goal, 5, 6], dist: [0, 1], path: [0, goal], found: true })
    expect(lab.trace.order).toEqual([0, 1, goal])
    for (let i = 0; i < 3; i++) lab.step()
    expect(stat()).toMatchObject({ phase: 'path', visited: 3 })
    lab.step()
    lab.step()
    expect(stat().phase).toBe('done')
  })

  it('a trace for an edited maze shows the result at once unless it is playing', () => {
    const { lab, stat } = watch(createBfsLab), trace = { order: [0, lab.maze.goal], dist: [0], path: [0, lab.maze.goal], found: true }
    lab.setTrace(trace, true)
    expect(stat().phase).toBe('done')
    lab.play()
    lab.tick(0.01, false)
    lab.setTrace(trace, true)
    expect(stat()).toMatchObject({ phase: 'search', playing: true })
  })
})

it('dfs lab reads depth from push and pop', () => {
  const { lab, stat } = watch(createDfsLab)
  lab.setTrace({ events: [{ type: 'push', cell: 1 }, { type: 'push', cell: 2 }, { type: 'pop', cell: 2 }, { type: 'push', cell: 3 }], path: [1, 3], found: true })
  for (let i = 0; i < 3; i++) lab.step()
  expect(stat()).toMatchObject({ depth: 0, visited: 2, cell: 1, back: true, phase: 'search' })
  lab.play()
  lab.tick(0.01, true)
  expect(stat()).toMatchObject({ depth: 1, visited: 3, phase: 'done', playing: false })
})

it('dp lab fills the table, then follows the path', () => {
  const { lab, stat, onEdit } = watch(createDpLab)
  const n = lab.table.n, dp = lab.table.grid
  lab.setTrace({ dp, from: [], path: [[0, 0], [n - 1, n - 1]], best: 7 })
  lab.step()
  expect(stat()).toMatchObject({ filled: 1, best: null, phase: 'fill' })
  lab.play()
  lab.tick(0, true)
  expect(stat()).toMatchObject({ filled: n * n, best: 7, phase: 'done' })
  lab.bump(0, 0)
  expect(stat()).toMatchObject({ filled: 0, phase: 'idle' })
  expect(onEdit).toHaveBeenCalled()
})

describe('greedy lab', () => {
  it('does not finish when stepped without a trace', () => {
    const { lab, stat } = watch(createGreedyLab)
    lab.step()
    expect(stat().phase).toBe('idle')
  })

  it('lays the lanes out in the considered order after a trace', () => {
    const { lab, stat } = watch(createGreedyLab)
    lab.setTasks([[5, 20], [0, 10]])
    lab.setTrace({ order: [1, 0], decisions: [{ idx: 1, accepted: true, lastEnd: 10 }, { idx: 0, accepted: false, lastEnd: 10 }], optimal: 1 })
    expect(lab.plan.lanes).toEqual([1, 0])
    lab.step()
    expect(stat()).toMatchObject({ selected: 1, considered: 1, phase: 'scan' })
    lab.step()
    expect(stat()).toMatchObject({ selected: 1, phase: 'done' })
  })

  it('moves and resizes a task inside the time axis', () => {
    const { lab, onEdit } = watch(createGreedyLab)
    lab.setTasks([[5, 20], [0, 10]])
    onEdit.mockClear()
    lab.move(0, 95)
    lab.resize(1, 's', 30)
    lab.resize(1, 'e', 140)
    expect(lab.getState().tasks).toEqual([{ s: 85, e: 100 }, { s: 8, e: 100 }])
    lab.move(0, 85.2)
    expect(onEdit).toHaveBeenCalledTimes(3)
  })

  it('removing a task renumbers the lanes and the decisions, and the last task stays', () => {
    const { lab, stat } = watch(createGreedyLab)
    lab.setTasks([[0, 10], [5, 20], [20, 30]])
    lab.setTrace({ order: [0, 1, 2], decisions: [{ idx: 0, accepted: true, lastEnd: 10 }, { idx: 1, accepted: false, lastEnd: 10 }, { idx: 2, accepted: true, lastEnd: 30 }], optimal: 2 })
    for (let i = 0; i < 3; i++) lab.step()
    lab.remove(1)
    expect(lab.plan.lanes).toEqual([0, 1])
    expect(lab.view.seen.map((d) => d.idx)).toEqual([0, 1])
    lab.remove(0)
    lab.remove(0)
    expect(stat().count).toBe(1)
  })

  it('keeps the lanes while a bar is held and puts them in order when it is let go', () => {
    const { lab, stat } = watch(createGreedyLab), trace = { order: [1, 0], decisions: [{ idx: 1, accepted: true, lastEnd: 10 }, { idx: 0, accepted: false, lastEnd: 10 }], optimal: 1 }
    lab.setTasks([[5, 20], [0, 10]])
    lab.setTrace(trace)
    lab.step()
    lab.step()
    lab.hold(true)
    lab.setTrace({ ...trace, order: [0, 1] }, true)
    expect(lab.plan.lanes).toEqual([1, 0])
    expect(stat().phase).toBe('done')
    lab.hold(false)
    expect(lab.plan.lanes).toEqual([0, 1])
  })
})

it('sort lab applies events in order and restores the values on reset', () => {
  const { lab, stat } = watch(createSortLab)
  lab.setData([2, 1])
  lab.setTrace({ events: [{ type: 'compare', a: 0, b: 1 }, { type: 'swap', a: 0, b: 1 }, { type: 'lock', a: 1, b: -1 }] })
  lab.step()
  expect(lab.view).toMatchObject({ cur: [2, 1], hot: [0, 1], now: { type: 'compare' } })
  lab.step()
  lab.step()
  expect(lab.view.cur).toEqual([1, 2])
  expect(stat()).toMatchObject({ comparisons: 1, swaps: 1, phase: 'done' })
  lab.reset()
  expect(lab.view.cur).toEqual([2, 1])
})

it('a written maze opens with the walls of the text', () => {
  const maze = createMaze(24)
  maze.load('800 001 000 000 000 000 000 000')
  const { cols, rows, walls } = maze.state
  expect([cols, rows]).toEqual([12, 8])
  expect(walls.flatMap((w, i) => (w ? [i] : []))).toEqual([0, 23])
})
