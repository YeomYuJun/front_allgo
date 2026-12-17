import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import ListLink from '../ListLink.vue'
import { homeNav } from '../../../stage/homeNav.js'

const Stub = { template: '<div />' }
async function mountAt(path) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/:p(.*)*', component: Stub }] })
  router.push(path)
  await router.isReady()
  vi.spyOn(router, 'push'); vi.spyOn(router, 'back')
  return { router, link: mount(ListLink, { global: { plugins: [router] } }) }
}
beforeEach(() => { homeNav.lab = 1; homeNav.y = 700; window.history.replaceState({}, '') })
afterEach(() => { homeNav.y = undefined; window.history.replaceState({}, '') })

describe('ListLink', () => {
  it('returns to the saved scroll position with the current lab selected', async () => {
    const { router, link } = await mountAt('/fourier')
    await link.trigger('click')
    await flushPromises()
    expect(router.push).toHaveBeenCalledWith({ path: '/', hash: '#home', state: { at: 'list', lab: 2, y: 700 } })
  })

  it('goes back when the previous page is the list', async () => {
    const { router, link } = await mountAt('/fourier')
    window.history.replaceState({ back: '/#home' }, '')
    await link.trigger('click')
    expect(router.back).toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  })
})
