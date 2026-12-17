import axios from 'axios'

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('API error:', error?.response?.status, error?.message)
    // 화면이 스스로 실패를 보여 주는 요청(quiet)이 아니면 전역 알림(MainLayout)에 알린다
    if (typeof window !== 'undefined' && !error?.config?.quiet) {
      window.dispatchEvent(new CustomEvent('agm:api-error'))
    }
    return Promise.reject(error)
  }
)

export default apiClient
export function testConnection() {
  return apiClient.get('/test')
}
