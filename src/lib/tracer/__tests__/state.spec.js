import { describe, it, expect } from 'vitest'
import { createTracer } from '../runtime.js'

// 뷰 하나를 기록한 뒤 actual 과 대조한 결과(meta.verify 의 항목)
function verifyWith(build, actual) {
  const { __t, envelope } = createTracer({ sample: 0 })
  __t.__l(1)
  build(__t)
  __t.__verify('v', actual)
  return envelope().meta.verify.find((r) => r.id === 'v')
}

describe('compareState for a map view bound to an array', () => {
  const tree = () => { const a = new Array(100001).fill(0); a[1] = 5; a[2] = 3; a[4] = 7; return a }
  const putAll = (t) => { t.view('v', 'map', {}); t.put('v', 1, 5); t.put('v', 2, 3); t.put('v', 4, 7) }

  it('passes when the non-empty cells match the recorded keys and values', () => {
    expect(verifyWith(putAll, tree())).toEqual({ id: 'v', ok: true })
    expect(verifyWith(putAll, Int32Array.from(tree().slice(0, 10)))).toEqual({ id: 'v', ok: true })
  })

  it('accepts a key put with an empty value when the cell is empty too', () => {
    const r = verifyWith((t) => { putAll(t); t.put('v', 9, 0) }, tree())
    expect(r.ok).toBe(true)
  })

  it('fails on a non-empty cell missing in the view, a wrong value, or a key outside the array', () => {
    const extra = tree(); extra[8] = 1
    expect(verifyWith(putAll, extra).reason).toContain('key 8 missing in view')
    const changed = tree(); changed[2] = 4
    expect(verifyWith(putAll, changed).reason).toContain('v[2]: actual 4, view has 3')
    expect(verifyWith((t) => { putAll(t); t.put('v', 200000, 1) }, tree()).reason).toContain('is not an index of the array')
  })
})

describe('compareState for an array1d view', () => {
  it('fails when the bound array is one longer than shape.size', () => {
    const heights = [0, 2, 1, 3]
    const r = verifyWith((t) => { t.view('v', 'array1d', { size: 3, fill: 0 }); t.set('v', 0, 2); t.set('v', 1, 1); t.set('v', 2, 3) }, heights)
    expect(r).toEqual({ id: 'v', ok: false, reason: 'v: length 4, view has 3' })
  })
})
