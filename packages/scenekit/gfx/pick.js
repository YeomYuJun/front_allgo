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

/* 원점 o, 단위 방향 d 의 광선이 거리 far 안에서 중심 c, 반지름 r 인 구와 만나는지 */
export function raySphere(o, d, far, c, r) {
  if (!(r > 0)) return false
  const mx = c[0] - o[0], my = c[1] - o[1], mz = c[2] - o[2]
  const t = mx * d[0] + my * d[1] + mz * d[2]
  const r2 = r * r
  const dist2 = mx * mx + my * my + mz * mz - t * t
  if (dist2 > r2) return false
  const half = Math.sqrt(r2 - dist2)
  return t + half >= 0 && t - half <= far
}

/*
 * 인스턴스 묶음의 인스턴스마다 세계 좌표 경계 구 [cx, cy, cz, r, ...](count 개). 크기 0 인 칸은 r 이 0 이다.
 * 행렬 버전과 세계 행렬이 같으면 지난 계산을 쓴다(object.userData 에 둔다)
 */
export function instanceSpheres(object) {
  const geo = object.geometry
  if (!geo.boundingSphere) geo.computeBoundingSphere()
  const bs = geo.boundingSphere
  const w = object.matrixWorld.elements
  const key = object.instanceMatrix.version + '|' + w.join(',')
  const cache = object.userData.__spheres
  if (cache && cache.key === key) return cache.list
  const m = object.instanceMatrix.array, n = object.count
  const list = new Float32Array(n * 4)
  // 세계 행렬의 세 축 길이 중 큰 값(반지름에 곱한다)
  const ws = Math.max(Math.hypot(w[0], w[1], w[2]), Math.hypot(w[4], w[5], w[6]), Math.hypot(w[8], w[9], w[10]))
  for (let i = 0; i < n; i++) {
    const o = i * 16
    const s = Math.max(Math.hypot(m[o], m[o + 1], m[o + 2]), Math.hypot(m[o + 4], m[o + 5], m[o + 6]), Math.hypot(m[o + 8], m[o + 9], m[o + 10]))
    if (!(s > 0)) continue
    // 경계 구 중심을 인스턴스 행렬, 세계 행렬 순서로 옮긴다
    const bx = bs.center.x, by = bs.center.y, bz = bs.center.z
    const lx = m[o] * bx + m[o + 4] * by + m[o + 8] * bz + m[o + 12]
    const ly = m[o + 1] * bx + m[o + 5] * by + m[o + 9] * bz + m[o + 13]
    const lz = m[o + 2] * bx + m[o + 6] * by + m[o + 10] * bz + m[o + 14]
    list[i * 4] = w[0] * lx + w[4] * ly + w[8] * lz + w[12]
    list[i * 4 + 1] = w[1] * lx + w[5] * ly + w[9] * lz + w[13]
    list[i * 4 + 2] = w[2] * lx + w[6] * ly + w[10] * lz + w[14]
    list[i * 4 + 3] = bs.radius * s * ws
  }
  object.userData.__spheres = { key, list }
  return list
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
  // 인스턴스 하나를 정확히 판정할 때 쓰는 메시(도형과 세계 행렬을 그때그때 넣는다)
  const probe = new THREE.Mesh()
  const instM = new THREE.Matrix4()
  const hits = []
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
    // skip 은 물체, 또는 인스턴스 묶음의 한 인스턴스 { object, instanceId }
    const skipped = (object, instanceId) => skips.some((k) => k === object || (k && k.object === object && k.instanceId === instanceId))
    const o = [from.x, from.y, from.z], d = [dir.x, dir.y, dir.z], far = dist - eps
    let hit = false
    // 물체 하나라도 가리면 바로 끝낸다
    for (const obj of list) {
      if (skipped(obj, undefined)) continue
      if (obj.isInstancedMesh) {
        // 인스턴스별 경계 구로 거른 뒤 남은 인스턴스만 삼각형으로 판정한다
        const sph = instanceSpheres(obj)
        for (let i = 0; i < obj.count && !hit; i++) {
          if (!raySphere(o, d, far, [sph[i * 4], sph[i * 4 + 1], sph[i * 4 + 2]], sph[i * 4 + 3]) || skipped(obj, i)) continue
          obj.getMatrixAt(i, instM)
          probe.geometry = obj.geometry
          probe.material = obj.material
          probe.matrixWorld.multiplyMatrices(obj.matrixWorld, instM)
          hits.length = 0
          probe.raycast(raycaster, hits)
          if (hits.length) hit = true
        }
      } else {
        hits.length = 0
        raycaster.intersectObject(obj, false, hits)
        if (hits.some((h) => !skipped(h.object, h.instanceId))) hit = true
      }
      if (hit) break
    }
    raycaster.far = Infinity
    hits.length = 0
    return hit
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

/*
 * 글자 가려짐 결과를 프레임 사이에 들고 있는 캐시.
 * frame(key): 프레임마다 한 번 부른다. key(카메라와 가리는 물체의 상태)가 바뀌면 모든 결과를 낡은 것으로 표시한다.
 * get(id, compute): 그 글자의 결과. 낡았거나 없으면 이 프레임의 예산(budgetMs) 안에서만 compute() 로 다시 구하고,
 *   예산을 넘으면 지난 결과(없으면 false)를 돌려준다.
 * pending(): 이 프레임에 다시 구하지 못한 글자가 있었는지(있으면 다음 프레임을 그려야 한다)
 */
export function createOcclusionCache({ budgetMs = 3, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
  const results = new Map()
  let key = null, gen = 0, start = 0, left = false
  return {
    frame(k) {
      if (k !== key) { key = k; gen++ }
      start = now()
      left = false
    },
    get(id, compute) {
      const r = results.get(id)
      if (r && r.gen === gen) return r.value
      if (now() - start > budgetMs) { left = true; return r ? r.value : false }
      const value = !!compute()
      results.set(id, { gen, value })
      return value
    },
    pending() { return left },
    clear() { results.clear(); key = null },
  }
}
