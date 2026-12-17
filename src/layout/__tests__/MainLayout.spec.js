import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'
import MainLayout from '../MainLayout.vue'
import { homeNav } from '../../stage/homeNav.js'

const Stub = { template: '<div />' }
let wrapper

async function mountAt(path) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: Stub }, { path: '/:pathMatch(.*)*', component: Stub }],
  })
  router.push(path)
  await router.isReady()
  wrapper = mount(MainLayout, { global: { plugins: [router], stubs: { StageCanvas: true } }, attachTo: document.body })
  return router
}

beforeEach(() => { homeNav.view = ''; homeNav.lab = 1; homeNav.deep = false })
afterEach(() => { wrapper?.unmount() })

describe('MainLayout', () => {
  it('lab pages have a footer and no view switch', async () => {
    await mountAt('/fourier')
    expect(wrapper.find('.swap').exists()).toBe(false)
    expect(wrapper.find('footer').exists()).toBe(true)
  })

  it('home swaps to the motion view and has its own footer', async () => {
    homeNav.view = 'home'
    await mountAt('/#home')
    expect(wrapper.get('.swap').text()).toBe('전체 훑어보기')
    expect(wrapper.find('footer').exists()).toBe(false)
  })

  it('api errors show a message without the request path', async () => {
    await mountAt('/fourier')
    window.dispatchEvent(new CustomEvent('agm:api-error', { detail: { message: '500 /algorithms/fourier' } }))
    await nextTick()
    expect(wrapper.get('[role=alert]').text()).toBe('서버에서 결과를 받지 못했습니다. 잠시 뒤 다시 시도해 주세요')
  })
})
