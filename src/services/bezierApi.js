import apiClient from './api'

/**
 * @param {{controlPoints:number[][], samples:number}} payload
 * @returns {Promise<{curve:number[][], degree:number}>}
 */
export function compute(payload, config) {
  return apiClient.post('/algorithms/bezier/compute', payload, config).then((r) => r.data)
}
