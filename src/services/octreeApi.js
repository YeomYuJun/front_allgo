import apiClient from './api'

/**
 * @param {{distribution:string, count:number, capacity:number, dims:number, seed:number}} payload
 * @returns {Promise<{dims:number, points:number[][], nodes:{parent:number[], octant:number[], born:number[], firstChild:number[]}, depth:number, leaves:number}>}
 */
export function build(payload, config) {
  return apiClient.post('/algorithms/octree/build', payload, config).then((r) => r.data)
}

/**
 * payload 는 build 의 값에 query(길이 dims, 0~1)를 더한 것이다. 서버가 같은 점과 트리를 다시 만든다.
 * @returns {Promise<{query:number[], steps:Array<{type:string, node:number, nodes:number[], points:number[], best:number, radius:number}>, nearest:number, distance:number, distanceCount:number, opened:number, truncated:boolean}>}
 */
export function nearest(payload, config) {
  return apiClient.post('/algorithms/octree/nearest', payload, config).then((r) => r.data)
}
