import { describe, it, expect } from 'vitest'
import { aliveAt, boxEdges, boxesOf, createOctreeLab, faintDepth, planePick, searchState, splitEdges } from '../octreeLab.js'

// 평면, 상자당 2개, 직접 정한 점 6개의 트리와 (0.55, 0.7) 탐색
const NODES = {
  parent: [-1, 0, 0, 0, 0, 4, 4, 4, 4],
  octant: [0, 0, 1, 2, 3, 0, 1, 2, 3],
  born: [0, 3, 3, 3, 3, 6, 6, 6, 6],
  firstChild: [1, -1, -1, -1, 5, -1, -1, -1, -1],
}
const step = (type, node, nodes, points, best, radius) => ({ type, node, nodes, points, best, radius })
const STEPS = [
  step('open', 0, [], [], -1, -1),
  step('open', 4, [], [], -1, -1),
  step('scan', 5, [], [4], 4, 0.1118),
  step('scan', 7, [], [3], 4, 0.1118),
  step('prune', -1, [6, 8], [], 4, 0.1118),
  step('scan', 3, [], [2], 4, 0.1118),
  step('prune', -1, [2, 1], [], 4, 0.1118),
]
const BUILD = { points: [[0.2, 0.2], [0.8, 0.3], [0.3, 0.7], [0.7, 0.8], [0.6, 0.6], [0.9, 0.9]], nodes: NODES, depth: 2 }
const SEARCH = { steps: STEPS, nearest: 4, distance: 0.1118, distanceCount: 3, opened: 5, truncated: false }

describe('octree lab', () => {
  it('places boxes from parent and octant', () => {
    const boxes = boxesOf(NODES, 2)
    expect(boxes[0]).toEqual({ min: [0, 0], size: 1, depth: 0 })
    expect(boxes[2]).toEqual({ min: [0.5, 0], size: 0.5, depth: 1 })
    expect(boxes[7]).toEqual({ min: [0.5, 0.75], size: 0.25, depth: 2 })
    expect(boxEdges(boxes[7], 2)).toHaveLength(4)
    expect(boxEdges({ min: [0, 0, 0], size: 1, depth: 0 }, 3)).toHaveLength(12)
    expect(splitEdges({ min: [0, 0, 0], size: 1, depth: 0 }, 3)).toHaveLength(15)
  })

  it('knows which boxes exist after k points', () => {
    expect(aliveAt(NODES, 2).boxes).toHaveLength(1)
    expect(aliveAt(NODES, 3).boxes).toHaveLength(5)
    expect(aliveAt(NODES, 6)).toMatchObject({ boxes: { length: 9 }, leaves: { length: 7 } })
  })

  it('applies search steps', () => {
    expect(searchState(STEPS, 3)).toMatchObject({ best: 4, radius: 0.1118, distanceCount: 1, opened: 3, scanned: [5] })
    expect(searchState(STEPS, 7)).toMatchObject({ distanceCount: 3, opened: 5, pruned: [6, 8, 2, 1] })
  })

  it('limits faint boxes by depth and clamps a pick to the square', () => {
    const boxes = boxesOf(NODES, 2)
    expect(faintDepth(boxes, 100, 2)).toBe(2)
    expect(faintDepth(boxes, 10, 2)).toBe(1)
    expect(faintDepth(boxes, 1, 2)).toBe(-1)
    // 자료의 y 는 화면의 위쪽이다
    expect(planePick([100, 500], [500, 100], 300, 200)).toEqual([0.5, 0.75])
    expect(planePick([100, 500], [500, 100], 0, 900)).toEqual([0, 0])
  })

  it('plays the build, then the search, and shows a new search at once when finished', () => {
    const stats = [], lab = createOctreeLab({ onStat: (s) => stats.push(s) })
    lab.setBuild(BUILD)
    lab.setSearch(SEARCH)
    expect(lab.view.phase).toBe('done')
    lab.setSpeed(1)
    lab.showBuild()
    lab.tick(0.25, false) // 초당 max(속도 * 8, 점 수 / 4) = 8개
    expect(lab.view).toMatchObject({ phase: 'build', built: 2 })
    expect(stats.at(-1).boxes).toBe(1)
    lab.tick(1, false)
    expect(lab.view).toMatchObject({ phase: 'find', step: 0 })
    lab.step()
    lab.step()
    lab.step()
    expect(stats.at(-1)).toMatchObject({ measured: 1, opened: 3, playing: false })
    lab.setSearch(SEARCH, true)
    expect(lab.view.step).toBe(0)
    lab.play()
    lab.tick(0.016, true) // 움직임 줄이기
    expect(lab.view).toMatchObject({ phase: 'done', step: 7 })
    lab.setSearch({ ...SEARCH, steps: STEPS.slice(0, 5) }, true)
    expect(lab.view).toMatchObject({ phase: 'done', step: 5 })
  })
})
