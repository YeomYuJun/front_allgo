import apiClient from './api'
import { memoizeAsync } from '../lib/lruMemo.js'

/**
 * @param {{wave:string, N:number}} payload
 * @returns {Promise<{harmonics:Array<{n:number,a:number}>}>}
 */
export const series = memoizeAsync(
  (payload, config) => apiClient.post('/algorithms/fourier/series', payload, config).then((r) => r.data),
  { limit: 24 },
)

/**
 * @param {{signal:number[], sampleRate:number}} payload
 * @returns {Promise<{spectrum:Array<{freq:number,mag:number}>, peaks:number[]}>}
 */
export function transform(payload) {
  return apiClient.post('/algorithms/fourier/transform', payload).then((r) => r.data)
}
