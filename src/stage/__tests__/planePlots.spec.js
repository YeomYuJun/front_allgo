import { describe, it, expect } from 'vitest'
import { project } from '../stage.js'
import { planeFromScreen } from '../plots/plane.js'
import { REGIONS, monteCarloPoints, monteCarloProgress } from '../plots/montecarlo.js'
import { createAutomataPlot } from '../plots/automata.js'
import { borderPoints, voronoiPoints } from '../plots/voronoi.js'
import { createFlowPlot } from '../plots/flow.js'

const N = 6000
const lit = (data, pick = () => true) => { let n = 0; for (let i = 0; i < data.length; i += 5) if (data[i + 3] > 0 && pick(i)) n++; return n }

describe('plane', () => {
  it('turns a screen position back into the place on a tilted board', () => {
    const at = (u, v) => [(u - 0.5) * 2, 0, (v - 0.5) * 2], pr = (p) => project(p, [0.2, 0.98, 0.9, 0.04, 0.05], 1200, 540)
    const find = planeFromScreen(pr, at)
    for (const [u, v] of [[0.5, 0.5], [0.1, 0.9], [0.83, 0.27]]) {
      const got = find(...pr(at(u, v)))
      expect(got[0]).toBeCloseTo(u, 6)
      expect(got[1]).toBeCloseTo(v, 6)
    }
  })
})

describe('monte carlo points', () => {
  it('puts every sample on the stage in the order it was drawn', () => {
    const samples = Array.from({ length: 40 }, (_, i) => ({ x: i / 40, y: 0, inside: i % 2 === 0 }))
    const data = monteCarloPoints(N, 'square', samples), order = new Set()
    for (let i = 0; i < data.length; i += 5) if (data[i + 4] > 1) order.add(data[i + 4].toFixed(4))
    expect(data).toHaveLength(N * 5)
    expect(order.size).toBe(40)
    expect(monteCarloProgress(20, 40)).toBeLessThan(monteCarloProgress(21, 40))
  })

  it('every border line lies on the edge of its region', () => {
    for (const { inside, edge } of Object.values(REGIONS)) for (const e of edge) for (const t of [0.2, 0.35, 0.8]) {
      const [x, y] = e.at(t), near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => inside(x + a * 1e-3, y + b * 1e-3))
      expect(new Set(near).size).toBe(2)
    }
  })
})

describe('automata board', () => {
  it('lights born cells brighter than surviving ones and lowers dead ones', () => {
    const plot = createAutomataPlot(N, 2, 2)
    plot.set([[true, true], [false, false]])
    plot.next([[true, false], [true, false]])
    const data = plot.paint(), dots = Math.floor((N - Math.floor(N * 0.1 / 6) * 6) / 4), v = (i) => data[i * dots * 5 + 3], y = (i) => data[i * dots * 5 + 1]
    expect(v(2)).toBeGreaterThan(v(0))
    expect(v(0)).toBeGreaterThan(v(1))
    expect(y(1)).toBeLessThan(0)
    expect(v(3)).toBeLessThan(0)
  })
})

describe('voronoi points', () => {
  const g = 20, sites = [[0.2, 0.5], [0.7, 0.5]]
  const owner = Array.from({ length: g }, () => Array.from({ length: g }, (_, c) => ((c + 0.5) / g < 0.45 ? 0 : 1)))

  it('puts the border at equal distance from both sites', () => {
    for (const metric of ['euclid', 'manhattan']) {
      const border = borderPoints(owner, sites, metric)
      expect(border).toHaveLength(g)
      for (const [x] of border) expect(x).toBeCloseTo(0.45, 6)
    }
  })

  it('draws only the frame when there are no sites', () => {
    const all = lit(voronoiPoints(N, { owner, sites, metric: 'euclid' })), none = lit(voronoiPoints(N, {}))
    expect(none).toBeGreaterThan(0)
    expect(none).toBeLessThan(all / 10)
  })
})

describe('flow trails', () => {
  it('does not draw a line between the old and the new place of a respawned particle', () => {
    const plot = createFlowPlot(N)
    plot.reset([[10, 50]])
    plot.push([[10.6, 50]])
    plot.push([[90, 50]])
    plot.push([[90.6, 50]])
    plot.finish()
    const data = plot.paint(true), x = (i) => (data[i] + 1 / (3.4 / 3.15)) * 50 * (3.4 / 3.15)
    expect(lit(data)).toBeGreaterThan(0)
    expect(lit(data, (i) => x(i) > 12 && x(i) < 88)).toBe(0)
  })
})
