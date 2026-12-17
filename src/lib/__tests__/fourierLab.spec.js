import { describe, it, expect } from 'vitest'
import { MAX_COMPS, addComp, centerOfMass, firstComps, readSpectrum, sampleSignal } from '../fourierLab.js'

describe('fourierLab', () => {
  it('center of mass leaves the origin only at the component frequencies', () => {
    const comps = firstComps(), far = (f) => Math.hypot(...centerOfMass(comps, f))
    expect(far(3)).toBeCloseTo(0.5, 6)
    expect(far(7)).toBeCloseTo(0.25, 6)
    expect(far(5)).toBeCloseTo(0, 6)
  })

  it('samples two seconds at 240 per second', () => {
    const { signal, sampleRate } = sampleSignal(firstComps())
    expect(signal).toHaveLength(480)
    expect(signal[0]).toBeCloseTo(1.5, 10)
    expect(sampleRate).toBe(240)
  })

  it('adds an unused frequency up to the limit', () => {
    let list = [{ f: 2, a: 1 }]
    list = addComp(list)
    expect(list[1]).toEqual({ f: 3, a: 0.5 })
    while (list.length < MAX_COMPS) list = addComp(list)
    expect(addComp(list)).toBe(list)
  })

  it('keeps the drawn range and finds the tallest bin', () => {
    const s = readSpectrum({ spectrum: [{ freq: 0, mag: 9 }, { freq: 3, mag: 1 }, { freq: 7, mag: 0.5 }, { freq: 20, mag: 8 }], peaks: [3, 7, 20] })
    expect(s.bins).toHaveLength(2)
    expect([s.top, s.main]).toEqual([1, 3])
    expect(s.peaks).toEqual([3, 7])
  })
})
