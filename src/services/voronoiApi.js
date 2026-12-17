import apiClient from './api'

/**
 * @param {{sites:number[][], metric:string, grid:number}} payload
 * @returns {Promise<{owner:number[][], grid:number, edges:number[][]}>}
 */
export function compute(payload, config) {
  return apiClient.post('/algorithms/voronoi/compute', payload, config).then((r) => r.data)
}
