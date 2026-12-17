import { describe, it, expect } from 'vitest'
import { polyline, smooth } from '../plots/polyline.js'
import { createTransformPlot } from '../plots/fouriertransform.js'
import { createBezierPlot } from '../plots/bezier.js'
import { createLissajousPlot } from '../plots/lissajous.js'
import { createPendulumPlot } from '../plots/pendulum.js'
import { PRESETS } from '../../lib/bezier.js'
import { firstComps } from '../../lib/fourierLab.js'

const N = 4000
const finite = (a) => a.every(Number.isFinite)

describe('polyline', () => {
  it('spreads points by length and hides the rest on the line', () => {
    const out = new Float32Array(20 * 5), used = polyline(out, 0, 20, [0, 1, 1], [0, 0, 3], 2, 0.25, 4, () => [0.7, -1], 0)
    expect(used).toBe(16)
    for (let i = 0; i < 20; i++) {
      expect(out[i * 5 + 3]).toBeCloseTo(i < 16 ? 0.7 : -0.05, 6)
      expect(out[i * 5] === 1 || out[i * 5 + 1] === 0).toBe(true)
    }
  })

  it('smooth passes through every point and accepts short lists', () => {
    const { xs, ys, m } = smooth([[0, 0], [1, 2], [3, 1]], 4)
    expect(m).toBe(8)
    expect([xs[4], ys[4], xs[8], ys[8]]).toEqual([1, 2, 3, 1])
    expect(smooth([]).m).toBe(0)
    expect(smooth([[5, 6]]).xs[0]).toBe(5)
  })
})

describe('curve pictures', () => {
  it('fourier transform draws before and after the spectrum arrives', () => {
    const p = createTransformPlot(N)
    p.setSignal(firstComps())
    expect(finite(p.build(3, true))).toBe(true)
    p.setSpectrum({ bins: [{ f: 0.5, mag: 0 }, { f: 3, mag: 1 }, { f: 14, mag: 0 }], top: 1, peaks: [3] })
    const a = p.build(3, true)
    expect(a).toHaveLength(N * 5)
    expect(finite(a)).toBe(true)
    expect([...p.live(3, true)]).toEqual([...a.slice(0, p.live(3, true).length)])
  })

  it('bezier hides the polygon and the construction separately', () => {
    const p = createBezierPlot(N), lit = (a) => { let n = 0; for (let i = 3; i < a.length; i += 5) if (a[i] > 0) n++; return n }
    const all = lit(p.live(PRESETS[3], 0.5, { poly: true, cast: true }))
    const poly = lit(p.live(PRESETS[3], 0.5, { poly: true, cast: false })), cast = lit(p.live(PRESETS[3], 0.5, { poly: false, cast: true }))
    expect(poly).toBeGreaterThan(0)
    expect(cast).toBeGreaterThan(0)
    expect(poly + cast).toBe(all)
    for (const d of [2, 3, 4]) expect(finite(p.build(PRESETS[d], PRESETS[d], PRESETS[d], 0.5, { poly: true, cast: true }))).toBe(true)
  })

  it('bezier turns a screen position back into a control point', () => {
    const p = createBezierPlot(N), pr = ([x, y]) => [600 + x * 290, 270 - y * 290]
    const [x, y] = p.toPoint(600, 270 - 0.06 * 290, pr)
    expect(x).toBeCloseTo(0.5, 6)
    expect(y).toBeCloseTo(0.5, 6)
    expect(p.toPoint(-999, 9999, pr)).toEqual([0, 1])
  })

  it('trails accept empty and single-point lists', () => {
    const l = createLissajousPlot(N), d = createPendulumPlot(N)
    for (const t of [[], [[0, 0]], [[0, 0], [0.5, 0.5], [1, 0]]]) {
      expect(finite(l.build(t))).toBe(true)
      expect(finite(d.build(t, t))).toBe(true)
    }
    expect(finite(d.build(null, null))).toBe(true)
  })
})
