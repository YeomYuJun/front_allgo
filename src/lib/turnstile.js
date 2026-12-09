// Cloudflare Turnstile 위젯. 사이트 키(VITE_TURNSTILE_SITE_KEY)가 없으면 스크립트를 불러오지 않고 토큰도 null 이다.
// 토큰은 한 번만 쓸 수 있으므로 take() 가 가져갈 때마다 위젯을 초기화해 다음 토큰을 받게 한다.

export const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
export const TURNSTILE_SITE_KEY = String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim()

let loading = null

/* api.js 를 한 번만 불러온다. 반환: window.turnstile */
export function loadTurnstile(win = window) {
  if (win.turnstile) return Promise.resolve(win.turnstile)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = win.document.createElement('script')
      s.src = SCRIPT_URL
      s.async = true
      s.onload = () => (win.turnstile ? resolve(win.turnstile) : reject(new Error('turnstile api missing')))
      s.onerror = () => { loading = null; reject(new Error('turnstile script failed')) }
      win.document.head.appendChild(s)
    })
  }
  return loading
}

/*
 * 위젯 하나. mount(el) 로 그리고, take() 로 토큰을 가져간다.
 * take: 토큰이 아직 없으면 waitMs 까지 기다린다. 사이트 키가 없거나 스크립트를 못 불러왔거나 시간이 지나면 null.
 */
export function createTurnstileWidget({ siteKey = TURNSTILE_SITE_KEY, load = loadTurnstile, waitMs = 30000 } = {}) {
  let api = null
  let id = null
  let token = null
  let failed = false
  let waiters = []

  function settle(t) {
    token = t
    const list = waiters
    waiters = []
    for (const w of list) w(t)
  }

  return {
    enabled: Boolean(siteKey),

    async mount(el) {
      if (!siteKey || !el || id !== null) return
      try {
        api = await load()
        id = api.render(el, {
          sitekey: siteKey,
          theme: 'auto',
          // 확인이 사용자 조작 없이 끝나면 상자를 그리지 않고, 조작이 필요할 때만 보인다
          appearance: 'interaction-only',
          callback: (t) => settle(t),
          'expired-callback': () => { token = null },
          'error-callback': () => { token = null },
        })
        failed = false
      } catch {
        failed = true
        settle(null)
      }
    },

    async take() {
      if (!siteKey || failed) return null
      let t = token
      if (!t) {
        t = await new Promise((resolve) => {
          waiters.push(resolve)
          setTimeout(() => resolve(null), waitMs)
        })
      }
      token = null
      if (api && id !== null) api.reset(id)
      return t || null
    },

    remove() {
      if (api && id !== null) api.remove(id)
      id = null
      token = null
    },
  }
}
