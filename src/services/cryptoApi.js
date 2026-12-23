import apiClient from './api'

/**
 * 곡선 y² = x³ + ax + b 에서 kP 의 double-and-add 단계.
 * @param {{field:'real'|'finite', a:number, b:number, p:number, k:number, x:number|null, y:number|null}} payload
 *   real 은 x 가 P 의 가로 좌표, y 는 부호만 쓴다. finite 는 곡선 위의 정수 점이고 둘 다 null 이면 서버가 고른다
 * @returns {Promise<{field:string, a:number, b:number, p:number, k:number, base:number[], steps:Array<{op:string, multiple:number, from:number[]|null, with:number[]|null, third:number[]|null, sum:number[]|null, slope:number|null}>, result:number[]|null, doubles:number, adds:number, points:number[][]|null, order:number}>}
 */
export function curve(payload, config) {
  return apiClient.post('/algorithms/crypto/curve', payload, config).then((r) => r.data)
}

/**
 * @param {{p:number, q:number, e:number, m:number}} payload
 * @returns {Promise<{n:number, phi:number, e:number, d:number, m:number, c:number, encrypt:Array<{op:string, exponent:number, value:number}>, decrypt:Array<{op:string, exponent:number, value:number}>, table:number[]}>}
 */
export function rsa(payload, config) {
  return apiClient.post('/algorithms/crypto/rsa', payload, config).then((r) => r.data)
}

/**
 * @param {{message:string, compare:string|null}} payload  둘 다 UTF-8 로 55바이트까지
 * @returns {Promise<{message:string, bytes:number, rounds:Array<{hex:string, x:number, y:number}>, digest:{hex:string, x:number, y:number}, other:{hex:string, x:number, y:number}|null, changedBits:number}>}
 */
export function sha(payload, config) {
  return apiClient.post('/algorithms/crypto/sha', payload, config).then((r) => r.data)
}
