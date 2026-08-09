import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'

const surface = vi.fn()
const descend = vi.fn()

vi.mock('../../services/plotterApi.js', () => ({
  surface: (...args) => surface(...args),
  descend: (...args) => descend(...args),
}))

vi.mock('../../composables/useThreeViewport.js', () => ({
  useThreeViewport: (_hostRef, opts) => {
    const manager = {
      controls: { enablePan: true },
      scene: { add() {} },
      renderer: { domElement: document.createElement('canvas') },
      camera: {},
      setCustomUpdateFunction() {},
    }
    opts.onReady(manager)
    return { getSceneManager: () => manager }
  },
}))

const Plotter = (await import('../Plotter.vue')).default

const Stub = { template: '<div />' }

function surfaceData(n = 4) {
  const z = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => i + j))
  return { z, zMin: 0, zMax: 2 * n, critical: { x: 0, y: 0, z: 0 } }
}

function descentData() {
  return {
    path: [
      { step: 0, x: 1, y: 1, z: 2, gradientX: 0.5, gradientY: 0.5 },
      { step: 1, x: 0.5, y: 0.5, z: 1, gradientX: 0.1, gradientY: 0.1 },
    ],
    converged: true,
  }
}

let wrapper

async function mountLab() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: Stub }],
  })
  router.push('/plotter')
  await router.isReady()
  wrapper = mount(Plotter, { global: { plugins: [router] } })
  await vi.advanceTimersByTimeAsync(300)
  return wrapper
}

const sliders = () => wrapper.findAll('input[type=range]')

async function dragSlider(idx, values) {
  const el = sliders()[idx]
  for (const v of values) {
    el.element.value = String(v)
    await el.trigger('input')
  }
  return el
}

beforeEach(() => {
  vi.useFakeTimers()
  surface.mockReset()
  descend.mockReset()
  surface.mockResolvedValue(surfaceData())
  descend.mockResolvedValue(descentData())
})

afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
})

describe('Plotter surface requests', () => {
  it('fetches the surface once on mount', async () => {
    await mountLab()
    expect(surface).toHaveBeenCalledTimes(1)
  })

  it('collapses a resolution drag into a single extra surface request', async () => {
    await mountLab()
    surface.mockClear()

    await dragSlider(1, [18, 20, 22, 24, 26, 28, 30, 32])
    await vi.advanceTimersByTimeAsync(400)

    expect(surface).toHaveBeenCalledTimes(1)
    expect(surface.mock.calls[0][0].resolution).toBe(32)
  })

  it('collapses a domain range drag into a single extra surface request', async () => {
    await mountLab()
    surface.mockClear()

    await dragSlider(0, [2.2, 2.4, 2.6, 2.8, 3])
    await vi.advanceTimersByTimeAsync(400)

    expect(surface).toHaveBeenCalledTimes(1)
    expect(surface.mock.calls[0][0].range).toBe(3)
  })
})

describe('Plotter descent preview cancellation', () => {
  it('aborts the in-flight preview when a newer one supersedes it', async () => {
    await mountLab()
    descend.mockReset()
    descend.mockImplementation(() => new Promise(() => {}))

    await dragSlider(4, [0.1])
    await vi.advanceTimersByTimeAsync(300)
    await dragSlider(4, [0.2])
    await vi.advanceTimersByTimeAsync(300)

    expect(descend).toHaveBeenCalledTimes(2)
    expect(descend.mock.calls[0][1].signal.aborted).toBe(true)
    expect(descend.mock.calls[1][1].signal.aborted).toBe(false)
  })

  it('aborts the pending preview on Reset', async () => {
    await mountLab()
    descend.mockReset()
    descend.mockImplementation(() => new Promise(() => {}))

    await dragSlider(4, [0.1])
    await vi.advanceTimersByTimeAsync(300)
    const [, config] = descend.mock.calls[0]

    const reset = wrapper.findAll('button').find((b) => b.text() === 'Reset')
    await reset.trigger('click')

    expect(config.signal.aborted).toBe(true)
  })
})
