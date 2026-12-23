import { describe, it, expect, vi } from 'vitest'
import { costsOf, createPathLab, onlyOther, sceneOf } from '../pathLab.js'

// 4 x 4 가 아니라 실험의 처음 지형(24 x 16)에 맞춘 가짜 응답. 칸 번호만 쓰고 비용은 그림에 쓰는 값이다
function runOf(order, path, cells) {
  const cost = new Array(cells).fill(-1)
  order.forEach((u, i) => { cost[u] = i })
  return { order, cost, path, pathCost: path.length - 1, found: path.length > 0 }
}

describe('path lab', () => {
  it('turns walls and terrain into request costs', () => {
    expect(costsOf([false, false, false, true], [0, 1, 2, 2])).toEqual([1, 3, 5, 0])
    const lab = createPathLab()
    const { rows, cols, costs, start, goal } = lab.getState()
    const lake = sceneOf('lake')
    expect([cols, rows]).toEqual([lake.width, 16])
    expect(costs.filter((c) => c === 5)).toHaveLength(60)
    expect(costs.filter((c) => c === 3)).toHaveLength(18)
    expect(costs.filter((c) => c === 0)).toHaveLength(0)
    expect(costs[start]).toBe(1)
    expect(costs[goal]).toBe(1)
  })

  it('painting mud clears the wall there and a drag that starts on mud turns it back to flat', () => {
    const onEdit = vi.fn(), lab = createPathLab({ onEdit })
    lab.beginPaint(0); lab.paint('wall', 0)
    expect(lab.getState().costs[0]).toBe(0)
    lab.beginPaint(0); lab.paint('mud', 0); lab.paint('mud', 1)
    expect(lab.getState().costs.slice(0, 2)).toEqual([3, 3])
    lab.beginPaint(0); lab.paint('mud', 0); lab.paint('mud', 1)
    expect(lab.getState().costs.slice(0, 2)).toEqual([1, 1])
    expect(onEdit).toHaveBeenCalled()
  })

  it('replays the search, then the path, and switches records without asking again', () => {
    const onEdit = vi.fn(), stats = []
    const lab = createPathLab({ onEdit, onStat: (s) => stats.push(s) })
    const { start, goal, rows, cols } = lab.getState(), n = rows * cols
    const response = { dijkstra: runOf([start, start + 1, start - 1, goal], [start, goal], n), astar: runOf([start, goal], [start, goal], n) }
    lab.setTrace(response)
    lab.setSpeed(1)
    lab.play()
    lab.tick(4, false)
    expect(lab.view.phase).toBe('path')
    lab.tick(2, false)
    expect(lab.view.phase).toBe('done')
    expect(stats.at(-1)).toMatchObject({ visited: 4, otherVisited: 2, found: true, playing: false })

    onEdit.mockClear()
    lab.setAlgo('astar')
    expect(lab.view).toMatchObject({ phase: 'done', head: 2 })
    expect(onEdit).not.toHaveBeenCalled()
    expect(onlyOther(lab.trace, lab.other)).toEqual([start + 1, start - 1])

    // 움직임을 줄이면 한 번에 끝난 결과가 된다
    lab.play()
    lab.tick(0.016, true)
    expect(lab.view.phase).toBe('done')
  })
})
