// 굵은 선분 묶음: 선분 목록을 모으고(정점 색, 밝기 배수, 화살촉) LineSegments2 메시 하나로 그린다.
// 좌표와 색은 부르는 쪽이 준다. 색은 sRGB 0..1 이고 메시를 만들 때 선형 색으로 바꾼다.

import * as THREE from 'three'
import { LineSegments2 } from 'three/addons/lines/webgpu/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { linearRgb } from './vertexColor.js'

// 화살촉 두 선분이 선과 이루는 각(라디안)
export const HEAD_SPREAD = 0.45

/*
 * 선분 목록을 모은다.
 * add(a, b, rgb, alpha = 1, gain = 1): 점 a, b([x, y, z]) 사이 선분. 색은 rgb x alpha, gain 은 밝기 배수(1 을 넘으면 블룸으로 번진다)
 * data(): { position: [x1, y1, z1, x2, y2, z2, ...], color: [r, g, b, ...](sRGB), glow: [점마다 밝기 배수] }
 */
export function createSegments() {
  const position = [], color = [], glow = []
  return {
    add(a, b, rgb, alpha = 1, gain = 1) {
      position.push(...a, ...b)
      for (let k = 0; k < 2; k++) { color.push(rgb[0] * alpha, rgb[1] * alpha, rgb[2] * alpha); glow.push(gain) }
    },
    data() { return { position, color, glow } },
  }
}

/* 평면 좌표에서 tail -> tip 선의 화살촉 끝점 둘([x, y]). len 은 화살촉 길이 */
export function headPoints(tip, tail, len, spread = HEAD_SPREAD) {
  const ang = Math.atan2(tip[1] - tail[1], tip[0] - tail[0])
  return [-spread, spread].map((d) => [tip[0] - len * Math.cos(ang + d), tip[1] - len * Math.sin(ang + d)])
}

/* 선분 자료의 정점 색: 선형 색에 점마다 밝기 배수를 곱한 배열 */
export function segmentColors(d) {
  return Array.from(linearRgb(d.color, d.glow || null))
}

/* 선분 자료(createSegments 의 data())로 LineSegments2 메시를 만든다. material 은 Line2NodeMaterial(정점 색) */
export function lineMesh(d, material) {
  const g = new LineSegmentsGeometry()
  g.setPositions(d.position)
  g.setColors(segmentColors(d))
  return new LineSegments2(g, material)
}

/* 선분 capacity 개를 담는 빈 도형(인스턴스 버퍼는 제자리로 바꿔 쓴다) */
function emptyLineGeometry(capacity) {
  const g = new LineSegmentsGeometry()
  g.setPositions(new Float32Array(capacity * 6))
  g.setColors(new Float32Array(capacity * 6))
  g.instanceCount = 0
  return g
}

/*
 * 내용을 바꿔 쓰는 선 묶음 하나. 반환 { object(LineSegments2), set(d), dispose() }.
 * set 은 인스턴스 버퍼에 제자리로 쓰고 instanceCount 로 그릴 선분 수를 정한다. 용량이 모자랄 때만 두 배 크기의 도형으로 바꾼다.
 * 재질과 메시는 그대로 둔다. dispose 는 도형만 지운다(재질은 부르는 쪽 것)
 */
export function createLines(material, capacity = 64) {
  let cap = capacity
  const object = new LineSegments2(emptyLineGeometry(cap), material)
  return {
    object,
    set(d) {
      const n = d.position.length / 6
      if (n > cap) {
        while (cap < n) cap *= 2
        const old = object.geometry
        object.geometry = emptyLineGeometry(cap)
        old.dispose()
      }
      const g = object.geometry
      const pos = g.getAttribute('instanceStart').data, col = g.getAttribute('instanceColorStart').data
      pos.array.set(d.position)
      col.array.set(segmentColors(d))
      for (const b of [pos, col]) { b.clearUpdateRanges(); b.addUpdateRange(0, n * 6); b.needsUpdate = true }
      g.instanceCount = n
      g.boundingBox = null
      g.boundingSphere = null
      if (n) { g.computeBoundingBox(); g.computeBoundingSphere() }
    },
    dispose() { object.geometry.dispose() },
  }
}

/* 선분 a -> b([x, y, z]) 위에서 진행도 t(0..1, 범위 밖은 끝에 붙인다)의 점 */
export function pointOnEdge(a, b, t) {
  const k = Math.max(0, Math.min(1, t))
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/*
 * 간선 위를 가는 점 하나(반지름 radius 의 구). parent 아래에 붙고 좌표는 parent 의 좌표다.
 * 반환 { set(a, b, t), hide(), dispose() }. dispose 는 도형과 material 을 지운다
 */
export function createEdgeRunner(parent, radius, material) {
  const geo = new THREE.SphereGeometry(radius, 16, 12)
  const mesh = new THREE.Mesh(geo, material)
  mesh.visible = false
  mesh.renderOrder = 9
  parent.add(mesh)
  return {
    set(a, b, t) { mesh.position.set(...pointOnEdge(a, b, t)); mesh.visible = true },
    hide() { mesh.visible = false },
    dispose() { parent.remove(mesh); geo.dispose(); material.dispose() },
  }
}
