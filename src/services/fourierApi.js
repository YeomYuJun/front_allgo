import apiClient from './api'

/**
 * @param {{wave:string, N:number}} payload
 * @returns {Promise<{harmonics:Array<{n:number,a:number}>}>}
 */
export function series(payload, config) {
  return apiClient.post('/algorithms/fourier/series', payload, config).then((r) => r.data)
}

/**
 * @param {{signal:number[], sampleRate:number}} payload
 * @returns {Promise<{spectrum:Array<{freq:number,mag:number}>, peaks:number[]}>}
 */
export function transform(payload, config) {
  return apiClient.post('/algorithms/fourier/transform', payload, config).then((r) => r.data)
}
