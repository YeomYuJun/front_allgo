// 광선 판정: 등록한 물체들을 광선 하나로 판정한다. 포인터 아래 물체 찾기와 글자의 가려짐 판정에 쓴다.
// 결과는 가까운 것부터 { object, part, uv, instanceId, point, distance } 이다. part 는 물체의 userData.part 다.

import * as THREE from 'three'

/* 화면 px (x, y)(왼쪽 위 원점)를 정규화 장치 좌표 [-1..1, -1..1] 로 */
export function toNdc(x, y, W, H) {
  return [(x / W) * 2 - 1, -((y / H) * 2 - 1)]
}

/* three 의 교차 결과 하나를 판정 결과로 */
export function hitOf(h) {
  return {
    object: h.object,
    part: h.object.userData.part ?? null,
    uv: h.uv ? [h.uv.x, h.uv.y] : null,
    instanceId: h.instanceId ?? null,
    point: [h.point.x, h.point.y, h.point.z],
    distance: h.distance,
  }
}

/*
 * 반환 { set(list), add(object), remove(object), objects(), cast(camera, x, y, W, H, list), occluded(camera, p, opts) }.
 * cast: 화면 px (x, y) 를 지나는 광선과 만나는 물체(가까운 것부터, 물체마다 하나). list 를 주면 등록한 물체 대신 쓴다.
 * occluded: 세계 좌표 p 와 카메라 사이에 물체가 있으면 true. opts: { list, skip(빼고 볼 물체 또는 인스턴스 { object, instanceId }, 하나 또는 배열), eps(p 앞에서 덜 보는 길이) }
 */
export function createPicker() {
  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const from = new THREE.Vector3(), dir = new THREE.Vector3()
  let objects = []

  function cast(camera, x, y, W, H, list = objects) {
    if (!W || !H || !list.length) return []
    ndc.set(...toNdc(x, y, W, H))
    raycaster.far = Infinity
    raycaster.setFromCamera(ndc, camera)
    // 광선이 삼각형 경계를 지나면 같은 물체가 두 번 맞으므로 물체마다 가장 가까운 것만 남긴다
    const seen = new Set()
    return raycaster.intersectObjects(list, false).filter((h) => !seen.has(h.object) && seen.add(h.object)).map(hitOf)
  }

  function occluded(camera, p, { list = objects, skip = null, eps = 1e-3 } = {}) {
    if (!list.length) return false
    from.setFromMatrixPosition(camera.matrixWorld)
    dir.set(p[0], p[1], p[2]).sub(from)
    const dist = dir.length()
    if (dist <= eps) return false
    raycaster.set(from, dir.normalize())
    raycaster.camera = camera
    raycaster.far = dist - eps
    const skips = Array.isArray(skip) ? skip : skip ? [skip] : []
    const hits = raycaster.intersectObjects(list, false)
    raycaster.far = Infinity
    // skip 은 물체, 또는 인스턴스 묶음의 한 인스턴스 { object, instanceId }
    const skipped = (h) => skips.some((k) => k === h.object || (k && k.object === h.object && k.instanceId === h.instanceId))
    return hits.some((h) => !skipped(h))
  }

  return {
    set(list) { objects = list ? list.slice() : [] },
    add(o) { if (!objects.includes(o)) objects.push(o) },
    remove(o) { objects = objects.filter((x) => x !== o) },
    objects() { return objects },
    cast,
    occluded,
  }
}
