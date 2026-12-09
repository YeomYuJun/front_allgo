import { describe, it, expect, vi } from 'vitest'
import { createTurnstileWidget } from '../turnstile.js'

function fakeApi() {
  const api = { opts: null, resets: 0, removed: 0 }
  api.render = (_el, opts) => { api.opts = opts; return 'w1' }
  api.reset = () => { api.resets++ }
  api.remove = () => { api.removed++ }
  return api
}

describe('createTurnstileWidget', () => {
  it('returns null without a site key and does not load the script', async () => {
    const load = vi.fn()
    const w = createTurnstileWidget({ siteKey: '', load })
    await w.mount({})
    expect(w.enabled).toBe(false)
    expect(await w.take()).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('hands out each token once and resets the widget for the next one', async () => {
    const api = fakeApi()
    const w = createTurnstileWidget({ siteKey: '1x00000000000000000000AA', load: async () => api })
    await w.mount({})
    expect(api.opts.sitekey).toBe('1x00000000000000000000AA')
    expect(api.opts.appearance).toBe('interaction-only')
    api.opts.callback('XXXX.DUMMY.TOKEN.XXXX')
    expect(await w.take()).toBe('XXXX.DUMMY.TOKEN.XXXX')
    expect(api.resets).toBe(1)
    const next = w.take()
    api.opts.callback('second')
    expect(await next).toBe('second')
  })

  it('gives null after waitMs, after expiry and when the script fails to load', async () => {
    const api = fakeApi()
    const w = createTurnstileWidget({ siteKey: 'k', load: async () => api, waitMs: 10 })
    await w.mount({})
    api.opts.callback('t')
    api.opts['expired-callback']()
    expect(await w.take()).toBeNull()
    const broken = createTurnstileWidget({ siteKey: 'k', load: async () => { throw new Error('blocked') } })
    await broken.mount({})
    expect(await broken.take()).toBeNull()
  })
})
