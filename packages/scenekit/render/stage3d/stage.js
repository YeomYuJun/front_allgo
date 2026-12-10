// 무대(stage): gfx 의 엔진과 궤도 카메라를 묶는다. 바뀐 것이 있을 때만 그린다.

import { createEngine } from '../../gfx/engine.js'
import { createOrbitCamera } from '../../gfx/camera.js'

/*
 * canvas: 그릴 캔버스(호스트 요소의 크기를 따른다). opts: { fov, fitAspect, distance, yaw, pitch, target, maxAzimuth, maxPolar }
 * 카메라 인자는 gfx/camera.js 를 따른다.
 */
export function createStage(canvas, opts = {}) {
  const engine = createEngine(canvas)
  const view = createOrbitCamera(engine, opts)
  const { renderer, scene } = engine
  const { camera, controls } = view
  engine.resize()

  return {
    canvas, renderer, scene, camera, controls, engine,
    renderNow: engine.renderNow,
    invalidate: engine.invalidate,
    ready: engine.ready,
    isReady: engine.isReady,
    maxAnisotropy: engine.maxAnisotropy,
    backend: engine.backend,
    setFitAspect: view.setFitAspect,
    lookAt: view.lookAt,
    size: engine.size,
    /* 카메라가 담을 범위를 정한다(gfx/camera.js 의 fit) */
    setFrame: view.fit,
    onAfterRender: engine.onAfterRender,
    setDriver: engine.setDriver,
    setRender: engine.setRender,
    pixelStep: engine.pixelStep,
    dispose() {
      view.dispose()
      engine.dispose()
    },
  }
}
