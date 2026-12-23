import apiClient from './api'

/**
 * @param {{nodeCount:number, edges:{u:number,v:number,w:number}[], start:number, compress:boolean}} payload
 * @returns {Promise<{
 *   kruskal:{steps:{edge:number,accepted:boolean,findU:number[],findV:number[],parent:number[]}[], total:number, accepted:number},
 *   prim:{steps:{edge:number,node:number,candidates:number[]}[], total:number, accepted:number},
 *   components:number}>}
 */
export function runMst(payload, config) {
  return apiClient.post('/algorithms/mst/run', payload, config).then((r) => r.data)
}
