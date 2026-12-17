import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import AiPredict from '../AiPredict.vue'
import AiExtras from '../../AiExtras.vue'

const cell = (i, text) => ({ key: `0:cell:${i}`, kind: 'rect', x: i * 20, y: 0, w: 20, h: 20, text, src: { name: 'a', at: i } })
const SCENES = [
  [cell(0, '0'), cell(1, '0')],
  [cell(0, '0'), cell(1, '0')],
  [cell(0, '0'), cell(1, '7')],
]

function setup({ kit = true, hit = { name: 'a', at: 1 }, name = 'kit' } = {}) {
  const lab = { seek: vi.fn() }
  const renderer = {
    current: () => (kit ? name : 'legacy'),
    sceneAt: (k) => SCENES[Math.min(k, SCENES.length - 1)],
    hit: vi.fn(() => hit),
  }
  const canvas = document.createElement('canvas')
  const S = { phase: 'done', record: 'kit', composition: {}, envelopes: [{}] }
  const w = mount(AiPredict, { props: { S, lab, renderer, canvas, stat: { frame: 0, total: 2 } } })
  return { w, lab, renderer, canvas }
}

describe('AiPredict', () => {
  it('stops before the frame where one cell changes and checks the picked cell', async () => {
    const { w, lab, canvas } = setup()
    await w.find('button.toggle').trigger('click')
    expect(lab.seek).toHaveBeenLastCalledWith(1)
    expect(w.text()).toContain('1번째 단계에서 멈췄습니다')
    canvas.dispatchEvent(new MouseEvent('click', { clientX: 30, clientY: 5 }))
    await w.vm.$nextTick()
    expect(lab.seek).toHaveBeenLastCalledWith(2)
    expect(w.text()).toContain('맞았습니다.')
    expect(w.text()).toContain('바뀐 칸: a[1]. 앞의 값 0, 새 값 7')
    expect(w.text()).toContain('맞힘 1 / 1')
  })

  it('tells a wrong pick and works only with the kit renderer', async () => {
    const wrong = setup({ hit: { name: 'a', at: 0 } })
    await wrong.w.find('button.toggle').trigger('click')
    wrong.canvas.dispatchEvent(new MouseEvent('click'))
    await wrong.w.vm.$nextTick()
    expect(wrong.w.text()).toContain('다른 칸이 바뀌었습니다. 고른 칸: a[0]')

    const legacy = setup({ kit: false })
    await legacy.w.find('button.toggle').trigger('click')
    expect(legacy.lab.seek).not.toHaveBeenCalled()
    expect(legacy.w.text()).toContain('키트 렌더러로 그릴 때만')
  })

  it('asks and checks the pick on the 3D stage renderer too', async () => {
    const { w, lab, canvas } = setup({ name: 'stage' })
    await w.find('button.toggle').trigger('click')
    expect(lab.seek).toHaveBeenLastCalledWith(1)
    canvas.dispatchEvent(new MouseEvent('click', { clientX: 30, clientY: 5 }))
    await w.vm.$nextTick()
    expect(w.text()).toContain('맞았습니다.')
  })

  it('gets canvas and stat from the extras host, which passes only declared props', () => {
    const w = mount(AiExtras, { props: { S: { phase: 'running' }, lab: null, renderer: null, canvas: document.createElement('canvas'), stat: { frame: 0, total: 0 } } })
    expect(w.html()).not.toContain('[object HTMLCanvasElement]')
  })
})
