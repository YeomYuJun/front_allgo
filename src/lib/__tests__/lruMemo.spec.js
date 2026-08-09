import { describe, it, expect, vi } from 'vitest'
import { memoizeAsync } from '../lruMemo.js'

describe('memoizeAsync', () => {
  it('serves a repeated payload from the cache without a second call', async () => {
    const fn = vi.fn().mockResolvedValue({ ok: 1 })
    const memoized = memoizeAsync(fn)
    const a = await memoized({ wave: 'square', N: 8 })
    const b = await memoized({ wave: 'square', N: 8 })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(b).toBe(a)
  })

  it('treats a different payload as a miss', async () => {
    const fn = vi.fn().mockResolvedValue({ ok: 1 })
    const memoized = memoizeAsync(fn)
    await memoized({ N: 8 })
    await memoized({ N: 9 })
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('dedupes identical in-flight requests', async () => {
    let resolve
    const fn = vi.fn(() => new Promise((r) => { resolve = r }))
    const memoized = memoizeAsync(fn)
    const both = Promise.all([memoized({ N: 8 }), memoized({ N: 8 })])
    resolve({ ok: 1 })
    const [a, b] = await both
    expect(fn).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
  })

  it('does not cache failures', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue({ ok: 1 })
    const memoized = memoizeAsync(fn)
    await expect(memoized({ N: 8 })).rejects.toThrow('boom')
    await expect(memoized({ N: 8 })).resolves.toEqual({ ok: 1 })
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('evicts the least recently used entry past the limit', async () => {
    const fn = vi.fn(async (p) => ({ n: p.n }))
    const memoized = memoizeAsync(fn, { limit: 2 })
    await memoized({ n: 1 })
    await memoized({ n: 2 })
    await memoized({ n: 1 }) // 1을 최근 사용으로 올린다
    await memoized({ n: 3 }) // 2가 밀려난다
    expect(fn).toHaveBeenCalledTimes(3)
    await memoized({ n: 1 })
    expect(fn).toHaveBeenCalledTimes(3)
    await memoized({ n: 2 })
    expect(fn).toHaveBeenCalledTimes(4)
  })

  it('forwards extra arguments to the wrapped call', async () => {
    const fn = vi.fn().mockResolvedValue({ ok: 1 })
    const memoized = memoizeAsync(fn)
    const config = { signal: new AbortController().signal }
    await memoized({ N: 8 }, config)
    expect(fn).toHaveBeenCalledWith({ N: 8 }, config)
  })
})
