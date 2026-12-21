// 개발 전용 가짜 /api/ai 서버. allgomath-ai 없이 페이지와 게이트를 끝까지 돌려 보기 위한 것이다.
// 어떤 지문이 오든 아래 예시 문제(최대 부분합)의 산출물을 돌려준다. 응답 형식은 allgomath-ai README 의 API 절을 따른다.
// 시나리오(?fake= 값): ok 정상 완료, repair 무작위 입력 불일치 뒤 재질의로 수정, fail 수정 한도 소진으로 검증 불가,
// trace 첫 추적 삽입이 뷰 일치에 실패한 뒤 수정, none 추적 삽입이 계속 실패해 계획을 다시 받은 끝에 코드만 표시,
// noarbiter 재질의에서 둘 다 유지하고 중재 모델이 없어(409 NO_ARBITER) 검증 불가,
// escalate 삽입 수정 2회가 실패하고 상위 모델(escalate)이 통과, revise 계획 revise 뒤의 삽입이 통과,
// brutefix 완전탐색이 무작위 입력에서 틀리고 재질의에서 둘 다 유지, 중재가 풀이 편이라 완전탐색을 고쳐(bruteRepair) 통과,
// kitfail 키트 계측(format kit)이 매번 기록하지 않은 이름을 그려 키트 게이트에 실패, vocab 계획이 어휘 밖(VOCAB)으로 NONE,
// slowbrute 완전탐색이 예제 밖의 입력에서 끝나지 않아 무작위 대조를 못 하고 예제만 통과한 풀이로 끝까지 진행.
// format kit 계측은 kitfail 이 아니면 DEMO.composition 을 돌려준다.
// legacy: true 면 새 계약(mode escalate·revise, preVerdict.observed, 2,000자 넘는 detail, signals 선택 필드)을
// 모르는 서버처럼 400 INVALID_REQUEST 로 거절한다.

const SOLUTION = [
  "const input = require('fs').readFileSync(0, 'utf8').trim().split('\\n');",
  'const n = Number(input[0]);',
  "const a = input[1].split(' ').map(Number);",
  'const dp = new Array(n).fill(0);',
  'dp[0] = a[0];',
  'let best = dp[0];',
  'for (let i = 1; i < n; i++) {',
  '  dp[i] = Math.max(a[i], dp[i - 1] + a[i]);',
  '  if (dp[i] > best) {',
  '    best = dp[i];',
  '  }',
  '}',
  'console.log(String(best));',
].join('\n')

// 13번째 원소부터 새 구간을 시작하지 않아 긴 입력에서 틀린다(예제는 길이 10 이하라 통과)
const BUGGY = SOLUTION.replace('  dp[i] = Math.max(a[i], dp[i - 1] + a[i]);', '  dp[i] = i > 12 ? dp[i - 1] + a[i] : Math.max(a[i], dp[i - 1] + a[i]);')

const BRUTE = [
  "const input = require('fs').readFileSync(0, 'utf8').trim().split('\\n');",
  'const n = Number(input[0]);',
  "const a = input[1].split(' ').map(Number);",
  'let best = -Infinity;',
  'for (let i = 0; i < n; i++) {',
  '  let s = 0;',
  '  for (let j = i; j < n; j++) {',
  '    s += a[j];',
  '    if (s > best) {',
  '      best = s;',
  '    }',
  '  }',
  '}',
  'console.log(String(best));',
].join('\n')

// 13번째 원소부터 시작하는 구간을 보지 않아 긴 입력에서 틀리는 완전탐색(예제는 길이 10 이하라 통과)
const BUGGY_BRUTE = { code: BRUTE.replace('for (let i = 0; i < n; i++) {', 'for (let i = 0; i < Math.min(n, 12); i++) {'), checker: null }

/* 예제 입력이 아니면 끝나지 않는 완전탐색. 무작위 입력마다 시간 초과가 난다 */
function slowBrute(samples) {
  const known = JSON.stringify(samples.map((s) => s.input.trim()))
  const guard = `if (!${known}.includes(input.join('\\n'))) {\n  while (true) {}\n}`
  return { code: BRUTE.replace('const n = Number(input[0]);', `${guard}\nconst n = Number(input[0]);`), checker: null }
}

const PYTHON = [
  'import sys',
  'data = sys.stdin.read().split()',
  'n = int(data[0])',
  'a = list(map(int, data[1:1 + n]))',
  'dp = [0] * n',
  'dp[0] = a[0]',
  'best = dp[0]',
  'for i in range(1, n):',
  '    dp[i] = max(a[i], dp[i - 1] + a[i])',
  '    if dp[i] > best:',
  '        best = dp[i]',
  'print(best)',
].join('\n')

export const DEMO = {
  statement: [
    'N개의 정수로 이루어진 수열 A가 주어진다. 연속한 한 개 이상의 수를 골라 합을 구할 때 가능한 가장 큰 합을 출력한다.',
    '',
    '입력: 첫째 줄에 N(1 <= N <= 100,000), 둘째 줄에 A의 원소 N개(-1,000 이상 1,000 이하)가 공백으로 주어진다.',
    '출력: 가장 큰 연속 부분합을 출력한다.',
  ].join('\n'),
  samples: [
    { input: '8\n4 -6 2 3 -1 5 -9 7\n', output: '9\n' },
    { input: '6\n-3 8 -2 4 -10 6\n', output: '10\n' },
    { input: '4\n-2 -5 -3 -9\n', output: '-2\n' },
  ],
  ir: {
    schema: 'agm-ir/1',
    screen: { isProblem: true, interactive: false, missingContent: false, reason: '' },
    limits: { timeMs: 1000, memoryMb: 128 },
    judge: { type: 'exact', floatAbs: null, floatRel: null, specialRule: null },
    vars: [
      { name: 'N', type: 'int', min: 1, max: 100000, charset: null },
      { name: 'A', type: 'int', min: -1000, max: 1000, charset: null },
    ],
    input: [{ line: ['N'] }, { line: [{ array: 'A', len: 'N' }] }],
    multiTest: null,
    structure: { kind: 'none', notes: '' },
    unmodeledConstraints: [],
    output: { summary: '가장 큰 연속 부분합 하나', lines: '1', maxAbs: '100000000' },
    restatement: '정수 N개 가운데 이어진 구간 하나를 골라 그 합이 가장 크게 되는 값을 구합니다.',
    ambiguities: [],
    difficulty: { tier: 'silver', confidence: 0.8 },
    tags: ['dp'],
  },
  solution: { code: SOLUTION, complexity: 'O(N)', usesBigInt: false, approach: 'i 에서 끝나는 최대 부분합 dp[i] 를 왼쪽부터 채웁니다.' },
  buggy: { code: BUGGY, complexity: 'O(N)', usesBigInt: false, approach: 'i 에서 끝나는 최대 부분합 dp[i] 를 왼쪽부터 채웁니다.' },
  // 시각화용 풀이. 줄 번호가 같아야 같은 삽입 목록을 쓸 수 있어 끝에 줄 하나만 더한다
  vizSolution: { code: `${SOLUTION}\nconst vizDone = true;`, complexity: 'O(N)', usesBigInt: false, approach: 'dp 표를 힙처럼 채웁니다.' },
  brute: { code: BRUTE, checker: null },
  plan: {
    grade: 'FULL',
    reasons: [],
    views: [
      { id: 'dp', type: 'array1d', bind: 'dp', bindScope: 'top', why: 'i 에서 끝나는 최대 부분합 표' },
      { id: 'v', type: 'scalars', bind: null, bindScope: 'top', why: '현재 위치와 지금까지의 최댓값' },
    ],
    notShown: [],
    focusSample: 1,
    expectedFrames: 40,
    keyMoments: ['dp[i] 를 정하는 줄'],
  },
  insertions: {
    insertions: [
      { afterLine: 4, call: "__t.view('dp', 'array1d', { size: n, fill: 0, title: 'dp[i]' })" },
      { afterLine: 4, call: "__t.view('v', 'scalars', { title: 'variables' })" },
      { afterLine: 5, call: "__t.set('dp', 0, dp[0])" },
      { afterLine: 6, call: "__t.set('v', 'best', best)" },
      { afterLine: 8, call: '__t.begin()' },
      { afterLine: 8, call: "__t.mark('dp', i - 1, 'done')" },
      { afterLine: 8, call: "__t.set('dp', i, dp[i])" },
      { afterLine: 8, call: "__t.mark('dp', i, 'active')" },
      { afterLine: 8, call: "__t.set('v', 'i', i)" },
      { afterLine: 8, call: '__t.end()' },
      { afterLine: 10, call: "__t.set('v', 'best', best)" },
      { afterLine: 12, call: "__t.mark('dp', n - 1, 'path')" },
    ],
    notes: [{ afterLine: 8, text: 'dp[i] 는 a[i] 혼자이거나 dp[i-1] 에 a[i] 를 더한 값 중 큰 쪽입니다.' }],
  },
  // 키트 경로의 구성(format kit 계측 산출물). 줄 번호는 SOLUTION 기준
  composition: {
    insertions: [
      { afterLine: 6, call: '__t.rec({ dp, best })' },
      { afterLine: 8, call: '__t.rec({ dp, i })' },
      { afterLine: 11, call: '__t.rec({ best })' },
    ],
    notes: [{ afterLine: 8, text: 'dp[i] 는 a[i] 혼자이거나 dp[i-1] 에 a[i] 를 더한 값 중 큰 쪽입니다.' }],
    scene: ["kit.array('dp', { title: 'dp[i]', marks: [{ tag: 'active', at: 'i' }], pointers: [{ name: 'i', at: 'i' }] })"],
    notShown: [],
    claims: [],
  },
  translation: { language: 'python', code: PYTHON, lineMap: [[1, 1], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [13, 12]], notes: [] },
}

const FAKE_QUOTA = 3
const VIZ_TARGET = { category: 'heap', structure: 'heap' }

function hexHash(s) {
  let h = 0x811c9dc5
  let out = ''
  for (let round = 0; round < 8; round++) {
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + round; h = Math.imul(h, 0x01000193) >>> 0 }
    out += h.toString(16).padStart(8, '0')
  }
  return out
}

function uuid() {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `00000000-0000-4000-8000-${String(Date.now()).padStart(12, '0').slice(-12)}`
}

/* axios 와 같은 모양({ data, status })을 돌려주는 가짜 http. delayMs 는 작업이 끝나기까지의 시간 */
/* legacy 서버가 거절할 본문이면 그 사유(Fastify 검증 문구 꼴), 아니면 null */
function legacyRejectReason(kind, body) {
  if (kind === 'signals') {
    const extra = (body.gates || []).some((g) => Object.keys(g).some((k) => !['gate', 'check', 'result'].includes(k)))
    return extra ? 'body/gates/0 must NOT have additional properties' : null
  }
  if (body.format) return 'body must NOT have additional properties'
  if (body.mode && !['first', 'repair', 'correction', 'requery', 'arbitrate', 'downgrade'].includes(body.mode)) return 'body/mode must be equal to one of the allowed values'
  if (body.preVerdict && Object.keys(body.preVerdict).some((k) => !['noState', 'scale', 'notes'].includes(k))) return 'body/preVerdict must NOT have additional properties'
  if (body.failure && typeof body.failure.detail === 'string' && body.failure.detail.length > 2000) return 'body/failure/detail must NOT have more than 2000 characters'
  return null
}

export function createFakeAiHttp({ scenario = 'ok', delayMs = 900, legacy = false } = {}) {
  const jobs = new Map()
  const versions = {}
  const runId = uuid()
  let hash = null
  let revised = false
  // 새 지문 하루 한도. 실행에서 처음 작업을 만들 때 1 줄고(전부 적중은 줄지 않음) 페이지를 다시 열면 처음 값으로 돌아간다
  let quotaLeft = FAKE_QUOTA
  let charged = false
  // 지문 해시별 단계 산출물(최신 버전부터 3개). 같은 지문을 다시 접수하면 적중으로 돌려준다
  const store = {}

  function charge() {
    if (charged) return
    if (quotaLeft <= 0) throw reject(429, 'NEW_PROBLEM_LIMIT')
    quotaLeft--
    charged = true
  }

  function reject(status, error, reason) {
    return Object.assign(new Error(error), { response: { status, data: reason ? { error, reason } : { error }, headers: {} } })
  }

  // spec: { stage, task, artifactStage?, data }. 산출물 단계면 봉투로, 아니면 작업 data 로 돌려준다
  function enqueue(specs) {
    const out = []
    for (const sp of specs) {
      const id = uuid()
      let artifact = null
      if (sp.artifactStage) {
        versions[sp.artifactStage] = (versions[sp.artifactStage] || 0) + 1
        artifact = { stage: sp.artifactStage, ver: versions[sp.artifactStage], model: 'fake', alias: 'fake', promptVersion: 'fake', createdAt: new Date().toISOString(), data: sp.data }
        if ((sp.artifactStage === 'insertions' || sp.artifactStage === 'composition') && versions.plan) artifact.planVer = versions.plan
        if (sp.required) artifact.required = sp.required
        if (sp.forStage) Object.assign(artifact, { forStage: sp.forStage, forVer: versions[sp.forStage] || null })
        const byStage = store[hash] || (store[hash] = {})
        byStage[sp.artifactStage] = [artifact, ...(byStage[sp.artifactStage] || [])].slice(0, 3)
      }
      jobs.set(id, { id, stage: sp.stage, task: sp.task, doneAt: Date.now() + delayMs, artifact, data: sp.artifactStage ? null : sp.data })
      out.push({ jobId: id, task: sp.task, model: 'fake' })
    }
    return { status: 202, data: { runId, jobs: out } }
  }

  function solveSpecs(mode, failure) {
    const buggyFirst = scenario === 'repair' || scenario === 'fail' || scenario === 'noarbiter'
    if (mode === 'first') {
      return [
        { stage: 'solve', task: 'solution', artifactStage: 'solution', data: buggyFirst ? DEMO.buggy : DEMO.solution },
        { stage: 'solve', task: 'brute', artifactStage: 'brute', data: scenario === 'brutefix' ? BUGGY_BRUTE : scenario === 'slowbrute' ? slowBrute(DEMO.samples) : DEMO.brute },
      ]
    }
    if (mode === 'requery') {
      return [
        scenario === 'repair'
          ? { stage: 'solve', task: 'requerySolution', artifactStage: 'solution', data: DEMO.solution }
          : { stage: 'solve', task: 'requerySolution', data: { decision: 'keep', reason: '출력이 맞습니다.' } },
        { stage: 'solve', task: 'requeryBrute', data: { decision: 'keep', reason: '정의대로 열거했습니다.' } },
      ]
    }
    if (mode === 'arbitrate') {
      if (scenario === 'noarbiter') throw reject(409, 'NO_ARBITER')
      const input = failure && failure.input
      return [{ stage: 'solve', task: 'arbitrate', data: { expectedOutput: input ? bruteOutput(input) : '', reasoning: '정의대로 계산했습니다.' } }]
    }
    if (mode === 'bruteRepair') return [{ stage: 'solve', task: 'bruteRepair', artifactStage: 'brute', data: DEMO.brute }]
    // 시각화용 풀이. vizfail 은 무작위 대조에 걸리는 풀이를 두 번 준다
    if (mode === 'vizSolve' || mode === 'vizRepair') {
      const code = scenario === 'vizfail' ? DEMO.buggy : DEMO.vizSolution
      return [{ stage: 'solve', task: mode === 'vizSolve' ? 'vizSolution' : 'vizSolutionRepair', artifactStage: 'viz-solution', data: { ...code, target: VIZ_TARGET } }]
    }
    return [{ stage: 'solve', task: 'solutionRepair', artifactStage: 'solution', data: scenario === 'fail' ? DEMO.buggy : DEMO.solution }]
  }

  async function post(url, body = {}) {
    if (url === '/fetch') throw reject(422, 'UNSUPPORTED_SITE', '가져오기 허용 목록이 비어 있습니다.')
    if (url === '/problems') {
      const h = hexHash(body.statement || '')
      const have = store[h] || {}
      if (have.ir) {
        // 서버와 같이 핵심 단계가 모두 있으면 hit, 아니면 partial. 적중 접수는 줄이지 않고 그 실행의 첫 단계 요청에서 줄인다
        hash = h
        charged = false
        const full = ['ir', 'solution', 'brute', 'plan', 'insertions'].every((s) => have[s])
        return { status: 200, data: { problemHash: h, cache: full ? 'hit' : 'partial', artifacts: { ...have }, jobId: null, runId } }
      }
      charged = false
      charge()
      hash = h
      const r = enqueue([{ stage: 'analyze', task: 'analyze', artifactStage: 'ir', data: DEMO.ir }])
      return { status: 202, data: { problemHash: hash, cache: 'miss', artifacts: {}, jobId: r.data.jobs[0].jobId, runId } }
    }
    const m = /^\/problems\/([0-9a-f]{64})\/(stages\/(\w+)|signals|feedback)$/.exec(url)
    if (!m) throw reject(404, 'NOT_FOUND')
    const legacyWhy = legacy ? legacyRejectReason(m[2] === 'signals' ? 'signals' : 'stage', body) : null
    if (legacyWhy) throw reject(400, 'INVALID_REQUEST', legacyWhy)
    if (m[2] === 'signals' || m[2] === 'feedback') return { status: 204, data: '' }
    const stage = m[3]
    const mode = body.mode
    charge()
    if (stage === 'analyze') return enqueue([{ stage, task: mode === 'first' ? 'analyze' : 'reanalyze', artifactStage: 'ir', data: DEMO.ir }])
    if (stage === 'solve') return enqueue(solveSpecs(mode, body.failure))
    if (stage === 'plan') {
      const down = { ...DEMO.plan, grade: 'PARTIAL', reasons: [{ code: 'FRAMES', detail: '기록을 줄였습니다.' }], notShown: ['구간 시작 위치'] }
      if (mode === 'revise') revised = true
      const task = mode === 'downgrade' ? 'planDowngrade' : mode === 'revise' ? 'planRevise' : 'plan'
      const target = body.target || 'solution'
      // viz, vizfail: 제출용 풀이의 계획이 대표 자료구조가 없다고 알린다
      const missing = (scenario === 'viz' || scenario === 'vizfail') && target === 'solution'
      const vocab = { ...DEMO.plan, grade: 'NONE', reasons: [{ code: 'VOCAB', detail: '그릴 뷰 유형이 없습니다.' }], views: [] }
      const data = mode === 'downgrade' ? down : scenario === 'vocab' ? vocab : missing ? { ...DEMO.plan, structureMissing: { ...VIZ_TARGET, reason: '풀이가 배열 하나로 답을 구해 힙을 만들지 않습니다.' } } : DEMO.plan
      return enqueue([{ stage, task, artifactStage: 'plan', data, forStage: target }])
    }
    if (stage === 'instrument' && body.format === 'kit') {
      const task = mode === 'repair' ? 'composeRepair' : mode === 'escalate' ? 'composeEscalate' : 'compose'
      const data = scenario === 'kitfail' ? { ...DEMO.composition, scene: ["kit.array('nope')"] } : DEMO.composition
      const required = scenario === 'vocab' ? [] : [{ role: 'main', types: ['array1d'] }]
      return enqueue([{ stage, task, artifactStage: 'composition', data, forStage: body.target || 'solution', required }])
    }
    if (stage === 'instrument') {
      // dp[0] 기록을 빼면 최종 dp 뷰가 실제 배열과 달라 뷰 일치 검사에 걸린다
      const bad = { insertions: DEMO.insertions.insertions.filter((x) => x.afterLine !== 5), notes: [] }
      const useBad = scenario === 'none' ||
        (scenario === 'trace' && mode !== 'repair') ||
        (scenario === 'escalate' && mode !== 'escalate') ||
        (scenario === 'revise' && !revised)
      // 재생 품질 점검용: 반복 전에 한 번만 찍은 포인터 i 는 변수 i 가 바뀌어도 0 에 남는다(포인터 잔류).
      // stale 은 수정해도 그대로, stalefix 는 수정본이 정상, stalebad 는 수정본이 뷰 일치 검사에 걸린다
      const stale = { insertions: [...DEMO.insertions.insertions, { afterLine: 6, call: "__t.pointer('dp', 'i', 0)" }], notes: [] }
      const useStale = scenario === 'stale' || (scenario === 'stalefix' && mode !== 'repair') || (scenario === 'stalebad' && mode !== 'repair')
      const task = mode === 'repair' ? 'instrumentRepair' : mode === 'escalate' ? 'instrumentEscalate' : 'instrument'
      const data = useBad || (scenario === 'stalebad' && mode === 'repair') ? bad : useStale ? stale : DEMO.insertions
      return enqueue([{ stage, task, artifactStage: 'insertions', data, forStage: body.target || 'solution' }])
    }
    if (stage === 'translate') return enqueue([{ stage, task: 'translatePython', artifactStage: 'translation-python', data: DEMO.translation }])
    // 틀린 변형: nomistake 는 풀이를 바꾸지 않은 변형(반례 없음), 그 밖에는 긴 입력에서만 틀리는 BUGGY
    if (stage === 'mistake') {
      const target = body.target || 'solution'
      const base = target === 'viz-solution' ? DEMO.vizSolution.code : DEMO.solution.code
      const data = scenario === 'nomistake'
        ? { code: base, idea: '바꾼 곳이 없습니다.', changedLines: [], why: '바꾼 곳이 없습니다.' }
        : { code: BUGGY, idea: '13번째 원소부터는 새 구간을 시작하지 않습니다.', changedLines: [8], why: '앞 구간의 합이 음수여도 이어 붙여, 원소가 13개를 넘는 입력에서 답이 작아질 수 있습니다.' }
      return enqueue([{ stage, task: 'mistake', artifactStage: 'mistake', data, forStage: target }])
    }
    throw reject(400, 'INVALID_REQUEST')
  }

  async function get(url) {
    if (/^\/quota(\?|$)/.test(url)) return { status: 200, data: { newProblem: { remaining: quotaLeft, limit: FAKE_QUOTA, resetInSec: 3600 } } }
    const m = /^\/jobs\/([^?]+)(?:\?waitMs=(\d+))?$/.exec(url)
    const j = m && jobs.get(m[1])
    if (!j) throw reject(404, 'JOB_NOT_FOUND')
    // waitMs 가 있으면 실제 서버처럼 작업이 끝나거나 그 시간이 지날 때까지 응답을 미룬다
    const hold = Math.min(Number(m[2] || 0), j.doneAt - Date.now())
    if (hold > 0) await new Promise((r) => setTimeout(r, hold))
    const base = { jobId: j.id, runId, problemHash: hash, stage: j.stage, task: j.task, model: 'fake', error: null }
    if (Date.now() < j.doneAt) return { status: 200, data: { ...base, status: 'running', result: null } }
    return { status: 200, data: { ...base, status: 'done', result: { artifact: j.artifact, data: j.data } } }
  }

  return { post, get }
}

function bruteOutput(input) {
  const lines = input.trim().split('\n')
  const n = Number(lines[0])
  const a = lines[1].split(' ').map(Number)
  let best = -Infinity
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = i; j < n; j++) { s += a[j]; if (s > best) best = s }
  }
  return `${best}\n`
}
