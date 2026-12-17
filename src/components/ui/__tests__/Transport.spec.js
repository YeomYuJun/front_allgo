import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import Transport from '../Transport.vue'

const labels = (w) => w.findAll('button').map((b) => [b.text(), b.classes('btn-primary')])

describe('Transport', () => {
  it('makes run primary only while runPrimary, otherwise play', async () => {
    const w = mount(Transport, { props: { withRun: true, runPrimary: true } })
    expect(labels(w)).toEqual([['실행', true], ['재생', false], ['멈춤', false], ['다음 단계', false], ['처음으로', false]])
    await w.setProps({ runPrimary: false })
    expect(labels(w).filter(([, p]) => p)).toEqual([['재생', true]])
  })

  it('toggle mode swaps play and pause and emits the matching event', async () => {
    const w = mount(Transport, { props: { toggle: true, playing: false, withReset: false } })
    await w.get('button').trigger('click')
    expect(w.emitted('play')).toHaveLength(1)
    await w.setProps({ playing: true })
    expect(w.get('button').text()).toBe('멈춤')
    await w.get('button').trigger('click')
    expect(w.emitted('pause')).toHaveLength(1)
  })

  it('renders back between play and step only with withBack and emits back', async () => {
    expect(mount(Transport).findAll('button').map((b) => b.text())).toEqual(['재생', '멈춤', '다음 단계', '처음으로'])
    const w = mount(Transport, { props: { toggle: true, withBack: true } })
    expect(w.findAll('button').map((b) => b.text())).toEqual(['재생', '이전 단계', '다음 단계', '처음으로'])
    await w.findAll('button')[1].trigger('click')
    expect(w.emitted('back')).toHaveLength(1)
  })

  it('shows speed only when given and emits update:speed', async () => {
    expect(mount(Transport).find('input[type=range]').exists()).toBe(false)
    const w = mount(Transport, { props: { speed: 8, speedMax: 30 } })
    const input = w.get('input[type=range]')
    input.element.value = '12'
    await input.trigger('input')
    expect(w.emitted('update:speed')[0]).toEqual([12])
  })
})
