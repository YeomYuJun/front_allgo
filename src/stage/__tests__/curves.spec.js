import { describe, it, expect } from 'vitest'
import { polyline, smooth } from '../plots/polyline.js'
import { createTransformPlot } from '../plots/fouriertransform.js'
import { createFourierPlot } from '../plots/fourier.js'
import { createLissajousPlot } from '../plots/lissajous.js'
import { createPendulumPlot } from '../plots/pendulum.js'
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

  it('fourier series spreads the front wave by length only when asked', () => {
    const p = createFourierPlot(N)
    p.set([{ n: 1, a: 1.27 }, { n: 3, a: 0.42 }, { n: 5, a: 0.25 }], 'square')
    expect([...p.build({ t: 2, even: false })]).toEqual([...p.build({ t: 2 })])
    expect(finite(p.build({ t: 2, even: true }))).toBe(true)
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
