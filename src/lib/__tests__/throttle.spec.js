import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createThrottle } from '../throttle.js'

describe('createThrottle', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('runs the first call immediately', () => {
    const fn = vi.fn()
    createThrottle(fn, 100).call()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('collapses a burst inside the window into one trailing call', () => {
    const fn = vi.fn()
    const t = createThrottle(fn, 100)
    for (let i = 0; i < 20; i++) t.call()
    expect(fn).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('lets calls spaced beyond the window through immediately', () => {
    const fn = vi.fn()
    const t = createThrottle(fn, 100)
    t.call()
    vi.advanceTimersByTime(150)
    t.call()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('flush() commits a pending trailing call right away', () => {
    const fn = vi.fn()
    const t = createThrottle(fn, 100)
    t.call()
    t.call()
    t.flush()
    expect(fn).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('flush() with nothing pending does not fire', () => {
    const fn = vi.fn()
    const t = createThrottle(fn, 100)
    t.call()
    t.flush()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('cancel() drops the pending call', () => {
    const fn = vi.fn()
    const t = createThrottle(fn, 100)
    t.call()
    t.call()
    t.cancel()
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
