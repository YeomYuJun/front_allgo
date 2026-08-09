import { describe, it, expect, vi, afterEach } from 'vitest'
import apiClient, { createRequestSlot, isCanceled } from '../api'

const rejectHandler = () => apiClient.interceptors.response.handlers[0].rejected

function canceledError() {
  return Object.assign(new Error('canceled'), { code: 'ERR_CANCELED', name: 'CanceledError' })
}

describe('createRequestSlot', () => {
  it('aborts the previous signal when a newer request takes the slot', () => {
    const slot = createRequestSlot()
    const first = slot.signal()
    const second = slot.signal()
    expect(first.aborted).toBe(true)
    expect(second.aborted).toBe(false)
  })

  it('cancel() aborts the in-flight signal', () => {
    const slot = createRequestSlot()
    const signal = slot.signal()
    slot.cancel()
    expect(signal.aborted).toBe(true)
  })

  it('cancel() on an idle slot is a no-op', () => {
    expect(() => createRequestSlot().cancel()).not.toThrow()
  })
})

describe('isCanceled', () => {
  it('recognises an aborted axios request', () => {
    expect(isCanceled(canceledError())).toBe(true)
  })

  it('does not swallow real failures', () => {
    expect(isCanceled(new Error('boom'))).toBe(false)
  })
})

describe('api error interceptor', () => {
  const listeners = []
  function onApiError(fn) {
    window.addEventListener('agm:api-error', fn)
    listeners.push(fn)
  }
  afterEach(() => {
    listeners.splice(0).forEach((fn) => window.removeEventListener('agm:api-error', fn))
    vi.restoreAllMocks()
  })

  it('stays silent when a request was superseded and aborted', async () => {
    const toast = vi.fn()
    onApiError(toast)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = canceledError()
    await expect(rejectHandler()(err)).rejects.toBe(err)
    expect(toast).not.toHaveBeenCalled()
    expect(spy).not.toHaveBeenCalled()
  })

  it('still reports real failures to the global toast', async () => {
    const toast = vi.fn()
    onApiError(toast)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = { response: { status: 500 }, config: { url: '/algorithms/sort/run' }, message: 'boom' }
    await expect(rejectHandler()(err)).rejects.toBe(err)
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast.mock.calls[0][0].detail.message).toContain('500')
  })
})
