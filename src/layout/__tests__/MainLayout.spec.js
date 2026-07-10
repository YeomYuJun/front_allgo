import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, it, expect, afterEach } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'
import MainLayout from '../MainLayout.vue'
import { ALL_LABS } from '../../lib/landingAlgorithms.js'

const Stub = { template: '<div />' }

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Stub },
      { path: '/:pathMatch(.*)*', component: Stub },
    ],
  })
}

let wrapper

async function mountAt(path) {
  const router = makeRouter()
  router.push(path)
  await router.isReady()
  wrapper = mount(MainLayout, {
    global: { plugins: [router] },
    attachTo: document.body,
  })
  return router
}

afterEach(() => { wrapper?.unmount() })

describe('MainLayout detail header', () => {
  it('renders 시안 header items instead of flat algorithm links', async () => {
    await mountAt('/bezier')
    const texts = wrapper.findAll('nav .navlinks > a').map((a) => a.text())
    expect(texts).toEqual(['Sortings', 'About', 'All visualizations →'])
    expect(wrapper.find('.algopanel').exists()).toBe(false)
    expect(wrapper.get('.algotrigger').attributes('aria-expanded')).toBe('false')
  })

  it('opens dropdown with all ALL_LABS entries numbered by their landing idx', async () => {
    await mountAt('/bezier')
    await wrapper.get('.algotrigger').trigger('click')
    const items = wrapper.findAll('.algopanel a')
    expect(items).toHaveLength(ALL_LABS.length)
    items.forEach((item, i) => {
      expect(item.text()).toContain(ALL_LABS[i].idx)
      expect(item.attributes('href')).toBe(ALL_LABS[i].route)
    })
    expect(items.some((i) => i.text().includes('Monte Carlo'))).toBe(true)
    expect(items.some((i) => i.text().includes('Sorting'))).toBe(true)
    expect(wrapper.get('.algotrigger').attributes('aria-expanded')).toBe('true')
  })

  it('marks the current route link active in the panel', async () => {
    await mountAt('/bezier')
    await wrapper.get('.algotrigger').trigger('click')
    const active = wrapper.findAll('.algopanel a.on')
    expect(active).toHaveLength(1)
    expect(active[0].text()).toContain('Bezier')
  })

  it('closes on Escape', async () => {
    await mountAt('/bezier')
    await wrapper.get('.algotrigger').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(wrapper.find('.algopanel').exists()).toBe(false)
  })

  it('closes on outside click', async () => {
    await mountAt('/bezier')
    await wrapper.get('.algotrigger').trigger('click')
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.find('.algopanel').exists()).toBe(false)
  })

  it('closes on route change', async () => {
    const router = await mountAt('/bezier')
    await wrapper.get('.algotrigger').trigger('click')
    await router.push('/fractal')
    await nextTick()
    expect(wrapper.find('.algopanel').exists()).toBe(false)
  })

  it('hides nav entirely on landing', async () => {
    await mountAt('/')
    expect(wrapper.find('nav').exists()).toBe(false)
  })
})
