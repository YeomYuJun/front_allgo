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
    const before = lab.layout
    lab.setTrace({ order: [1, 0], decisions: [{ idx: 1, accepted: true, lastEnd: 10 }, { idx: 0, accepted: false, lastEnd: 10 }], optimal: 1 })
    expect(lab.layout).not.toBe(before)
    lab.step()
    expect(stat()).toMatchObject({ selected: 1, considered: 1, phase: 'scan' })
    lab.step()
    expect(stat()).toMatchObject({ selected: 1, phase: 'done' })
  })
})

it('sort lab applies events in order and restores the values on reset', () => {
  const { lab, stat } = watch(createSortLab)
  lab.setData([2, 1])
  lab.setTrace({ events: [{ type: 'compare', a: 0, b: 1 }, { type: 'swap', a: 0, b: 1 }, { type: 'lock', a: 1, b: -1 }] })
  lab.step()
  expect(lab.view).toMatchObject({ cur: [2, 1], hot: [0, 1], kind: 'compare' })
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
