import apiClient from './api'

/**
 * @param {{rows:number, cols:number, walls:boolean[], start:number, goal:number}} payload
 * @returns {Promise<{events:{type:"push"|"pop",cell:number}[], path:number[], found:boolean, deadEnds:number}>}
 */
export function search(payload, config) {
  return apiClient.post('/algorithms/dfs/search', payload, config).then((r) => r.data)
}
