import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'

const series = vi.fn()

vi.mock('../../services/fourierApi.js', () => ({
  series: (...args) => series(...args),
  transform: vi.fn(),
}))

vi.mock('../../composables/useThreeViewport.js', () => ({
  useThreeViewport: (_hostRef, opts) => {
    const manager = {
      controls: { enabled: true },
      scene: { add() {} },
      setCustomUpdateFunction() {},
    }
    opts.onReady(manager)
    return { getSceneManager: () => manager }
  },
}))

const Fourier = (await import('../Fourier.vue')).default

const Stub = { template: '<div />' }

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: Stub }],
  })
}

let wrapper

async function mountLab() {
  const router = makeRouter()
  router.push('/fourier')
  await router.isReady()
  wrapper = mount(Fourier, { global: { plugins: [router] } })
  await vi.advanceTimersByTimeAsync(0)
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers()
  series.mockReset()
  series.mockResolvedValue({ harmonics: [{ n: 1, a: 1 }] })
})

afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
})

describe('Fourier series requests', () => {
  it('fetches once on mount', async () => {
    await mountLab()
    expect(series).toHaveBeenCalledTimes(1)
  })

  it('collapses an N slider drag into a single extra request', async () => {
    await mountLab()
    const n = wrapper.findAll('input[type=range]')[0]
    for (let v = 2; v <= 12; v++) {
      n.element.value = String(v)
      await n.trigger('input')
    }
    await vi.advanceTimersByTimeAsync(400)
    expect(series).toHaveBeenCalledTimes(2)
    expect(series).toHaveBeenLastCalledWith({ wave: 'square', N: 12 })
  })

  it('ignores a stale response that resolves after a newer one', async () => {
    await mountLab()
    let resolveStale
    series.mockReset()
    series.mockImplementationOnce(() => new Promise((r) => { resolveStale = r }))
    series.mockResolvedValue({ harmonics: [{ n: 1, a: 1 }, { n: 3, a: 0.3 }] })

    const n = wrapper.findAll('input[type=range]')[0]
    n.element.value = '5'
    await n.trigger('input')
    await vi.advanceTimersByTimeAsync(400)

    n.element.value = '9'
    await n.trigger('input')
    await vi.advanceTimersByTimeAsync(400)

    resolveStale({ harmonics: [{ n: 1, a: 1 }, { n: 3, a: 0.3 }, { n: 5, a: 0.2 }] })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.text()).toContain('2 harmonics')
  })
})
