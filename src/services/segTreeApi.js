import apiClient from './api'

/**
 * @param {{values:number[], op:'sum'|'min'|'max', action:'build'|'query'|'update', left?:number, right?:number, index?:number, value?:number}} payload
 *   update 의 values 는 값을 바꾸기 전의 배열이다
 * @returns {Promise<{nodes:{id:number, lo:number, hi:number, value:number}[], steps:{type:string, node:number, value:number}[], result:number}>}
 */
export function run(payload, config) {
  return apiClient.post('/algorithms/segment-tree/run', payload, config).then((r) => r.data)
}
