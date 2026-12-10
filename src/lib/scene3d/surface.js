// 면(surface): 2D 캔버스에 그린 그림을 three 텍스처로 쓰는 단위. 무엇을 그릴지는 paint 가 정한다.
// 그림이 바뀔 때만 repaint 를 불러 텍스처를 다시 올린다.

import * as THREE from 'three'

/*
 * width, height: 그림의 논리 크기(CSS 픽셀 단위). pixelRatio 배로 큰 버퍼에 그린다.
 * paint(ctx, width, height, arg): 그리는 함수. ctx 는 논리 크기 좌표로 맞춰져 있다.
 * 반환: { canvas, texture, width, height, repaint(arg), dispose() }
 */
export function createCanvasSurface({ width, height, pixelRatio = 2, paint }) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * pixelRatio))
  canvas.height = Math.max(1, Math.round(height * pixelRatio))
  const ctx = canvas.getContext('2d')
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  // 비스듬히 볼 때 글자가 뭉개지지 않게 밉맵과 이방성 필터를 쓴다(이방성 값은 stage 가 정한다)
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter

  function repaint(arg) {
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    paint(ctx, width, height, arg)
    texture.needsUpdate = true
  }

  return { canvas, texture, width, height, repaint, dispose() { texture.dispose() } }
}
