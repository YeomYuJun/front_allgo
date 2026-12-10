import { describe, it, expect } from 'vitest'
import { stackPlates } from '../motion.js'

const origin = { x: 0, y: 0 }

describe('stackPlates', () => {
  it('pushes a plate down when the one above overlaps it or lifts toward it', () => {
    // 위 판 아래 끝 110, 아래 판 위 끝 100: 10px 겹친다
    const boxes = [{ x: 0, y: 0, w: 200, h: 110 }, { x: 0, y: 100, w: 200, h: 60 }]
    const m = stackPlates(boxes, new Set(), new Map(), origin, 0.01, () => 0, 0.26)
    expect([...m.keys()]).toEqual([1])
    // 겹친 10px + 간격 4px 만큼 내린다
    expect(m.get(1).y).toBeCloseTo(-(130 + 14) * 0.01)
    // 위 판의 칸이 40px 떠오르면 40 x tan(0.26) 만큼 더 내린다
    const lifted = stackPlates(boxes, new Set(), new Map(), origin, 0.01, (l) => (l === 0 ? 40 : 0), 0.26)
    expect(lifted.get(1).y).toBeCloseTo(-(130 + 14 + 40 * Math.tan(0.26)) * 0.01)
  })

  it('leaves plates alone when they are far enough, side by side or lying', () => {
    const far = [{ x: 0, y: 0, w: 200, h: 100 }, { x: 0, y: 140, w: 200, h: 60 }]
    expect(stackPlates(far, new Set(), new Map(), origin, 0.01, () => 0, 0.26).size).toBe(0)
    const side = [{ x: 0, y: 0, w: 100, h: 100 }, { x: 120, y: 50, w: 100, h: 100 }]
    expect(stackPlates(side, new Set(), new Map(), origin, 0.01, () => 0, 0.26).size).toBe(0)
    const lying = [{ x: 0, y: 0, w: 200, h: 110 }, { x: 0, y: 100, w: 200, h: 60 }]
    expect(stackPlates(lying, new Set([0]), new Map(), origin, 0.01, () => 0, 0.26).size).toBe(0)
  })
})
