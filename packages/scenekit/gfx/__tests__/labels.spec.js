import { describe, it, expect } from 'vitest'
import { project, screenLength, detailLevel, labelBox, placeLabels } from '../labels.js'

// 단위 행렬: 세계 좌표가 그대로 정규화 좌표가 된다
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
// w 를 -z 로 두는 원근 행렬(카메라가 원점에서 -z 를 본다)
const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0]

describe('project', () => {
  it('maps normalized coordinates to screen pixels with the origin at the top left', () => {
    expect(project([0, 0, 0], I, 200, 100)).toMatchObject({ x: 100, y: 50, inside: true })
    expect(project([-1, 1, 0], I, 200, 100)).toMatchObject({ x: 0, y: 0, inside: true })
    expect(project([1, -1, 0], I, 200, 100)).toMatchObject({ x: 200, y: 100 })
  })

  it('marks points outside the screen or behind the camera', () => {
    expect(project([2, 0, 0], I, 200, 100).inside).toBe(false)
    const behind = project([0, 0, 1], P, 200, 100)
    expect(behind.inside).toBe(false)
    expect(Number.isFinite(behind.x)).toBe(false)
  })

  it('divides by w so farther points move toward the center', () => {
    const near = project([0.5, 0, -1], P, 200, 100), far = project([0.5, 0, -2], P, 200, 100)
    expect(near.x).toBeCloseTo(150)
    expect(far.x).toBeCloseTo(125)
  })
})

describe('screenLength and detailLevel', () => {
  it('measures a world segment in screen pixels', () => {
    expect(screenLength([-0.5, 0, 0], [0.5, 0, 0], I, 200, 100)).toBeCloseTo(100)
    expect(screenLength([0, 0, 1], [0.5, 0, -1], P, 200, 100)).toBe(0)
  })

  it('chooses none, value or full by projected size', () => {
    expect(detailLevel(5)).toBe(0)
    expect(detailLevel(20)).toBe(1)
    expect(detailLevel(80)).toBe(2)
    expect(detailLevel(NaN)).toBe(0)
    expect(detailLevel(30, { small: 10, full: 30 })).toBe(2)
  })
})

describe('placeLabels', () => {
  const item = (id, x, y, extra = {}) => ({ id, x, y, w: 20, h: 10, depth: 0, inside: true, ...extra })

  it('drops the lower priority label when two overlap', () => {
    const kept = placeLabels([item('a', 50, 50), item('b', 55, 52, { priority: 1 })])
    expect(kept.map((k) => k.id)).toEqual(['b'])
  })

  it('keeps the nearer label when priorities tie, then orders by id', () => {
    expect(placeLabels([item('far', 50, 50, { depth: 0.5 }), item('near', 52, 50, { depth: 0.1 })]).map((k) => k.id)).toEqual(['near'])
    expect(placeLabels([item('b', 50, 50), item('a', 52, 50)]).map((k) => k.id)).toEqual(['a'])
  })

  it('keeps separated labels and drops ones outside the screen or not projected', () => {
    const kept = placeLabels([item('a', 20, 20), item('b', 80, 20), item('c', 5, 20), item('d', 50, 50, { inside: false }), item('e', NaN, 3)], { W: 100, H: 100 })
    expect(kept.map((k) => k.id).sort()).toEqual(['a', 'b'])
  })

  it('places above and below anchors off the point', () => {
    const above = labelBox({ x: 50, y: 50, w: 20, h: 10, anchor: 'above' })
    const below = labelBox({ x: 50, y: 50, w: 20, h: 10, anchor: 'below' })
    expect(above.y1).toBeLessThan(50)
    expect(below.y0).toBeGreaterThan(50)
    expect(placeLabels([item('a', 50, 50, { anchor: 'above' }), item('b', 50, 50, { anchor: 'below' })]).length).toBe(2)
  })
})
