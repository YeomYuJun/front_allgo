// 무대를 그리는 방식: 판, 떠오른 면, 옆면, 선의 재질과 판 바탕 칠하기.
// 판 보기(plateView.js)는 재질을 여기서 받아 쓴다.

import * as THREE from 'three'
import { Line2NodeMaterial } from 'three/webgpu'
import { bg, bgA, line2 } from '../theme.js'

// 판 바탕의 불투명도: 층 판과 그 밖의 판
const BACKDROP_SHEET = 0.92
const BACKDROP_PLATE = 0.5

/* 반환: 재질 생성 함수와 판 바탕 칠하기 */
export function createLook() {
  return {
    /* 판 그림을 붙인 판의 재질 */
    plateMaterial(texture) {
      return new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false })
    },

    /* 떠오른 면의 재질. 판과 같은 깊이에 놓여도 앞에 그려지게 깊이를 당긴다 */
    topMaterial(texture) {
      return new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    },

    /* 옆면의 재질. 색은 정점 색으로 받는다 */
    wallMaterial() {
      return new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true })
    },

    /* 선의 재질(굵기 px). 화면 해상도는 렌더러의 viewport 에서 읽는다 */
    lineMaterial() {
      return new Line2NodeMaterial({ vertexColors: true, linewidth: 2, transparent: true, depthWrite: false })
    },

    /*
     * 무대를 불투명하게 지울 색: el 에서 위로 올라가며 처음 만나는 불투명 배경색. 없으면 테마의 --bg.
     * 반투명 판은 이 색 위에 섞인다(WebGPURenderer 는 선형 공간에서 섞은 뒤 sRGB 로 바꾸므로 투명한 캔버스에서는 반투명 면이 밝아진다)
     */
    clearColor(el) {
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/.exec(getComputedStyle(e).backgroundColor || '')
        if (!m) continue
        const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
        if (a >= 0.99) return `rgb(${m[1]}, ${m[2]}, ${m[3]})`
      }
      return bg()
    },

    /* 판 그림의 바탕과 테두리를 칠한다. sheet 이면 층 판이다 */
    paintBackdrop(ctx, w, h, sheet) {
      ctx.fillStyle = bgA(sheet ? BACKDROP_SHEET : BACKDROP_PLATE)
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = line2()
      ctx.lineWidth = 1
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1)
    },
  }
}
