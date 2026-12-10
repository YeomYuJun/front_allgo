// 무대(stage.js)의 패널 하나에 DOM 요소를 그린다. 텍스처 올리기와 히트 테스트는 liveDom.js 가 맡는다.
// 지원하지 않는 브라우저에서는 부르지 않는다. 그때 요소는 캔버스 밖 원래 자리에 보통 DOM 으로 남는다.

import { supportsLiveDom, createLiveDom } from './liveDom.js'

/* createHtmlPanel 이 쓰는 WebGLRenderer 무대(backend: 'webgl')에서 요소를 올릴 수 있는지 */
export function supportsHtmlInCanvas() { return supportsLiveDom('webgl') }

/*
 * el 을 무대 캔버스의 자식으로 옮겨 패널로 그린다.
 * worldWidth: 패널의 가로 길이(장면 단위). 세로는 요소의 가로세로 비를 따른다.
 * 반환: { panel, stats, refresh(), dispose() }. dispose 는 요소를 원래 부모의 원래 자리로 돌려놓는다.
 */
export function createHtmlPanel(stage, el, { worldWidth = 2 } = {}) {
  const live = createLiveDom(stage)
  let panel = null

  function onSize({ w, h, texture }) {
    const height = worldWidth * (h / w)
    if (!panel || Math.abs(panel.height - height) > 1e-6) {
      const prev = panel
      // 요소 그림은 위쪽 줄부터 올라가므로 평면의 v 를 뒤집어 붙인다
      panel = stage.addPanel({ texture, width: worldWidth, height, flipV: true, data: { html: el } })
      if (prev) {
        panel.setTarget(prev.target, true)
        panel.mesh.position.copy(prev.mesh.position)
        panel.mesh.rotation.copy(prev.mesh.rotation)
        stage.removePanel(prev)
      }
    } else if (panel.mesh.material.map !== texture) {
      panel.mesh.material.map = texture
      panel.mesh.material.needsUpdate = true
    }
    return { mesh: panel.mesh, width: worldWidth, height }
  }

  const item = live.attach(el, { onSize, onRemove: () => { if (panel) stage.removePanel(panel); panel = null } })

  return {
    get panel() { return panel },
    /* 확인용 횟수: paint 이벤트와 그중 요소 그림을 다시 올린 횟수 */
    stats: live.stats,
    refresh() { if (item) item.refresh() },
    dispose() { live.dispose() },
  }
}
