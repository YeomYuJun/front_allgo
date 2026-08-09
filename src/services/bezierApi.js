import apiClient from './api'
import { memoizeAsync } from '../lib/lruMemo.js'

/**
 * @param {{controlPoints:number[][], samples:number}} payload
 * @returns {Promise<{curve:number[][], degree:number}>}
 */
export const compute = memoizeAsync(
  (payload, config) => apiClient.post('/algorithms/bezier/compute', payload, config).then((r) => r.data),
  { limit: 16 },
)
