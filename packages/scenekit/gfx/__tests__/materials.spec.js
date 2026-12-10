import { describe, it, expect } from 'vitest'
import { fadeState, OFFSET } from '../materials.js'

describe('materials: fadeState and offsets', () => {
  it('draws an opaque material opaque and writing depth at full opacity', () => {
    expect(fadeState({ alpha: 1, glass: false, depthWrite: true }, 1)).toEqual({ opacity: 1, transparent: false, depthWrite: true })
  })

  it('makes a faded material transparent and stops it writing depth', () => {
    expect(fadeState({ alpha: 1, glass: false, depthWrite: true }, 0.5)).toEqual({ opacity: 0.5, transparent: true, depthWrite: false })
  })

  it('keeps glass transparent, multiplies its base alpha and lets it write depth on a full plate', () => {
    const s = fadeState({ alpha: 0.72, glass: true, depthWrite: true }, 1)
    expect(s.opacity).toBeCloseTo(0.72)
    expect(s.transparent).toBe(true)
    expect(s.depthWrite).toBe(true)
    expect(fadeState({ alpha: 0.72, glass: true, depthWrite: true }, 0.5).depthWrite).toBe(false)
    expect(fadeState({ alpha: 1, glass: true, depthWrite: false }, 1).depthWrite).toBe(false)
  })

  it('pulls caps in front of the plate picture and labels in front of caps', () => {
    expect(OFFSET.cap).toBeLessThan(OFFSET.plate)
    expect(OFFSET.label).toBeLessThan(OFFSET.cap)
  })
})
