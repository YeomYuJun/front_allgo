import { describe, it, expect, vi } from 'vitest'
import { createMstLab, layoutForest, sceneOf } from '../mstLab.js'

// 직접 쓴 삼각형 A-B(1), B-C(2), A-C(3) 과 그 응답
const TRIANGLE = { nodes: [[0.1, 0.1], [0.9, 0.1], [0.5, 0.9]], edges: [[0, 1, 1], [1, 2, 2], [0, 2, 3]] }
const RESPONSE = {
  kruskal: {
    steps: [
      { edge: 0, accepted: true, findU: [0], findV: [1], parent: [0, 0, 2] },
      { edge: 1, accepted: true, findU: [1, 0], findV: [2], parent: [0, 0, 0] },
    ],
    total: 3, accepted: 2,
  },
  prim: {
    steps: [
      { edge: -1, node: 0, candidates: [] },
      { edge: 0, node: 1, candidates: [0, 2] },
      { edge: 1, node: 2, candidates: [1, 2] },
    ],
    total: 3, accepted: 2,
  },
  components: 1,
}

function triangleLab(o = {}) {
  const lab = createMstLab(o)
  lab.graph.load(TRIANGLE)
  return lab
}

describe('mst lab', () => {
  it('lays a parent array out as trees with roots on the top row', () => {
    const { at, wide, deep } = layoutForest([0, 0, 0, 2, 4])
    expect([wide, deep]).toEqual([3, 2])
    expect(at.map(([, d]) => d)).toEqual([0, 1, 1, 2, 0])
    expect(at[2][0]).toBeCloseTo(0.5)
    expect(at[3][0]).toBeCloseTo(0.5)
    expect(at[0][0]).toBeCloseTo(1 / 3)
    expect(at[4][0]).toBeCloseTo(2.5 / 3)
  })

  it('starts on the roads example and sends the graph with the start node and compression', () => {
    const lab = createMstLab()
    const req = lab.getState()
    expect(req.nodeCount).toBe(sceneOf('roads').nodes.length)
    expect(req.edges).toHaveLength(sceneOf('roads').edges.length)
    expect([req.start, req.compress]).toEqual([0, true])
  })

  it('replays Kruskal in two scenes per edge and Prim in one, switching without asking again', () => {
    const stats = [], lab = triangleLab({ onStat: (s) => stats.push(s) })
    const last = () => stats.at(-1)
    lab.getState()
    lab.setTrace(RESPONSE)

    lab.step()
    expect(lab.view().edges.get('0-1')).toBe('active')
    expect(lab.view().pathB).toEqual([1])
    expect(last().now.stage).toBe('find')

    lab.step()
    expect(lab.view().edges.get('0-1')).toBe('path')
    expect(lab.view().joined).toEqual([1, 0])
    expect(lab.view().parent).toEqual([0, 0, 2])
    expect([last().accepted, last().rejected, last().total, last().height]).toEqual([1, 0, 1, 1])

    lab.step(); lab.step()
    expect(last().phase).toBe('done')
    expect([last().accepted, last().total]).toEqual([2, 3])
    expect(lab.view().joined).toBeNull()

    lab.setAlgo('prim')
    expect(last().phase).toBe('done')
    expect([last().total, last().rejected, last().height]).toEqual([3, null, null])
    expect([...lab.view().edges.values()]).toEqual(['path', 'path'])

    lab.reset()
    expect(lab.view().nodes.get(0)).toBe('candidate')
    lab.step(); lab.step()
    expect(lab.view().candidates).toEqual([{ u: 0, v: 1, w: 1, chosen: true }, { u: 0, v: 2, w: 3, chosen: false }])
    expect(lab.view().edges.get('0-2')).toBe('candidate')
    expect(lab.view().edges.get('0-1')).toBe('active')
    expect(last().now.candidates).toBe(2)
  })

  it('asks again after a graph or setting change but not after a node only moved', () => {
    const onEdit = vi.fn(), lab = triangleLab({ onEdit })
    onEdit.mockClear()
    const before = lab.version
    lab.graph.moveNode(0, 0.2, 0.2)
    expect(onEdit).not.toHaveBeenCalled()
    expect(lab.version).toBeGreaterThan(before)
    lab.graph.setEdge(0, 1, 9)
    expect(onEdit).toHaveBeenCalledTimes(1)
    lab.setCompress(true)
    lab.setStart(2)
    expect(onEdit).toHaveBeenCalledTimes(2)
    lab.graph.removeNode(2)
    expect(lab.getState().start).toBe(1)
  })
})
