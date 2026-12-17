import apiClient from './api'

/**
 * @param {{iterations:number, bounds:{xMin,xMax,yMin,yMax}, functionType:string}} payload
 * @returns {Promise<object>} MonteCarloResult { totalCount, insideCount, estimate, actualValue, convergenceHistory, points }
 */
export function integrate(payload, config) {
  return apiClient.post('/monte-carlo/integrate', payload, config).then((r) => r.data)
}
