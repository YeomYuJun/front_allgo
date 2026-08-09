import apiClient from './api'
import { memoizeAsync } from '../lib/lruMemo.js'

/**
 * @param {{sites:number[][], metric:string, grid:number}} payload
 * @returns {Promise<{owner:number[][], grid:number, edges:number[][]}>}
 */
export const compute = memoizeAsync(
  (payload, config) => apiClient.post('/algorithms/voronoi/compute', payload, config).then((r) => r.data),
  { limit: 6 },
)
