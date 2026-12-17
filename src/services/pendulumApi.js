import apiClient from './api'

/**
 * @param {{state:{a,b}, gravity:number, armRatio:number, damping:number, steps:number}} payload
 * @returns {Promise<{steps:Array, series:number[]}>}
 */
export function simulate(payload, config) {
  return apiClient.post('/algorithms/pendulum/simulate', payload, config).then((r) => r.data)
}
