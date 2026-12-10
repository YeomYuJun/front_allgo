// 무대의 화면 공간 글자 고르기: 입체 묶음이 낸 글자(solids.js 의 labels)를 글자층 항목으로 바꾼다.
// 크기는 그 자리에서 장면 1px 이 화면에서 몇 px 인지(scale)에 맞추고, 표시 수준은 칸 한 변의 화면 길이로 정한다. three 와 DOM 에 기대지 않는다.

import { detailLevel } from '../../gfx/labels.js'

// 표시 수준 기준(px): 칸 한 변이 small 미만이면 글자 없음, full 이상이면 이름까지
export const LABEL_LEVELS = { small: 8, full: 16 }
// 글자 크기 배율의 범위(2차원 크기에 대한 비율)
export const SIZE_MIN = 0.85, SIZE_MAX = 1.6
// 놓는 순서: 입체 위 값, 이름(billboard), 그 밖의 값(가중치, 축 눈금)
const PRIORITY = { solid: 3, name: 2, value: 1 }

/*
 * labels: [{ id, at: [x, y, z](세계 좌표), text, size, weight, align, color, halo, role('value' | 'name'), self, radius(세계 길이), opacity }]
 * scale(at): 그 자리에서 장면 1px 의 화면 px. unit: 장면 1px 의 세계 길이.
 * 칸 한 변은 공이면 지름, 그 밖은 글자 크기의 두 배다. 수준 1 에서는 값만, 2 에서 이름까지 낸다.
 * 반환: labelLayer.draw 의 items(self 를 그대로 싣는다)
 */
export function screenItems(labels, scale, unit, levels = LABEL_LEVELS) {
  const out = []
  for (const l of labels) {
    if (!l.text || !(l.opacity > 0.02)) continue
    const k = scale(l.at)
    if (!(k > 0)) continue
    const side = (l.radius > 0 ? (2 * l.radius) / unit : 2 * l.size) * k
    const level = detailLevel(side, levels)
    if (level === 0 || (l.role === 'name' && level < 2)) continue
    const size = Math.max(l.size * SIZE_MIN, Math.min(l.size * SIZE_MAX, l.size * k))
    out.push({
      id: l.id, at: l.at, text: l.text, size, weight: l.weight, align: l.align, color: l.color, halo: l.halo, alpha: l.opacity,
      priority: l.self ? PRIORITY.solid : l.role === 'name' ? PRIORITY.name : PRIORITY.value, anchor: 'center', self: l.self,
    })
  }
  return out
}
