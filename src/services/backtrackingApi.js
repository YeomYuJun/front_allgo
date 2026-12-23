import apiClient from './api'

/**
 * steps 의 한 단계는 [종류, 칸, 막은 퀸의 칸]. 종류는 0 놓음, 1 충돌, 2 뗌, 3 해
 * @param {{n:number, queens:number[]}} payload  queens 는 미리 놓인 퀸의 칸 번호(행 * n + 열)
 * @returns {Promise<{n:number, steps:number[][], solutions:number, truncated:boolean, conflict:boolean}>}
 */
export function queens(payload, config) {
  return apiClient.post('/algorithms/backtracking/queens', payload, config).then((r) => r.data)
}
