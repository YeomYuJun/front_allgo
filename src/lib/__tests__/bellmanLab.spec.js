import { describe, it, expect, vi } from 'vitest'
import { bellmanSteps, bellmanView, createBellmanLab, floydSteps, floydView, sceneOf, startMatrix, MAX_NODES } from '../bellmanLab.js'

// 노드 4개, 간선 (0, 1, 2), (0, 2, 5), (2, 1, -4), (1, 3, 1), 시작 0 을 손으로 계산한 응답
const EDGES = [{ u: 0, v: 1, w: 2 }, { u: 0, v: 2, w: 5 }, { u: 2, v: 1, w: -4 }, { u: 1, v: 3, w: 1 }]
const step = (edge, candidate, updated) => ({ edge, candidate, updated })
const BELLMAN = {
  rounds: [
    { round: 1, check: false, updates: 4, steps: [step(0, 2, true), step(1, 5, true), step(2, 1, true), step(3, 2, true)] },
    { round: 2, check: false, updates: 0, steps: [step(0, 2, false), step(1, 5, false), step(2, 1, false), step(3, 2, false)] },
  ],
  dist: [0, 1, 5, 2], parent: [-1, 2, 0, 1], negativeCycle: false, cycle: [], relaxations: 8, updates: 4,
}
const FLOYD = {
  start: [[0, 2, 5, null], [null, 0, null, 1], [null, -4, 0, null], [null, null, null, 0]],
  rounds: [
    { k: 0, updates: [] },
    { k: 1, updates: [{ i: 0, j: 3, value: 3 }, { i: 2, j: 3, value: -3 }] },
    { k: 2, updates: [{ i: 0, j: 1, value: 1 }, { i: 0, j: 3, value: 2 }] },
    { k: 3, updates: [] },
  ],
  dist: [[0, 1, 5, 2], [null, 0, null, 1], [null, -4, 0, -3], [null, null, null, 0]], negativeCycle: false, updates: 4,
}

describe('bellman lab', () => {
  it('replays Bellman-Ford rounds into one distance row per round', () => {
    const steps = bellmanSteps(BELLMAN)
    expect(steps).toHaveLength(8)
    const mid = bellmanView(4, EDGES, 0, steps, 3)
    expect(mid.rows).toEqual([[0, null, null, null], [0, 1, 5, null]])
    expect(mid.now).toMatchObject({ u: 2, v: 1, before: 2, candidate: 1, updated: true })
    expect([...mid.changed[1]]).toEqual([1, 2])
    const end = bellmanView(4, EDGES, 0, steps, 8)
    expect(end.rows).toEqual([[0, null, null, null], [0, 1, 5, 2], [0, 1, 5, 2]])
    expect(end.parent).toEqual([-1, 2, 0, 1])
    expect(end).toMatchObject({ round: 2, check: false, relaxations: 8, updates: 4 })
  })

  it('keeps the distances and lists the edges that still relax in the check round', () => {
    const edges = [{ u: 0, v: 1, w: 1 }, { u: 1, v: 2, w: -2 }, { u: 2, v: 1, w: 1 }]
    const steps = [
      { round: 1, check: false, ...step(0, 1, true) },
      { round: 3, check: true, ...step(1, -1, true) },
      { round: 3, check: true, ...step(2, null, false) },
    ]
    const v = bellmanView(3, edges, 0, steps, 3)
    expect(v.rows).toEqual([[0, null, null], [0, 1, null]])
    expect(v.still).toEqual([1])
    expect(v).toMatchObject({ check: true, relaxations: 1, updates: 1 })
  })

  it('replays Floyd-Warshall updates and counts the pairs looked at', () => {
    const steps = floydSteps(FLOYD)
    expect(steps).toHaveLength(8)
    expect(startMatrix(4, EDGES)).toEqual(FLOYD.start)
    const mid = floydView(FLOYD.start, steps, 4)
    expect(mid).toMatchObject({ k: 1, updates: 2, pairs: 16 + 2 * 4 + 3 + 1 })
    expect(mid.m[2][3]).toBe(-3)
    expect([...mid.changed]).toEqual([3, 11])
    const end = floydView(FLOYD.start, steps, steps.length)
    expect(end.m).toEqual(FLOYD.dist)
    expect(end.pairs).toBe(64)
  })

  it('plays a response, switches records without asking again and reports where Dijkstra differs', () => {
    const onEdit = vi.fn(), stats = []
    const lab = createBellmanLab({ onEdit, onStat: (s) => stats.push(s) })
    const first = sceneOf('negative')
    expect(lab.getState()).toMatchObject({ nodes: first.nodes.length, source: 0 })
    expect(lab.getState().edges[3]).toEqual({ u: 2, v: 1, w: -5 })
    expect(first.nodes.length).toBeLessThanOrEqual(MAX_NODES)

    lab.graph.load({ nodes: [[0.1, 0.5], [0.5, 0.1], [0.5, 0.9], [0.9, 0.5]], edges: EDGES.map(({ u, v, w }) => [u, v, w]) })
    expect(onEdit).toHaveBeenCalled()
    lab.setTrace({ bellmanFord: BELLMAN, floydWarshall: FLOYD, dijkstra: [0, 2, 5, 3] })
    lab.setSpeed(1)
    lab.play()
    lab.tick(3, false)
    expect(stats.at(-1)).toMatchObject({ phase: 'run', round: 1, relaxations: 3, updates: 3, negative: null })
    lab.tick(5, false)
    expect(stats.at(-1)).toMatchObject({ phase: 'done', playing: false, round: 2, negative: false })
    expect(stats.at(-1).wrong).toEqual([{ v: 1, right: 1, got: 2 }, { v: 3, right: 2, got: 3 }])

    onEdit.mockClear()
    lab.setAlgo('floyd')
    expect(lab.phase).toBe('done')
    expect(lab.view.m).toEqual(FLOYD.dist)
    expect(stats.at(-1)).toMatchObject({ algo: 'floyd', k: 3, relaxations: 64, updates: 4, negative: false })
    expect(onEdit).not.toHaveBeenCalled()

    // 움직임을 줄이면 한 번에 끝난 결과가 된다
    lab.play()
    lab.tick(0.016, true)
    expect(lab.phase).toBe('done')

    // 자리만 옮기면 다시 계산하지 않고, 간선을 고치면 다시 계산한다
    lab.graph.moveNode(0, 0.2, 0.5)
    expect(onEdit).not.toHaveBeenCalled()
    lab.graph.setEdge(0, 1, 3)
    expect(onEdit).toHaveBeenCalledTimes(1)
    lab.setSource(2)
    expect(lab.getState().source).toBe(2)
    expect(onEdit).toHaveBeenCalledTimes(2)
  })
})
