import { describe, it, expect } from 'vitest'
import { ALL_LABS } from '../landingAlgorithms.js'

const ROUTES = [
  '/plotter', '/fourier', '/fractal', '/monte-carlo', '/bezier',
  '/flow', '/cellular-automata', '/lissajous', '/double-pendulum', '/voronoi',
  '/breadth-first-search', '/dynamic-programming', '/depth-first-search', '/greedy',
  '/fourier-transform', '/sorting',
]

describe('landingAlgorithms', () => {
  it('lists every lab once with the classic four at the end', () => {
    expect(ALL_LABS.map((a) => a.route).sort()).toEqual([...ROUTES].sort())
    expect(new Set(ALL_LABS.map((a) => a.key)).size).toBe(ALL_LABS.length)
    expect(ALL_LABS.slice(-4).map((a) => a.key)).toEqual(['bfs', 'dp', 'dfs', 'greedy'])
    expect(ALL_LABS.filter((a) => a.classic)).toHaveLength(4)
  })

  it('every entry has a name, a description and an equation string', () => {
    for (const a of ALL_LABS) {
      expect(a.name).toBeTruthy()
      expect(a.desc).toBeTruthy()
      expect(typeof a.eq).toBe('string')
    }
  })
})
