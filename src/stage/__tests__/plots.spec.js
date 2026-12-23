import { describe, it, expect } from 'vitest'
import { fill, num, tile } from '../points.js'
import { createSurface, describeDescent, pathPoint, plotterPoints } from '../plots/plotter.js'
import { createFourierPlot } from '../plots/fourier.js'
import { octreePoints, octreeProgress, perPoint } from '../plots/octree.js'

const R = 2, n = 16
const f = (x, y) => x * x - y * y
const grid = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => f((i / n * 2 - 1) * R, (j / n * 2 - 1) * R)))
const surface = createSurface({ z: grid, zMin: -4, zMax: 4 }, 'saddle', R)
const pt = (x, y) => ({ x, y, z: f(x, y) })

describe('points', () => {
  it('fill spreads every point by weight', () => {
    const out = fill(10, [{ w: 1, f: () => [1, 0, 0, 0, 0] }, { w: 3, f: () => [2, 0, 0, 0, 0] }])
    const xs = Array.from({ length: 10 }, (_, i) => out[i * 5])
    expect(xs.filter((x) => x === 1)).toHaveLength(3)
    expect(xs.filter((x) => x === 2)).toHaveLength(7)
  })

  it('num writes a minus sign only for nonzero values and tile stays inside the cell', () => {
    expect(num(-1.234)).toBe('−1.23')
    expect(num(-0.001)).toBe('0.00')
    for (let j = 0; j < 7; j++) for (const v of tile(j, 7)) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(1) }
  })
})

describe('plotter points', () => {
  it('interpolates a quadratic surface between grid points', () => {
    const [x, y, z] = surface.at(0.37, -1.11)
    expect(x).toBeCloseTo(0.37 / R * 1.5, 6)
    expect(y).toBeCloseTo(surface.level(f(0.37, -1.11)), 4)
    expect(z).toBeCloseTo(-1.11 / R * 1.5, 6)
    expect(surface.at(R, -R)[1]).toBeCloseTo(surface.level(0), 6)
  })

  it('path points match the response height at each step', () => {
    const path = [pt(1, 0.1), { x: 0.5, y: 0.2, z: 3 }, pt(0.2, 0.4)]
    expect(pathPoint(surface, path, 1)[1]).toBeCloseTo(surface.level(3), 6)
    expect(pathPoint(surface, path, 1 - 1e-6)[1]).toBeCloseTo(surface.level(3), 3)
  })

  it('keeps the surface points in place when the path arrives later', () => {
    const a = plotterPoints(4000, surface, null), b = plotterPoints(4000, surface, [pt(1, 0.1), pt(0.5, 0.2)])
    expect(a).toHaveLength(4000 * 5)
    expect(b.slice(0, 3000 * 5)).toEqual(a.slice(0, 3000 * 5))
    expect([...b].every(Number.isFinite)).toBe(true)
  })

  it('describes how the descent ended', () => {
    expect(describeDescent({ path: [pt(1, 0), pt(0, 0)], converged: true }, R)).toEqual({ kind: 'converged', steps: 1 })
    expect(describeDescent({ path: [pt(0, 0), pt(1, 0)], converged: false }, R).kind).toBe('diverging')
    expect(describeDescent({ path: [pt(1, 0), pt(0.5, 0)], converged: false }, R).kind).toBe('maxiter')
    expect(describeDescent({ path: [pt(1, 1), pt(0.5, R), pt(0.2, R)], converged: false }, R))
      .toEqual({ kind: 'edge', steps: 2, at: 1, axis: 'y', value: R, stays: true })
  })
})

describe('fourier points', () => {
  it('fourier sums the coefficients of the response', () => {
    const p = createFourierPlot(2000)
    p.set([{ n: 1, a: 1 }, { n: 3, a: 1 / 3 }], 'square')
    expect(p.sum(Math.PI / 2)).toBeCloseTo(2 / 3, 10)
    expect([...p.build()].every(Number.isFinite)).toBe(true)
  })
})

describe('octree points', () => {
  it('lights a fixed number of stage points per data point in insertion order', () => {
    const pts = Array.from({ length: 50 }, (_, i) => [i / 50, 0.5, 0.25])
    const N = 2000, out = octreePoints(N, pts, 3), per = perPoint(N, pts.length)
    expect(out).toHaveLength(N * 5)
    const lit = Array.from({ length: N }, (_, i) => out[i * 5 + 4]).filter((s) => s >= 0)
    expect(lit).toHaveLength(pts.length * per)
    expect(Math.min(...lit)).toBeCloseTo(1.02, 5)
    expect(Math.max(...lit)).toBeLessThan(1.62)
    expect(octreeProgress(25, 50, false)).toBeCloseTo(1.32, 6)
    expect(octreeProgress(25, 50, true)).toBe(3)
  })
})
