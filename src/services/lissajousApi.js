import apiClient from './api'

/**
 * @param {{a:number,b:number,delta:number,phase:number,steps:number}} payload
 * @returns {Promise<{steps:Array<{x:number,y:number}>, series:number[]}>}
 */
export function simulate(payload, config) {
  return apiClient.post('/algorithms/lissajous/simulate', payload, config).then((r) => r.data)
}
