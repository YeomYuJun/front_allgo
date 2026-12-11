import * as THREE from 'three'

// 선의 점 목록을 바꾼다. 점 개수가 달라지면 버퍼를 새로 만든다.
// three 는 처음 잡힌 버퍼보다 긴 점 목록을 setFromPoints 로 받으면 갱신하지 않는다.
export function setLinePoints(line, points) {
  const pos = line.geometry.getAttribute('position')
  if (pos && pos.count === points.length) {
    line.geometry.setFromPoints(points)
    return
  }
  line.geometry.dispose()
  line.geometry = new THREE.BufferGeometry().setFromPoints(points)
}
