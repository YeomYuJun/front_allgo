// 점 묶음: 점마다 자리, 크기, 색을 받아 인스턴스 메시 하나로 그린다. 모양은 구 또는 원판(+z 를 향한다).
// 점 하나는 { at: [x, y, z], size(반지름), rgb: [r, g, b](sRGB 0..1) } 다.

import * as THREE from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { linearRgb } from './vertexColor.js'

/* 점마다 위치와 크기를 담은 4x4 행렬(열 우선 16개 수)을 이어 붙인 배열. 크기는 세 축에 같게 곱한다 */
export function pointMatrices(points) {
  const out = new Float32Array(points.length * 16)
  points.forEach((p, i) => {
    const o = i * 16, s = p.size
    out[o] = s; out[o + 5] = s; out[o + 10] = s; out[o + 15] = 1
    out[o + 12] = p.at[0]; out[o + 13] = p.at[1]; out[o + 14] = p.at[2]
  })
  return out
}

/* 점마다 선형 색(r, g, b 반복). 색이 없는 점은 흰색 */
export function pointColors(points) {
  const flat = []
  for (const p of points) { const c = p.rgb || [1, 1, 1]; flat.push(c[0], c[1], c[2]) }
  return linearRgb(flat)
}

/* 크기 0 인 행렬 capacity 개(원점에 모이고 동차 성분은 1 이라 범위 계산에서 무한대가 나오지 않는다) */
export function emptyMatrices(capacity) {
  const out = new Float32Array(capacity * 16)
  for (let i = 0; i < capacity; i++) out[i * 16 + 15] = 1
  return out
}

/* 모양 이름의 단위 도형: 'sphere'(반지름 1 구) 또는 'disc'(반지름 1 원판) */
export function unitShape(shape, segments = 24) {
  return shape === 'disc' ? new THREE.CircleGeometry(1, segments) : new THREE.SphereGeometry(1, segments, Math.max(6, Math.round(segments * 0.65)))
}

/*
 * opts: { shape: 'sphere' | 'disc', material(없으면 색만 쓰는 기본 재질), capacity(그릴 수 있는 점 수의 상한, 기본 256), segments }
 * 반환 { object(InstancedMesh), set(points), count(), dispose() }. set 은 앞에서부터 capacity 개까지만 그린다.
 * WebGPU 렌더러는 처음 그릴 때의 object.count 로 행렬 버퍼 크기를 정하므로 object.count 는 늘 capacity 로 두고,
 * 쓰지 않는 칸은 크기 0 행렬(emptyMatrices)로 채운다. count() 가 실제 점 수다.
 * dispose 는 도형과, material 을 받지 않았으면 기본 재질도 지운다
 */
export function createPoints(opts = {}) {
  const capacity = Math.max(1, opts.capacity || 256)
  const geometry = unitShape(opts.shape || 'sphere', opts.segments)
  const own = !opts.material
  const material = opts.material || new MeshBasicNodeMaterial()
  const object = new THREE.InstancedMesh(geometry, material, capacity)
  object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
  object.instanceMatrix.array.set(emptyMatrices(capacity))
  let n = 0
  return {
    object,
    set(points) {
      const list = points.slice(0, capacity)
      const mats = object.instanceMatrix.array
      mats.set(emptyMatrices(capacity))
      mats.set(pointMatrices(list))
      object.instanceColor.array.set(pointColors(list))
      n = list.length
      object.instanceMatrix.needsUpdate = true
      object.instanceColor.needsUpdate = true
      object.computeBoundingSphere()
    },
    count() { return n },
    dispose() {
      geometry.dispose()
      if (own) material.dispose()
      object.dispose()
    },
  }
}
