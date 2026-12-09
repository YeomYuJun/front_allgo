import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import Transport from '../Transport.vue'

const labels = (w) => w.findAll('button').map((b) => [b.text(), b.classes('btn-primary')])

describe('Transport', () => {
  it('makes Run primary only while runPrimary, otherwise Play', async () => {
    const w = mount(Transport, { props: { withRun: true, runPrimary: true } })
    expect(labels(w)).toEqual([['Run', true], ['Play', false], ['Pause', false], ['Step', false], ['Reset', false]])
    await w.setProps({ runPrimary: false })
    expect(labels(w).filter(([, p]) => p)).toEqual([['Play', true]])
  })

  it('toggle mode swaps Play and Pause and emits the matching event', async () => {
    const w = mount(Transport, { props: { toggle: true, playing: false, withReset: false } })
    await w.get('button').trigger('click')
    expect(w.emitted('play')).toHaveLength(1)
    await w.setProps({ playing: true })
    expect(w.get('button').text()).toBe('Pause')
    await w.get('button').trigger('click')
    expect(w.emitted('pause')).toHaveLength(1)
  })

  it('renders Back between Play and Step only with withBack and emits back', async () => {
    expect(mount(Transport).findAll('button').map((b) => b.text())).toEqual(['Play', 'Pause', 'Step', 'Reset'])
    const w = mount(Transport, { props: { toggle: true, withBack: true } })
    expect(w.findAll('button').map((b) => b.text())).toEqual(['Play', 'Back', 'Step', 'Reset'])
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
