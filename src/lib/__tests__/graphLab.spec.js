import { describe, it, expect, vi } from 'vitest'
import { createGraphEditor, createGraphLab, nameOf, toSegment } from '../graphLab.js'

const TRIANGLE = { nodes: [[0.1, 0.1], [0.9, 0.1], [0.5, 0.9]], edges: [[0, 1, 4], [2, 1, 7], [0, 2, 2]] }

/* 같은 씨앗이면 같은 수열을 내는 난수 */
function seeded(seed = 7) {
  let s = seed
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
}

/* 화면 좌표와 0~1 좌표가 같은 가짜 자리. 노드에서 0.05 안이면 그 노드다 */
const AT = {
  xy: (n) => [n.x, n.y],
  unit: (x, y) => [x, y],
  pick(x, y, graph) {
    const n = graph.nodes.find((m) => Math.hypot(m.x - x, m.y - y) < 0.05)
    if (n) return { node: n.id }
    const e = graph.edges.find((f) => toSegment({ x, y }, graph.nodes[f.u], graph.nodes[f.v]) < 0.02)
    return e ? { edge: [e.u, e.v] } : null
  },
}
const key = (k) => ({ key: k, stopPropagation: vi.fn() })

describe('graph lab', () => {
  it('names nodes by letter and stores an undirected edge once with the smaller id first', () => {
    const g = createGraphLab()
    g.load(TRIANGLE)
    expect(nameOf(2)).toBe('C')
    expect(g.edges).toEqual([{ u: 0, v: 1, w: 4 }, { u: 1, v: 2, w: 7 }, { u: 0, v: 2, w: 2 }])
    expect(g.edge(2, 0)).toEqual({ u: 0, v: 2, w: 2 })
    expect(g.key(2, 0)).toBe('0-2')
    expect(g.setEdge(1, 0, 9)).toBe(true)
    expect(g.edges).toHaveLength(3)
    expect(g.edge(0, 1).w).toBe(9)
    expect(g.toRequest()).toEqual({ nodeCount: 3, edges: [{ u: 0, v: 1, w: 9 }, { u: 1, v: 2, w: 7 }, { u: 0, v: 2, w: 2 }] })
  })

  it('keeps both directions apart in a directed graph and clamps weights to the range', () => {
    const g = createGraphLab({ directed: true, weightMin: -9, weightMax: 9 })
    g.load({ nodes: TRIANGLE.nodes, edges: [[0, 1, 4], [1, 0, -30]] })
    expect(g.edges).toEqual([{ u: 0, v: 1, w: 4 }, { u: 1, v: 0, w: -9 }])
    expect(g.key(1, 0)).toBe('1>0')
    expect(g.setEdge(1, 1, 3)).toBe(false)
    expect(g.setEdge(0, 5, 3)).toBe(false)
  })

  it('removing a node drops its edges and renumbers the nodes after it', () => {
    const onEdit = vi.fn(), g = createGraphLab({ onEdit })
    g.load(TRIANGLE)
    expect(g.removeNode(0)).toBe(true)
    expect(g.nodes.map((n) => n.id)).toEqual([0, 1])
    expect(g.edges).toEqual([{ u: 0, v: 1, w: 7 }])
    expect(g.removeNode(0)).toBe(true)
    expect(g.removeNode(0)).toBe(false)
    expect(onEdit).toHaveBeenLastCalledWith('graph')
  })

  it('refuses nodes past the limit or on top of another node and reports a move apart from a graph change', () => {
    const onEdit = vi.fn(), g = createGraphLab({ maxNodes: 4, maxEdges: 3, onEdit })
    g.load(TRIANGLE)
    expect(g.addNode(0.1, 0.12)).toBe(-1)
    expect(g.addNode(0.5, 0.4)).toBe(3)
    expect(g.addNode(0.9, 0.9)).toBe(-1)
    expect(g.setEdge(3, 0)).toBe(false)
    onEdit.mockClear()
    expect(g.moveNode(3, 2, -1)).toBe(true)
    expect(g.nodes[3]).toEqual({ id: 3, x: 1, y: 0 })
    expect(onEdit).toHaveBeenCalledWith('move')
  })

  it('makes a random graph in one piece within the limits', () => {
    const g = createGraphLab({ maxNodes: 10, maxEdges: 14 })
    g.random(seeded(), 10)
    expect(g.nodes).toHaveLength(10)
    expect(g.edges.length).toBeGreaterThanOrEqual(9)
    expect(g.edges.length).toBeLessThanOrEqual(14)
    expect(g.edges.every((e) => e.u < e.v && e.w >= 1 && e.w <= 20)).toBe(true)
    const seen = new Set([0]), list = [0]
    for (const u of list) for (const e of g.edges) {
      const v = e.u === u ? e.v : e.v === u ? e.u : -1
      if (v >= 0 && !seen.has(v)) { seen.add(v); list.push(v) }
    }
    expect(seen.size).toBe(10)
  })
})

describe('graph editor', () => {
  it('adds a node on empty ground, drags it, links two nodes and changes the picked weight', () => {
    const g = createGraphLab(), onPick = vi.fn()
    g.load(TRIANGLE)
    g.removeEdge(0, 1)
    const ed = createGraphEditor(g, { at: () => AT, onPick })
    ed.down(0.5, 0.4); ed.drag(0.5, 0.5); ed.up()
    expect(g.nodes[3]).toEqual({ id: 3, x: 0.5, y: 0.5 })
    expect(ed.picked).toEqual({ node: 3 })

    ed.setTool('link')
    ed.down(0.1, 0.1); ed.drag(0.5, 0.3)
    expect(ed.marks().rubber).toEqual({ from: 0, x: 0.5, y: 0.3 })
    ed.drag(0.9, 0.1); ed.up()
    expect(g.edge(0, 1)).not.toBeNull()
    expect(ed.picked).toEqual({ edge: [0, 1] })
    expect(ed.setWeight(11)).toBe(true)
    expect(g.edge(0, 1).w).toBe(11)
    expect(onPick).toHaveBeenLastCalledWith({ edge: [0, 1] })

    ed.setTool('erase')
    ed.down(0.5, 0.5)
    expect(g.nodes).toHaveLength(3)
    expect(ed.picked).toBeNull()
  })

  it('edits by keyboard and does nothing while locked', () => {
    const g = createGraphLab()
    g.load({ nodes: TRIANGLE.nodes, edges: [] })
    let locked = false
    const ed = createGraphEditor(g, { at: () => AT, locked: () => locked })
    expect(ed.key(key('x'))).toBe(false)
    ed.key(key('n')); ed.key(key('c')); ed.key(key('n')); ed.key(key('c'))
    expect(ed.picked).toEqual({ edge: [0, 1] })
    const w = g.edge(0, 1).w
    ed.key(key('ArrowUp')); ed.key(key('+')); ed.key(key('-'))
    expect(g.edge(0, 1).w).toBe(w + 1)
    ed.key(key('Enter'))
    expect(g.nodes).toHaveLength(4)
    ed.key(key('ArrowRight'))
    expect(g.nodes[3].x).toBeGreaterThan(0)
    locked = true
    const stop = key('Delete')
    expect(ed.key(stop)).toBe(true)
    expect(stop.stopPropagation).toHaveBeenCalled()
    expect(g.nodes).toHaveLength(4)
    locked = false
    ed.key(key('Delete'))
    expect(g.nodes).toHaveLength(3)
  })
})
