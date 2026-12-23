import { describe, it, expect } from 'vitest'
import {
  camOf, clipBytes, createCryptoLab, curveTrack, easeCam, exponentsFor, frameOf, nearestOnCurve, nudgeText, pointAt,
  rsaTrack, shaTrack, singular, targetFrame, toData, toScreen,
} from '../cryptoLab.js'

// y² = x³ + 2x + 2 (mod 17), P = (5, 1), k = 3: 두 배 한 번과 더하기 한 번
const CURVE = {
  field: 'finite', a: 2, b: 2, p: 17, k: 3, base: [5, 1], result: [10, 6], doubles: 1, adds: 1, points: [[5, 1], [6, 3], [10, 6]], order: 19,
  steps: [
    { op: 'double', multiple: 2, from: [5, 1], with: [5, 1], third: [6, 14], sum: [6, 3], slope: 13 },
    { op: 'add', multiple: 3, from: [6, 3], with: [5, 1], third: [10, 11], sum: [10, 6], slope: 2 },
  ],
}
// n = 35, e = 5, d = 5, m = 3: 3^5 mod 35 = 33, 33^5 mod 35 = 3
const RSA = {
  n: 35, phi: 24, e: 5, d: 5, m: 3, c: 33, table: [],
  encrypt: [{ op: 'square', exponent: 2, value: 9 }, { op: 'square', exponent: 4, value: 11 }, { op: 'multiply', exponent: 5, value: 33 }],
  decrypt: [{ op: 'square', exponent: 2, value: 4 }, { op: 'square', exponent: 4, value: 16 }, { op: 'multiply', exponent: 5, value: 3 }],
}
const ROOM = [50, 70, 20]

describe('crypto lab', () => {
  it('checks curve inputs', () => {
    expect(singular(0, 0)).toBe(true)
    expect(singular(-3, 2)).toBe(true)
    expect(singular(-1, 1)).toBe(false)
    // 4·8 + 27·4 = 140 = 5 × 28
    expect(singular(2, 2, 5)).toBe(true)
    expect(singular(2, 2, 17)).toBe(false)
    // x³ − x + 1 은 x = −1.3247 의 왼쪽에서 음수다
    expect(nearestOnCurve(-1, 1, 0.5)).toBe(0.5)
    expect(nearestOnCurve(-1, 1, -2)).toBeCloseTo(-1.32, 2)
  })

  it('lists exponents coprime to (p-1)(q-1)', () => {
    expect(exponentsFor(61, 53)).toEqual([7, 11, 17, 19, 23, 29, 31, 37, 41, 43])
    expect(exponentsFor(5, 7)).toEqual([5, 7, 11, 13, 17, 19, 23])
  })

  it('clips text to bytes and changes one character', () => {
    expect(clipBytes('abcdef', 4)).toBe('abcd')
    expect(clipBytes('가나다', 7)).toBe('가나')
    expect(nudgeText('abc')).toBe('abd')
    expect(nudgeText('xyz')).toBe('xya')
    expect(nudgeText('v9')).toBe('v0')
    expect(nudgeText('')).toBe('a')
  })

  it('frames points and maps between data and screen', () => {
    expect(frameOf([[0, 0], [4, 2]])).toEqual({ x: 2, y: 1, w: 4, h: 2 })
    expect(frameOf([[1, 1], null], 3)).toEqual({ x: 1, y: 1, w: 3, h: 3 })
    // 여백을 뺀 자리는 760 × 480. 범위 4 × 2 에 여유 1.4 배: min(760 / 5.6, 480 / 2.8)
    const cam = camOf({ x: 2, y: 1, w: 4, h: 2 }, 800, 600, ROOM)
    expect(cam.k).toBeCloseTo(760 / 5.6, 9)
    expect(toScreen(cam, 800, 600, ROOM, [2, 1])).toEqual([400, 290])
    const s = toScreen(cam, 800, 600, ROOM, [3, 2])
    expect(s[0]).toBeGreaterThan(400)
    expect(s[1]).toBeLessThan(290)
    const back = toData(cam, 800, 600, ROOM, s[0], s[1])
    expect(back[0]).toBeCloseTo(3, 9)
    expect(back[1]).toBeCloseTo(2, 9)
  })

  it('eases the camera by ratio in scale', () => {
    const from = { x: 0, y: 0, k: 1 }, to = { x: 10, y: -4, k: 100 }
    expect(easeCam(from, to, 0)).toEqual(from)
    const half = easeCam(from, to, 0.5)
    expect(half.x).toBe(5)
    expect(half.k).toBeCloseTo(10, 9)
    expect(easeCam(from, to, 1).k).toBeCloseTo(100, 9)
  })

  it('turns a curve response into legs through the third point', () => {
    const t = curveTrack(CURVE)
    expect(t.legs).toHaveLength(2)
    expect(t.legs[0].path).toEqual([[5, 1], [6, 14], [6, 3]])
    expect(t.start).toEqual([5, 1])
    expect(t.home).toEqual({ x: 8.5, y: 8.5, w: 17, h: 17 })
    expect(pointAt(t, 0)).toEqual([5, 1])
    expect(pointAt(t, 0.5)).toEqual([6, 14])
    expect(pointAt(t, 1)).toEqual([6, 3])
    expect(pointAt(t, 2)).toEqual([10, 6])
    expect(pointAt(t, 9)).toEqual([10, 6])
  })

  it('keeps the point in place when a step meets the point at infinity', () => {
    const t = curveTrack({ ...CURVE, result: null, steps: [
      { op: 'double', multiple: 2, from: [5, 1], with: [5, 1], third: null, sum: null, slope: null },
      { op: 'add', multiple: 3, from: null, with: [5, 1], third: null, sum: [5, 1], slope: null },
    ] })
    expect(t.legs[0].path).toEqual([[5, 1], [5, 1]])
    expect(t.legs[1].path).toEqual([[5, 1], [5, 1]])
    expect(t.end.x).toBe(5)
  })

  it('puts RSA values on the line x = m, out to c and back to m', () => {
    const t = rsaTrack(RSA)
    expect(t.legs.map((l) => l.part)).toEqual(['encrypt', 'encrypt', 'encrypt', 'decrypt', 'decrypt', 'decrypt'])
    expect(t.legs[0].path).toEqual([[3, 3], [3, 9]])
    expect(t.legs[3].path).toEqual([[3, 33], [3, 4]])
    expect(t.legs[3].prev).toBe(33)
    expect(pointAt(t, 3)).toEqual([3, 33])
    expect(pointAt(t, 6)).toEqual([3, 3])
  })

  it('joins SHA round states and ends at the digest', () => {
    const rounds = Array.from({ length: 65 }, (_, i) => ({ hex: `r${i}`, x: i / 100, y: 1 - i / 100 }))
    const t = shaTrack({ rounds, digest: { hex: 'd', x: 0.9, y: 0.9 }, other: null, changedBits: -1 })
    expect(t.legs).toHaveLength(65)
    expect(t.legs[0].round).toBe(1)
    expect(t.legs[63].path[1][0]).toBeCloseTo(0.64, 9)
    expect(t.legs[63].path[1][1]).toBeCloseTo(0.36, 9)
    expect(t.legs[64].final).toBe(true)
    expect(pointAt(t, 65)).toEqual([0.9, 0.9])
    expect(t.end).toEqual(t.home)
  })

  it('aims the camera at the whole, the current step, or the result', () => {
    const t = curveTrack(CURVE)
    expect(targetFrame(t, { pos: 0.4, phase: 'run' }, false)).toEqual(t.home)
    expect(targetFrame(t, { pos: 0, phase: 'ready' }, true)).toEqual(t.home)
    expect(targetFrame(t, { pos: 2, phase: 'done' }, true)).toEqual(t.end)
    // 첫 단계의 점은 (5, 1), (6, 14), (6, 3). 폭은 가장 좁은 폭 17 × 0.6 으로 넓어진다
    const f = targetFrame(t, { pos: 0.4, phase: 'run' }, true)
    expect(f.x).toBe(5.5)
    expect(f.y).toBe(7.5)
    expect(f.w).toBeCloseTo(10.2, 9)
    expect(f.h).toBe(13)
  })

  it('plays, steps and resets', () => {
    let stat = null
    const lab = createCryptoLab({ onStat: (s) => { stat = s } })
    expect(stat.phase).toBe('idle')
    lab.setTrack(rsaTrack(RSA))
    expect(stat.phase).toBe('done')
    expect(stat.step).toBe(6)

    lab.run()
    expect(stat).toMatchObject({ phase: 'run', playing: true, step: 0 })
    expect(stat.now.value).toBe(9)
    // 속도 4, pace 1.5 면 초당 1.5 단계
    lab.setSpeed(4)
    lab.tick(1, false)
    expect(lab.view.pos).toBeCloseTo(1.5, 9)
    expect(stat.step).toBe(1)
    expect(stat.last.value).toBe(9)
    lab.step()
    expect(stat).toMatchObject({ playing: false, step: 2 })
    lab.play()
    lab.tick(100, false)
    expect(stat).toMatchObject({ phase: 'done', playing: false, step: 6 })
    expect(stat.now).toBe(null)

    lab.reset()
    expect(lab.view).toEqual({ pos: 0, phase: 'ready' })
    lab.step()
    expect(stat).toMatchObject({ phase: 'run', step: 1 })
    lab.run()
    lab.tick(0.01, true)
    expect(stat.phase).toBe('done')

    lab.setTrack(rsaTrack(RSA), true)
    expect(stat).toMatchObject({ phase: 'run', playing: true, step: 0 })
  })
})
