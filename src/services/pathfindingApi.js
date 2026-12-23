import apiClient from './api'

/**
 * @param {{rows:number, cols:number, costs:number[], start:number, goal:number}} payload  costs 는 0 벽, 1~9 칸에 들어가는 비용
 * @returns {Promise<{dijkstra:object, astar:object}>}  기록마다 { order, cost, path, pathCost, found }
 */
export function searchGrid(payload, config) {
  return apiClient.post('/algorithms/pathfinding/grid', payload, config).then((r) => r.data)
}

/**
 * @param {{nodes:number, edges:{u:number, v:number, w:number}[], source:number}} payload  방향 간선. w 는 -9~9
 * @returns {Promise<{bellmanFord:object, floydWarshall:object, dijkstra:(number|null)[]}>}  닿지 못한 거리는 null
 */
export function searchGraph(payload, config) {
  return apiClient.post('/algorithms/pathfinding/graph', payload, config).then((r) => r.data)
}
