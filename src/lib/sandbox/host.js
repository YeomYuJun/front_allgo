// 출처 없는 sandbox iframe 을 만들고 코드 실행 요청을 순서대로 보낸다.
// 실행 결과: { status, stdout, stderr, error, timeMs, extra }
// status: ok | error | timeout | recursion | output-limit | crashed | unavailable

export const PYODIDE_VERSION = '314.0.8'

const RUNNING_KEY = 'agm_sandbox_running'
const WATCHDOG_EXTRA_MS = 5000
const PY_BOOT_MS = 120000
const JS_BOOT_MS = 10000

function storage() {
  try { return window.sessionStorage } catch { return null }
}

// 직전 페이지가 실행 도중 끝났으면 그 표시를 돌려주고 지운다. 없으면 null.
export function consumeAbnormalExit() {
  const s = storage()
  if (!s) return null
  const raw = s.getItem(RUNNING_KEY)
  if (!raw) return null
  s.removeItem(RUNNING_KEY)
  try { return JSON.parse(raw) } catch { return { lang: null, at: null } }
}

function markRunning(lang) {
  const s = storage()
  if (s) s.setItem(RUNNING_KEY, JSON.stringify({ lang, at: Date.now() }))
}

function clearRunning() {
  const s = storage()
  if (s) s.removeItem(RUNNING_KEY)
}

// 탭이 보일 때까지 기다린다. 백그라운드 탭에서는 타이머가 늦게 돌아 시간 검사가 틀어진다.
export function whenVisible(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || doc.visibilityState !== 'hidden') return Promise.resolve()
  return new Promise((resolve) => {
    const on = () => {
      if (doc.visibilityState === 'hidden') return
      doc.removeEventListener('visibilitychange', on)
      resolve()
    }
    doc.addEventListener('visibilitychange', on)
  })
}

export const PYODIDE_FILES = ['pyodide.js', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']

// 일반 출처의 부모가 Pyodide 파일을 받는다. 출처 없는 iframe 은 HTTP 캐시를 다시 쓰지 못하므로 여기서 받아 넘긴다.
export async function fetchPyodideFiles(version, fetchImpl = fetch) {
  const base = '/vendor/pyodide/' + version + '/'
  const files = {}
  await Promise.all(PYODIDE_FILES.map(async (name) => {
    const res = await fetchImpl(base + name)
    if (!res.ok) throw new Error(name + ' ' + res.status)
    files[name] = await res.arrayBuffer()
  }))
  return files
}

function failure(status, message) {
  return { status, stdout: '', stderr: '', error: message ? { name: 'Host', message, line: null } : null, timeMs: 0, extra: null }
}

// lang: 'js' | 'py'. run() 은 한 번에 하나씩 처리하고 나머지는 큐에 쌓는다.
export function createSandboxHost({ lang = 'js', pyodideVersion = PYODIDE_VERSION, container = null } = {}) {
  const src = lang === 'py' ? '/sandbox-py.html' : '/sandbox.html'
  let iframe = null
  let ready = null
  let seq = 0
  let chain = Promise.resolve()
  let disposed = false
  let booted = lang !== 'py'
  let filesSent = false
  const pending = new Map()

  // 자기가 만든 iframe 이 보낸 메시지만 받는다. 출처 없는 문서가 보낸 메시지의 origin 은 'null' 이다.
  function onMessage(ev) {
    if (!iframe || ev.source !== iframe.contentWindow || ev.origin !== 'null') return
    const d = ev.data
    if (!d) return
    if (d.type === 'ready' && iframe._resolveReady) {
      iframe._resolveReady()
      iframe._resolveReady = null
      return
    }
    if (d.type === 'result' && pending.has(d.id)) {
      const p = pending.get(d.id)
      pending.delete(d.id)
      p(d)
    }
  }
  window.addEventListener('message', onMessage)

  const onPageHide = () => clearRunning()
  window.addEventListener('pagehide', onPageHide)

  function destroyFrame() {
    if (iframe) iframe.remove()
    iframe = null
    ready = null
    booted = lang !== 'py'
    filesSent = false
  }

  function ensureFrame() {
    if (ready) return ready
    const f = document.createElement('iframe')
    f.setAttribute('sandbox', 'allow-scripts')
    f.setAttribute('aria-hidden', 'true')
    f.tabIndex = -1
    f.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden'
    ready = new Promise((resolve) => { f._resolveReady = resolve })
    f.src = src
    ;(container || document.body).appendChild(f)
    iframe = f
    return ready
  }

  async function runNow(req) {
    if (disposed) return failure('crashed', 'host disposed')
    await whenVisible()
    // sandbox 문서가 ready 를 보내지 않으면(404, 프레임 차단, 스크립트 오류) 기다리지 않고 끝낸다
    let loadTimer = null
    const loaded = await Promise.race([
      ensureFrame().then(() => true),
      new Promise((resolve) => { loadTimer = setTimeout(() => resolve(false), JS_BOOT_MS) }),
    ])
    clearTimeout(loadTimer)
    if (disposed) return failure('crashed', 'host disposed')
    if (!loaded) {
      destroyFrame()
      return failure('crashed', 'sandbox page did not load')
    }
    const id = ++seq
    const timeoutMs = Math.max(1, Number(req.timeoutMs) || 2000)
    const bootMs = lang === 'py' && !booted ? PY_BOOT_MS : JS_BOOT_MS
    // iframe 하나에 한 번 파일을 넘긴다. 받지 못하면 iframe 이 직접 받는 경로로 간다.
    let files = null
    if (lang === 'py' && !filesSent) {
      try { files = await fetchPyodideFiles(pyodideVersion) } catch { files = null }
      filesSent = true
    }
    // 파일을 받는 동안 dispose 되었으면 iframe 이 없다
    if (disposed || !iframe) return failure('crashed', 'host disposed')
    markRunning(lang)
    const res = await new Promise((resolve) => {
      // iframe 이 응답하지 않으면(메모리 고갈 등) iframe 을 버리고 다음 실행에서 새로 만든다.
      const watchdog = setTimeout(() => {
        pending.delete(id)
        destroyFrame()
        resolve(failure('crashed', 'sandbox did not respond'))
      }, timeoutMs + bootMs + WATCHDOG_EXTRA_MS)
      pending.set(id, (d) => {
        clearTimeout(watchdog)
        resolve({
          status: d.status,
          stdout: d.stdout || '',
          stderr: d.stderr || '',
          error: d.error || null,
          timeMs: d.timeMs || 0,
          extra: d.extra == null ? null : d.extra,
          ...(d.bootMs != null ? { bootMs: d.bootMs, runtimeVersion: d.runtimeVersion } : {}),
        })
      })
      // 출처 없는 문서는 대상 출처로 지정할 수 없어 '*' 로 보낸다. 보내는 것은 실행할 코드와 입력뿐이다.
      iframe.contentWindow.postMessage({
        type: 'run', id,
        code: String(req.code),
        stdin: req.stdin == null ? '' : String(req.stdin),
        timeoutMs,
        seed: req.seed == null ? 0 : req.seed,
        prelude: req.prelude || null,
        pyodideVersion: lang === 'py' ? pyodideVersion : undefined,
        files,
      }, '*', files ? Object.values(files) : [])
    })
    clearRunning()
    if (lang === 'py' && res.status !== 'unavailable' && res.status !== 'crashed') booted = true
    if (res.status === 'timeout' && lang === 'py') booted = false
    return res
  }

  // req: { code, stdin, timeoutMs, seed, prelude }
  // prelude: 사용자 코드 앞에 실행할 함수 본문(JS 만). { globals, collect } 를 돌려주면
  // globals 는 사용자 코드의 전역 이름으로, collect() 결과는 extra 로 돌아온다.
  function run(req) {
    const p = chain.then(() => runNow(req))
    chain = p.catch(() => {})
    return p
  }

  function dispose() {
    disposed = true
    window.removeEventListener('message', onMessage)
    window.removeEventListener('pagehide', onPageHide)
    for (const resolve of pending.values()) resolve({ status: 'crashed', error: { name: 'Host', message: 'host disposed', line: null } })
    pending.clear()
    destroyFrame()
    clearRunning()
  }

  return { lang, run, dispose }
}

// 게이트가 쓰는 실행 함수. 언어별 host 를 처음 쓸 때 만든다. run(lang, req) -> 실행 결과
// req.lane(JS 만, 1 이상의 정수)이 있으면 그 번호의 host(iframe)를 따로 써서 기본 host 의 실행과 동시에 돈다
export function createSandboxRunner(opts = {}) {
  const hosts = {}
  return {
    run(lang, req) {
      const key = lang === 'js' && req && req.lane ? `${lang}:${req.lane}` : lang
      if (!hosts[key]) hosts[key] = createSandboxHost({ ...opts, lang })
      return hosts[key].run(req)
    },
    dispose() {
      for (const h of Object.values(hosts)) h.dispose()
    },
  }
}
