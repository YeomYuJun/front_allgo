// sandbox.html 의 실행 순서를 node 에서 흉내 낸다: prelude 로 전역을 만들고 풀이를 함수 본문으로 실행
// Python 은 vendor 가 없는 개발 환경처럼 unavailable 을 돌려준다
export function fakeRun(lang, req) {
  if (lang === 'py') return Promise.resolve({ status: 'unavailable', stdout: '', stderr: '', error: { name: 'Host', message: 'no runtime', line: null }, timeMs: 0, extra: null })
  const out = []
  const consoleShim = { log: (...a) => out.push(`${a.map(String).join(' ')}\n`) }
  const require = (m) => {
    if (m === 'fs') return { readFileSync: () => req.stdin }
    throw new Error(`module ${m} not available`)
  }
  let globals = {}
  let collect = null
  let status = 'ok'
  let error = null
  try {
    if (req.prelude) {
      const r = new Function('ctx', req.prelude)({ seed: req.seed })
      globals = r.globals
      collect = r.collect
    }
    const names = ['require', 'module', 'exports', 'console', ...Object.keys(globals)]
    new Function(...names, req.code)(require, { exports: {} }, {}, consoleShim, ...Object.values(globals))
  } catch (e) {
    status = 'error'
    error = { name: e.name, message: e.message, line: null }
  }
  let extra = null
  if (collect) extra = collect()
  return Promise.resolve({ status, stdout: out.join(''), stderr: '', error, timeMs: 1, extra })
}
