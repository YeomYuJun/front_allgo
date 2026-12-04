import { describe, it, expect } from 'vitest'
import { createTracer } from '../runtime.js'
import { createReplay, SNAPSHOT_EVERY } from '../replay.js'

/* 프레임 600개: 프레임마다 list 한 칸, 3프레임마다 스칼라, 5프레임마다 배열 뷰 한 칸을 바꾼다 */
function buildTrace() {
  const { __t, envelope } = createTracer()
  const xs = new Array(8).fill(0)
  const expected = [{ xs: xs.slice(), step: undefined, a0: null }]
  __t.view('a', 'array1d', { size: 2 })
  let step, a0 = null
  for (let k = 1; k <= 600; k++) {
    __t.__l(k)
    if (k % 5 === 0) { a0 = k; __t.begin(); __t.set('a', 0, k); xs[k % 8] = k; __t.rec({ xs }); __t.end() }
    else if (k % 3 === 0) { step = k; __t.rec({ step }) }
    else { xs[k % 8] = k; __t.rec({ xs }) }
    expected.push({ xs: xs.slice(), step, a0 })
  }
  return { env: envelope(), expected }
}

function check(r, expected, k) {
  const s = r.at(k)
  expect(s.values.get('xs')?.value ?? new Array(8).fill(0)).toEqual(expected[k].xs)
  expect(s.values.get('step')?.value).toBe(expected[k].step)
  expect(s.views.get('a').values[0]).toBe(expected[k].a0)
}

describe('createReplay', () => {
  const { env, expected } = buildTrace()

  it('rebuilds values and view states around snapshot boundaries', () => {
    const r = createReplay(env)
    expect(r.total).toBe(600)
    for (const k of [0, 1, SNAPSHOT_EVERY - 1, SNAPSHOT_EVERY, SNAPSHOT_EVERY + 1, 2 * SNAPSHOT_EVERY, 600]) check(r, expected, k)
  })

  it('gives the same state when seeking backward after a forward pass', () => {
    const r = createReplay(env)
    check(r, expected, 600)
    for (const k of [SNAPSHOT_EVERY + 1, SNAPSHOT_EVERY - 1, 3, 513, 512, 300]) check(r, expected, k)
  })

  it('does not change the envelope frames while applying patches', () => {
    const before = JSON.stringify(env.frames)
    const r = createReplay(env)
    r.at(600); r.at(10); r.at(400)
    expect(JSON.stringify(env.frames)).toBe(before)
  })

  it('reports what the k-th frame touched and its line', () => {
    const r = createReplay(env)
    expect(r.at(0).touched).toEqual({ views: new Set(), names: new Set() })
    expect(r.line(0)).toBeNull()
    expect(r.at(5).touched).toEqual({ views: new Set(['a']), names: new Set(['xs']) })
    expect(r.at(3).touched).toEqual({ views: new Set(), names: new Set(['step']) })
    expect(r.line(5)).toBe(5)
    expect(r.at(1000).values.get('xs').value).toEqual(expected[600].xs)
  })
})
