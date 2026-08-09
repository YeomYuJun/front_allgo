import apiClient from './api'
import { memoizeAsync } from '../lib/lruMemo.js'

/**
 * @param {{fn:string,range:number,resolution:number}} payload
 * @returns {Promise<{z:number[][],zMin:number,zMax:number,critical:{x:number,y:number,z:number}}>}
 */
export const surface = memoizeAsync(
  (payload, config) => apiClient.post('/algorithms/plotter/surface', payload, config).then((r) => r.data),
  { limit: 8 },
)

/**
 * @param {{fn:string,startX:number,startY:number,learningRate:number,maxIterations:number}} payload
 * @returns {Promise<{path:Array<{step:number,x:number,y:number,z:number,gradientX:number,gradientY:number}>,converged:boolean,iterations:number}>}
 */
export function descend(payload) {
  return apiClient.post('/algorithms/plotter/gradient-descent', payload).then((r) => r.data)
}
