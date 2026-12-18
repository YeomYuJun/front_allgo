// AI Problem Lab 의 실행 상태. 페이지보다 오래 살아서, 다른 페이지를 다녀와도 진행 중인 분석과 결과가 남는다.
// 개발 서버에서 ?fake=ok|repair|fail|trace|none|escalate|revise 를 붙이면 allgomath-ai 대신 가짜 응답을 쓴다.
// 가짜 모듈은 개발 빌드에서만 동적으로 불러오므로 운영 번들에 들어가지 않는다.
import { reactive, ref } from 'vue'
import { useAiPipeline } from './useAiPipeline.js'
import { aiApi, createAiApi } from '../services/aiApi.js'
import { createRecentProblems, RECENT_KEY } from '../lib/recentProblems.js'

let session = null

function create() {
  const scenario = import.meta.env.DEV ? new URLSearchParams(location.search).get('fake') : null
  const demo = ref(null)
  const apiReady = scenario
    ? import('../services/aiFake.js').then((m) => { demo.value = m.DEMO; return createAiApi({ http: m.createFakeAiHttp({ scenario }) }) })
    : Promise.resolve(aiApi())
  // 메서드 호출을 실제 api 가 준비된 뒤로 미루는 얇은 대리 객체
  const api = new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : async (...args) => (await apiReady)[k](...args)) })
  const store = createRecentProblems({ key: scenario ? `${RECENT_KEY}:fake` : RECENT_KEY })
  const recent = reactive({ items: store.list() })
  const synced = (fn) => (...args) => { fn(...args); recent.items = store.list() }
  const saved = { get: store.get, put: synced(store.put), update: synced(store.update), remove: synced(store.remove), clear: synced(store.clear) }
  // 흔한 실수는 버튼을 눌렀을 때만 요청한다(pipe.requestMistake)
  const pipe = useAiPipeline({ api, mistake: 'off', recent: saved })
  // 개발 서버에서만: 저장한 실행 기록을 열어 재생 화면을 재현한다(scripts/ai-playback.mjs)
  if (import.meta.env.DEV && typeof window !== 'undefined') window.__agmOpenRecord = (rec) => pipe.openRecord(rec)
  return { api, demo, pipe, recent, saved }
}

export function aiSession() {
  if (!session) session = create()
  return session
}
