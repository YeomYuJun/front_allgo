import { describe, it, expect } from 'vitest'
import { ALGOS, SORTS, ALL_LABS } from '../landingAlgorithms.js'

const ROUTES = [
  '/plotter', '/fourier', '/fractal', '/monte-carlo', '/bezier',
  '/flow', '/cellular-automata', '/lissajous', '/double-pendulum', '/voronoi',
  '/breadth-first-search', '/dynamic-programming', '/depth-first-search', '/greedy',
  '/fourier-transform', '/sorting',
]

describe('landingAlgorithms', () => {
  it('lists 15 algorithms with dft as a sub-entry of fourier', () => {
    expect(ALGOS).toHaveLength(15)
    expect(ALGOS.map((a) => a.idx)).toEqual(
      ['01', '02', '02-1', '03', '04', '05', '06', '07', '08', '09', '10', 'C1', 'C2', 'C3', 'C4'],
    )
    const dft = ALGOS.find((a) => a.key === 'fouriertransform')
    expect(dft.sub).toBe(true)
    expect(ALGOS[ALGOS.indexOf(dft) - 1].key).toBe('fourier')
  })

  it('applies domain themes: classic four and fourier/dft/lissajous cyan, montecarlo and sorting amber, rest lime fallback', () => {
    const classics = ALGOS.filter((a) => a.classic)
    expect(classics.map((a) => a.key)).toEqual(['bfs', 'dp', 'dfs', 'greedy'])
    for (const a of classics) {
      expect(a.theme).toBe('cyan')
      expect(['bfs', 'dp', 'dfs', 'greedy']).toContain(a.draw)
      expect(a.cardDesc).toBeTruthy()
    }
    expect(ALGOS.find((a) => a.key === 'montecarlo').theme).toBe('amber')
    expect(SORTS[0].theme).toBe('amber')
    const waves = ['fourier', 'fouriertransform', 'lissajous']
    for (const k of waves) expect(ALGOS.find((a) => a.key === k).theme).toBe('cyan')
    for (const a of ALGOS.filter((x) => !x.classic && x.key !== 'montecarlo' && !waves.includes(x.key))) {
      expect(a.theme).toBeUndefined()
    }
  })

  it('keeps sorting in its own section list', () => {
    expect(SORTS).toHaveLength(1)
    expect(SORTS[0].route).toBe('/sorting')
    expect(ALGOS.some((a) => a.key === 'sorting')).toBe(false)
  })

  it('ALL_LABS covers algorithms plus sorts', () => {
    expect(ALL_LABS).toHaveLength(ALGOS.length + SORTS.length)
  })

  it('every entry has required non-empty fields', () => {
    for (const a of ALL_LABS) {
      expect(a.key).toBeTruthy()
      expect(a.name).toBeTruthy()
      expect(a.eq).toBeTruthy()
      expect(a.desc).toBeTruthy()
      expect(a.route).toBeTruthy()
      expect(Array.isArray(a.tags)).toBe(true)
    }
  })

  it('routes are within the known whitelist', () => {
    for (const a of ALL_LABS) expect(ROUTES).toContain(a.route)
  })

  it('keys are unique', () => {
    const keys = ALL_LABS.map((a) => a.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
