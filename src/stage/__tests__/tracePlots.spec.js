import { describe, it, expect } from 'vitest'
import { createBlocks } from '../plots/blocks.js'
import { DFS_VIEW, createDfsPlot } from '../plots/dfs.js'
import { createDpPlot } from '../plots/dp.js'
import { createGreedyPlot } from '../plots/greedy.js'
import { mazeGrid } from '../plots/maze.js'
import { createSortPlot } from '../plots/sorting.js'
import { project } from '../stage.js'

const finite = (data) => data.every(Number.isFinite)

describe('trace plots', () => {
  it('a block change touches only the points of that block', () => {
    const blocks = createBlocks(400, [[0, 1, 0, 1], [1, 2, 0, 1]], { tall: 1, share: 0.5 })
    blocks.set(0, 0.5, 0.4, 0.4)
    const before = blocks.data.slice()
    expect(blocks.set(1, 0.8, 0.6, 0.6)).toBe(true)
    expect(blocks.set(1, 0.8, 0.6, 0.6)).toBe(false)
    expect(blocks.data.slice(0, 1000)).toEqual(before.slice(0, 1000))
    expect(blocks.data.slice(1000)).not.toEqual(before.slice(1000))
  })

  it('the pointer finds the cell under it, and a wall by its raised top', () => {
    const grid = mazeGrid(12, 8), pr = (p) => project(p, DFS_VIEW, 1200, 540), walls = new Array(96).fill(false)
    for (const u of [0, 17, 50, 95]) expect(grid.pick(...pr(grid.mid(u)), pr, walls)).toBe(u)
    walls[50] = true
    expect(grid.pick(...pr(grid.mid(50, grid.high)), pr, walls)).toBe(50)
    expect(grid.pick(5, 5, pr, walls)).toBe(-1)
  })

  it('dfs points encode when a cell is left', () => {
    const plot = createDfsPlot(3000)
    plot.setMaze({ cols: 4, rows: 4, walls: new Array(16).fill(false), start: 0, goal: 3 })
    plot.setTrace({ events: [{ type: 'push', cell: 0 }, { type: 'push', cell: 4 }, { type: 'pop', cell: 4 }, { type: 'push', cell: 1 }], path: [0, 1] })
    const data = plot.build(), values = new Set()
    for (let o = 0; o < data.length; o += 5) values.add(Math.floor(data[o + 3]))
    expect(finite(data)).toBe(true)
    expect(values.has(100)).toBe(true) // 네 단계 가운데 세 번째에 되돌아 나온 칸
    expect(plot.progress(0, 0)).toBeLessThan(0)
    expect(plot.progress(4, 1)).toBe(1.5)
  })

  it('dp, greedy and sorting build finite points for the whole stage', () => {
    const dp = createDpPlot(2000), grid = [[1, 2], [3, 4]]
    dp.setTable({ n: 2, grid, dp: [[1, 3], [4, 8]], path: [[0, 0], [1, 0], [1, 1]] })
    expect(dp.update(0, true, { filled: 4, onPath: 3, phase: 'done' })).toBe(true)
    const greedy = createGreedyPlot(2000)
    greedy.setPlan({ tasks: [{ s: 0, e: 40 }, { s: 20, e: 60 }], lanes: [1, 0] })
    const sort = createSortPlot(2000)
    sort.setValues([3, 1, 2])
    sort.update(0, true, { cur: [3, 1, 2], locked: new Set(), pivot: -1, hot: [], phase: 'idle' })
    for (const data of [dp.data, greedy.build([{ idx: 0, accepted: true, lastEnd: 40 }, { idx: 1, accepted: false, lastEnd: 40 }]), sort.data]) {
      expect(data).toHaveLength(2000 * 5)
      expect(finite(data)).toBe(true)
    }
  })
})
