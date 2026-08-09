import apiClient from './api'

export const run = (payload, config) => apiClient.post('/algorithms/sort/run', payload, config).then((r) => r.data)
