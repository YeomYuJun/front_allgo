import axios from 'axios'

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

export function isCanceled(error) {
  return axios.isCancel(error) || error?.code === 'ERR_CANCELED'
}

// 최신 요청만 남기는 취소 슬롯. signal()을 부르면 직전 요청을 실제로 중단시킨다
export function createRequestSlot() {
  let controller = null
  return {
    signal() {
      controller?.abort()
      controller = new AbortController()
      return controller.signal
    },
    cancel() {
      controller?.abort()
      controller = null
    },
  }
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // 대체되어 취소된 요청은 실패가 아니다
    if (isCanceled(error)) return Promise.reject(error)
    console.error('API error:', error?.response?.status, error?.message)
    // 페이지별 silent-catch에 묻히지 않도록 전역 토스트(MainLayout)에 알린다
    if (typeof window !== 'undefined') {
      const status = error?.response?.status
      const path = error?.config?.url || ''
      window.dispatchEvent(new CustomEvent('agm:api-error', {
        detail: { message: status ? `${status} · ${path}` : `backend unreachable · ${path}` },
      }))
    }
    return Promise.reject(error)
  }
)

export default apiClient
export function testConnection() {
  return apiClient.get('/test')
}
