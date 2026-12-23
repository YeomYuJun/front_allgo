import { describe, it, expect } from 'vitest'
import { ALL_LABS } from '../landingAlgorithms.js'
import { HOME_KEYS } from '../../stage/homeViews.js'

const ROUTES = [
  '/plotter', '/fourier', '/fractal', '/monte-carlo', '/bezier',
  '/flow', '/cellular-automata', '/lissajous', '/double-pendulum', '/voronoi',
  '/breadth-first-search', '/dynamic-programming', '/depth-first-search', '/greedy',
  '/fourier-transform', '/sorting', '/dijkstra-a-star', '/octree',
  '/cryptography',
  '/bellman-ford-floyd-warshall',
  '/segment-tree',
  '/backtracking',
  '/kruskal-prim',
]

describe('landingAlgorithms', () => {
  it('lists every lab once with the classic nine at the end', () => {
    expect(ALL_LABS.map((a) => a.route).sort()).toEqual([...ROUTES].sort())
    expect(new Set(ALL_LABS.map((a) => a.key)).size).toBe(ALL_LABS.length)
    expect(ALL_LABS.slice(-9).map((a) => a.key)).toEqual(['bfs', 'pathfinding', 'bellman', 'dp', 'segtree', 'dfs', 'backtracking', 'greedy', 'mst'])
    expect(ALL_LABS.filter((a) => a.classic)).toHaveLength(9)
  })

  it('home views follow the list order after the hero', () => {
    expect(HOME_KEYS).toEqual(['hero', ...ALL_LABS.map((a) => a.key)])
  })

  it('every entry has a name, a description and an equation string', () => {
    for (const a of ALL_LABS) {
      expect(a.name).toBeTruthy()
      expect(a.desc).toBeTruthy()
      expect(typeof a.eq).toBe('string')
    }
  })
})
