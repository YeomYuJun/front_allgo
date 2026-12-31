# AI Problem Lab 평가 도구

`scripts/ai-eval.mjs` 는 평가 세트(`eval/problems/*.json`) 전체를 AI Problem Lab 파이프라인에 돌려 문제별 통과 여부(아래 "통과 기준"), 게이트 통과율, 기대 등급 일치율, 거짓 거절률, 건당 비용을 잰다. 운영자 PC 에서만 돌리는 도구이고 사용자 요청을 거치지 않는다.

## 구성

- 서버: `allgomath-ai` 의 평가 전용 진입점 `dist/eval/main.js`. 도구가 직접 띄우고 끝나면 끈다. `127.0.0.1` 에만 열고 Redis 대신 프로세스 메모리 저장소를 쓴다. 그래서 공유 Redis 의 산출물 캐시와 일일 예산 원장(`ai:budget`)을 건드리지 않고, 설정마다 캐시가 비어 있는 상태에서 시작한다.
- 브라우저: Playwright 헤드리스 chromium 1개. Vite 개발 서버(기본 포트 5175)의 `eval/harness.html` 을 열어 실제 페이지와 같은 `useAiPipeline`, 게이트 A~C, sandbox 로 문제를 돌린다. 이 페이지는 빌드 입력이 아니라 `dist` 에 들어가지 않는다.
- 비용: 평가 서버의 감사 로그(`eval/out/<실행>/<설정>/logs/ai-audit-*.jsonl`)에서 문제별·단계별 토큰과 금액을 읽는다. 접수 선별 호출(`event: "screen"`, 작업 이름 `screen`)도 문제의 금액에 넣는다.

## 준비

`allgomath-ai` 를 `feat/ai-eval` 이후 커밋으로 빌드한다. 실제 API 로 돌릴 때는 `ANTHROPIC_API_KEY` 가 든 파일이 있어야 한다. 기본은 `<--ai-dir>/.env` 이고 `--env-file` 로 바꾼다(도구가 `node --env-file` 로 읽는다). 다른 값(포트, 예산, 출처 비밀값, 로그 폴더, Guard·라우팅 덧씌우기)은 도구가 정한다.

```powershell
cd "D:\allgomath-project\allgomath-ai"
npm ci
npm run build
cd "D:\allgomath-project\front_allgo"
npm ci
```

Playwright 는 `package.json` 에 1.65.0 으로 고정되어 있다(chromium v1254). 그 브라우저가 이 PC 에 없을 때만 `npx playwright install chromium` 을 실행한다. 다른 chromium 을 쓰려면 `--chromium <실행 파일 경로>` 를 준다.

## 실행

명령은 `front_allgo` 폴더에서 실행한다.

```powershell
# API 비용 없이 끝까지 돌려 보기(문제 파일의 dryRun 블록으로 답하는 가짜 게이트웨이)
node scripts/ai-eval.mjs --dry-run

# 실제 API. 누적 비용이 $3 를 넘으면 멈춘다(--max-usd 가 없으면 총액 상한까지 남은 금액)
node scripts/ai-eval.mjs --max-usd 3 --no-audit

# 현재 라우팅과 Fable 켠 라우팅을 같은 세트에 차례로 돌려 비교표를 만든다
node scripts/ai-eval.mjs --compare config/eval/routing-fable.yml --max-usd 6

# 일부만
node scripts/ai-eval.mjs --only p01-shorter-ahead,p08-multiples-sum --max-usd 1
node scripts/ai-eval.mjs --category dp-1d,greedy --tier easy --no-audit

# 이전 실행과 통과 비교(통과에서 실패로 바뀐 문제를 따로 적는다)
node scripts/ai-eval.mjs --no-audit --baseline eval/out/<이전 실행 폴더>

# 이전 결과 폴더를 지금의 통과 기준과 실패 분류로 다시 판정(API 호출 없음). rescore.md 를 그 폴더에 쓴다. 카탈로그를 고치지 않으려면 --no-catalog
node scripts/ai-eval.mjs --rescore eval/out/<실행 폴더> --baseline eval/out/<비교할 폴더>

# 실행 규모로 고르기("실행 규모" 절). 같은 규모의 직전 실행과 지표를 비교한다
node scripts/ai-eval.mjs --scale smoke --no-audit --smoke-results eval/out/<저장 결과 폴더> --quality-replay eval/out/review/quality/<이름>
node scripts/ai-eval.mjs --scale sample --no-audit --total-cap 80 --max-usd 11
```

다른 FE 코드(예: `origin/main` 워크트리)를 잴 때는 이 도구로 `--fe-root` 와 `--ai-dir` 를 준다. 도구는 자기 `eval/harness.html`, `eval/harness.js` 를 `--fe-root` 의 `eval/` 에 복사해 같은 결과 형식을 얻는다. 그 폴더에는 `npm ci` 가, `--ai-dir` 에는 `npm run build` 가 되어 있어야 한다.

```powershell
node scripts/ai-eval.mjs --no-audit --fe-root ..\wt-baseline-fe --ai-dir ..\wt-baseline-ai --env-file ..\allgomath-ai\.env --problems eval\problems
```

`allgomath-ai` 가 `front_allgo` 옆 폴더가 아니면 `--ai-dir` 로 경로를 주거나 환경 변수를 둔다.

```powershell
$env:ALLGOMATH_AI_DIR = "D:\allgomath-project\allgomath-ai"
node scripts/ai-eval.mjs --dry-run
```

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--dry-run` | 끔 | Claude 대신 문제 파일의 `dryRun` 블록으로 답한다. `dryRun` 이 없는 문제는 건너뛴다 |
| `--max-usd <금액>` | 실제 실행: 총액 상한까지 남은 금액, dry-run: 3 | 이번 실행의 누적 비용 상한. 문제 하나가 끝날 때마다 감사 로그 합계로 확인하고, 넘으면 남은 문제를 돌리지 않는다. 서버 쪽 일일 예산도 남은 금액으로 띄워 한 문제 안에서도 넘지 않게 한다. 총액 상한까지 남은 금액보다 크면 시작하지 않는다 |
| `--total-cap <금액>` | 80 | 금액 원장 누계의 상한. 누계가 이 값에 닿았으면 실제 실행을 시작하지 않는다. 기본값은 2026-12-14 지급 크레딧의 회차 상한이다 |
| `--scale <smoke,sample,full>` | 없음 | 실행 규모("실행 규모" 절). 결과 폴더의 `metrics.json` 에 적고, 같은 규모의 직전 실행과 지표를 비교한다 |
| `--set <이름,...>` | 없음 | 세트 목록 파일 `eval/sets/<이름>.txt` 의 문제만 돌린다("실행 규모" 절). 목록의 id 가 문제 폴더에 없으면 시작하지 않는다 |
| `--tolerance <비율>` | 0.02 | `--scale` 비교에서 지표가 직전 실행보다 이 폭(0.02 는 2%p)보다 더 내려가면 종료 코드 2 |
| `--smoke-results <폴더,...>` | 없음 | `--scale smoke` 에서 dry-run 뒤에 다시 판정할 저장 결과 폴더. 폴더마다 `rescore.md`, `rescored.json` 을 그 폴더에 쓰고(카탈로그는 고치지 않는다) 지표를 스모크 보고서에 붙인다 |
| `--vision <폴더,...>` | 없음 | `scripts/ai-vision-judge.mjs` 출력 폴더. 그 `summary.json` 의 `results[]`(`{ id, verdict, fails }`)로 통과한 행에 `vision: { pass, verdict, fails }` 를 붙여 비전 판정 통과율("지표" 절)을 센다. API 를 부르지 않는다. 같은 id 는 뒤 폴더가 덮는다 |
| `--no-render` | 그림 | 렌더링 판정("지표" 절)을 하지 않는다. 렌더링 성공률은 판정하지 못함으로 남는다 |
| `--replay-gates <off,all,목록>` | off | 재생 품질 게이트 설정. 하네스가 파이프라인(`useAiPipeline` 의 `replayGates` 옵션)에 넘긴다. 목록은 `answer`, `dead`, `stale`, `place` 중 고른 쉼표 목록이고 `all` 은 넷 다 켠다. 게이트 C 의 검사 이름은 차례로 `answerShown`, `deadRecord`, `stalePointer`, `recordPlacement` 다. 품질 점검만 실패한 채 수정 한도를 다 써서 받아들인 검사 이름은 결과 행의 `result.replayGateChecks` 에 남는다. `off` 가 아니면 보고서 머리에 적는다 |
| `--limit <N>` | 전부 | 앞에서부터 N문제만 |
| `--only <id,...>` | 전부 | 지정한 id 만 |
| `--category <id,...>` | 전부 | 지정한 분류(`category`)의 문제만 |
| `--tier <easy,medium,hard>` | 전부(`hard` 제외) | 지정한 난이도(`tier`)의 문제만. `hard` 문제는 `--tier hard`, `--only`, `--set`, `--scale sample`, `--scale full` 로 고를 때만 돈다 |
| `--baseline <폴더>` | 없음 | 이전 실행 결과 폴더. 보고서 끝에 문제별 통과 비교와 통과에서 실패로 바뀐 문제를 적는다 |
| `--rescore <폴더>` | 없음 | 실행하지 않고 그 폴더의 `results.json` 을 지금의 통과 기준과 실패 분류("실패 분류" 절)로 다시 판정해 `rescore.md`, `rescored.json` 을 쓴다. 키트 기록으로 끝까지 간 행은 등급도 지금 규칙("실패 분류" 절의 키트 등급)으로 다시 계산한다. 분류·난이도는 문제 파일에서 채운다. 문제 파일은 `--problems` 를 주었으면 그 폴더, 주지 않았으면 `results.json` 의 `meta.problemsDir`(없으면 `eval/problems`)와 그 실행의 세트 목록 `dir` 폴더다. 재생 품질("통과 기준" 절)과 "지표" 절의 지표도 다시 계산한다. 렌더링 판정을 위해 Vite(`--port`)와 chromium 을 띄운다(`--no-render` 면 띄우지 않는다) |
| `--quality-replay <폴더,...>` | 없음 | `--rescore` 가 재생 봉투를 더 찾아볼 `ai-replay.mjs` 출력 폴더(`<id>/envelope.json`). 봉투는 `<결과 폴더>/<설정>/envelopes/<id>.json`, 이 폴더들, `<결과 폴더>/replay` 순으로 찾고, 없는 행의 재생 품질은 판정하지 않는다(`?`) |
| `--fe-root <폴더>` | 이 저장소 | Vite 루트로 쓸 FE 폴더. 이 도구의 하네스를 그 폴더의 `eval/` 에 복사한다 |
| `--env-file <파일>` | `<--ai-dir>/.env` | 평가 서버에 넘길 키 파일(실제 API 실행만. `--dry-run`, `--model-source cli` 에서는 넘기지 않는다) |
| `--model-source <api,cli>` | api | `cli` 면 평가 서버가 모델 호출을 구독으로 로그인한 Claude Code CLI(`claude -p`)로 대신한다(서버 환경 변수 `ALLGOMATH_AI_EVAL_CLI=1`, `allgomath-ai/README.md`). API 청구가 없고, 서버와 그 자식 프로세스에 `ANTHROPIC_API_KEY` 를 빈 값으로 넘긴다. 보고서의 금액은 CLI 가 보고한 토큰을 정가로 환산한 값이라 금액 원장에 적지 않고 총액 상한(`--total-cap`)도 보지 않는다(`--max-usd` 기본값 1000). 결과는 카탈로그(`--catalog`, `--rebuild-catalog`)에 넣지 않고, `--scale` 비교에서 다른 실행의 기준이 되지 않으며, 자신도 `--baseline` 을 주지 않으면 API 실행과 비교하지 않는다. 운영 호출과 출력 상한·프롬프트 캐시·서버 측 폴백이 달라 수치는 방향만 본다. `--dry-run`, `--scale smoke` 와 함께 쓸 수 없다 |
| `--concurrency <N>` | 1 | 헤드리스 페이지 N 개(1~16)가 공유 대기열에서 문제를 하나씩 가져가 동시에 돌린다. 결과 행은 문제 순서대로 둔다. 진행 중인 문제가 그 설정(`--compare` 의 설정마다)에서 지금까지 쓴 문제당 평균만큼 더 쓴다고 보고 누적이 `--max-usd` 를 넘으면 더 꺼내지 않는다. 서버가 `RUN_ACTIVE`, `RATE_LIMITED`, `QUEUE_FULL` 로 거절하거나 작업이 `Retry-After` 와 함께 실패하면 그 시간(없으면 10초, 최대 120초) 뒤 같은 문제를 4번까지 다시 돌린다. 평가 서버의 같은 IP 동시 실행 수는 `allgomath-ai/config/eval/guard.yml` 의 `limits.concurrency.runsPerIp` 다 |
| `--scene <off,fallback,prefer>` | off | 키트 경로 설정. 하네스가 파이프라인(`useAiPipeline` 의 `scene` 옵션)에 넘긴다. `fallback` 은 기존 계측이 실패해 코드만 표시로 갈 때와 계획 등급이 NONE 이고 사유에 `VOCAB` 이 있을 때 `format: 'kit'` 계측을 한다. `prefer` 는 키트 계측을 먼저 하고 실패하면 기존 계측을 한다. 보고서 머리에 값을 적는다 |
| `--mistake <off,on>` | off | 틀린 변형 설정. 하네스가 파이프라인(`useAiPipeline` 의 `mistake` 옵션)에 넘긴다. `on` 이면 시각화가 끝난 뒤 `mistake` 단계를 1회 요청하고, 브라우저가 예제와 생성 입력(작은 것부터 최대 200개)에서 정답 풀이와 출력이 다른 가장 작은 입력을 찾는다. 결과는 `result.mistake` 에 남고 판정에는 쓰지 않는다. `on` 이면 보고서 머리에 적는다 |
| `--custom <off,on>` | off | 모델이 쓴 구성 요소(`kit.custom`)를 받는다. `on` 이면 하네스 페이지를 `?custom=on` 으로 열고(개발 서버에서만 주소 값을 읽는다), 키트 구성 요청에 `custom: true` 를 보낸다. AI 서버의 `kit.customComponents`(평가 덧씌우기 `config/eval/guard.yml` 은 켬)도 켜져 있어야 모델이 custom 을 쓴다. 키트 게이트는 `customBuild` 에서 custom 코드를 sandbox 로 실행해 남은 예제마다 노드를 미리 만든다. 보고서 머리에 켬을 적는다 |
| `--code <baseline,branch>` | 자동 | 카탈로그에 적을 코드 구분. 없으면 `--fe-root` 가 이 저장소가 아닐 때 개선 전(baseline)으로 본다 |
| `--replay <폴더>` | 없음 | 고정 재생. 그 결과 폴더에서 게이트 B 를 통과한 문제만 고르고, 그 IR·풀이·완전탐색을 `<결과>/replay-seed.json`(`[{ hash, stage, data, model }]`)으로 써서 평가 서버에 `ALLGOMATH_AI_EVAL_SEED_FILE` 로 넘긴다. 서버가 시작할 때 저장소에 넣으면 브라우저는 캐시에서 풀이를 받고 계획·계측만 새로 요청한다(계획이 `structureMissing` 을 알리면 시각화용 풀이 `vizSolve`·`vizRepair` 도 요청한다). 접수가 캐시에 맞지 않은 문제가 나오면 더 꺼내지 않고 멈춘다 |
| `--extract-exemplars <폴더,...>` | 없음 | 실행하지 않고, 결과 폴더들에서 보조 세트(직접 쓴 문제) 통과 사례를 `eval/out/exemplars/<분류>/<id>.json`(문제 파일은 `--problems` 에서 읽는다)(`{ problem, solutionExcerpt, plan, insertions, source: "aux-pass", runId }`)으로 쓴다. 같은 문제는 나중 실행이 덮는다 |
| `--import-boj <번호,...>` | 없음 | 실행하지 않고 백준 문제를 받아 `eval/problems/boj-<번호>.json` 을 만든다. `--category`(하나)와 `--tier`(하나)가 필요하다. 아래 "백준 문제 가져오기" |
| `--catalog <파일>` | `../docs/ai-eval-catalog.md` | 실제 실행(과 실제 실행 결과의 `--rescore`)이 끝나면 생성 구간을 다시 쓸 카탈로그 문서 |
| `--no-catalog` | 갱신함 | 카탈로그 문서와 `eval/out/catalog.json` 을 갱신하지 않는다 |
| `--routing <파일>` | 없음 | 기준 실행에 쓸 라우팅 덧씌우기(`allgomath-ai` 폴더 기준 경로) |
| `--compare <파일,...>` | 없음 | 기준 실행 뒤에 이 라우팅 덧씌우기로 한 번씩 더 돌리고 비교표를 만든다 |
| `--no-audit` | 감사 켬 | 거짓 거절 감사를 하지 않는다 |
| `--problems <폴더>` | `eval/problems` | 평가 세트 폴더 |
| `--ai-dir <폴더>` | `../allgomath-ai` 또는 `ALLGOMATH_AI_DIR` | `allgomath-ai` 저장소 |
| `--out <폴더>` | `eval/out/<시각>` | 결과 폴더 |
| `--port`, `--ai-port`, `--admin-port` | 5175, 8091, 9191 | Vite, 평가 서버 HTTP, 평가 서버 관리 포트. `allgomath-ai` 커밋 `2946659` 부터 평가 진입점(`src/eval/main.ts`)이 `localhost`, `127.0.0.1` 의 5170-5299 포트 출처를 받으므로 `--port` 는 이 범위에서 고른다 |
| `--chromium <경로>` | Playwright 기본 | chromium 실행 파일 |

결과 폴더에는 `report.md`(첫머리의 실패 분류, 표, 통과 기준 집계, 지표, 금액, 실패 상세), `results.json`, `metrics.json`(실행 규모, 세트 목록, 첫 설정의 지표와 문제 id. 같은 규모의 직전 실행을 찾는 데 쓴다), 설정별 `logs/`(감사 로그), 설정별 `envelopes/<id>.json`(문제마다 프레임이 있는 첫 예제의 재생 봉투. 재생 품질 판정에 쓰고 `--rescore` 가 다시 읽는다), `*.metrics.prom`(종료 직전 `/metrics`)이 생긴다. `eval/out/` 은 git 에 올리지 않는다. Vite 의 HMR 은 끈 채로 띄우므로, 실행 중 다른 작업이 `src/` 를 고쳐도 페이지가 다시 불러와지지 않는다(이미 불러온 코드로 끝까지 돈다).

실행 도중 PC 절전이나 네트워크 단절로 일부 행이 infra 실패(`ended.error`, `harness-error`)로 끝났으면, 그 행만 `--only <id,...>`(세트 폴더 문제는 `--set` 과 함께)로 다른 결과 폴더에 다시 돌린 뒤 `node scripts/ai-merge-rows.mjs <원래 결과 폴더> <다시 돌린 결과 폴더>` 로 행과 재생 봉투를 바꿔 넣는다. 원래 `results.json` 은 `results.before-merge.json` 으로 남고 `meta.merged` 에 가져온 폴더와 문제 id 가 적힌다. `report.md` 와 `metrics.json` 은 다시 쓰지 않으므로 지표는 `ai-scorecard.mjs` 로 다시 센다. 구독 CLI 실행은 호출 하나의 제한 시간이 10분이라, 실행 중 PC 가 절전에 들어가면 깨어난 뒤의 행이 모두 실패한다.

## 저장 결과 재실행

`scripts/ai-replay.mjs` 는 결과 폴더의 `results.json` 에서 통과 행(저장된 `judge.pass`)을 골라, Claude API 없이 Vite 개발 서버(기본 포트 5176)의 `eval/replay.html` 에서 게이트 C 와 렌더러를 다시 돌린다(`--all` 이면 통과하지 않은 행도). 렌더러별 그림을 나란히 놓아 비교하는 데 쓴다. 재실행 여부와 무관하게 결과 행마다 과정 보고서를 쓴다.

```powershell
node scripts/ai-replay.mjs eval/out/<실행 폴더>
node scripts/ai-replay.mjs eval/out/<실행 폴더> --only boj-11000,boj-1715 --renderers legacy
node scripts/ai-replay.mjs eval/out/<실행 폴더> --all
```

- 입력: 풀이는 `artifacts.solution.code`, 시각화용 풀이로 통과한 행은 `trail` 에서 `versions['viz-solution']` 버전의 `viz-solution` 산출물이다. 계획은 `artifacts.plan`, 예제는 문제 파일의 `samples` 다. 삽입 목록은 같은 대상(풀이 또는 시각화용 풀이)으로 요청한 `insertions` 산출물 중 `versions.insertions` 버전을 먼저, 나머지를 최근 것부터 시도해 게이트 C 를 처음 통과한 것을 쓴다. seed 는 하네스와 같은 `<hash>:C` 다.
- 키트 기록 행(`result.record` 가 `kit`): 구성은 `artifacts.composition`, 없으면 `trail` 에서 `versions.composition` 버전의 `composition` 산출물이다. 게이트 C 대신 `runKitGate` 를 한 번 돌린다. `required`(역할 목록)는 `trail` 의 그 `composition` 작업 기록에서 `artifact.required`, 없으면 그 기록의 `required` 를 읽어 `sceneRole` 을 검사한다. 둘 다 없는 옛 결과는 빈 목록으로 돌려 `sceneMoves` 를 검사한다. 구성에 `custom` 이 있으면 설정과 무관하게 받아 `customBuild` 로 노드를 다시 만든다. 불변식을 무작위 입력으로도 검사하도록 IR 을 `artifacts.ir`, 없으면 `trail` 의 `versions.ir` 버전(없으면 마지막) `ir` 산출물에서 꺼내 넘긴다. IR 이 없으면 불변식은 예제로만 검사한다.
- 그림: 프레임이 있는 첫 예제의 봉투를 프레임 수의 0, 25, 50, 75, 100% 위치(반올림, 최소 1)에서 그린다. 렌더러는 `eval/replay.js` 의 등록표에 있는 것이다: `legacy`(`genericRenderer`), `kit`(`packages/scenekit/render/kitRenderer.js`, 기존 봉투는 `meta.views` 를 `fromLegacy` 로 바꾼 기본 구성으로 그린다), `stage`(3차원 무대, 높이 배수 1), `stage0`(3차원 무대, 높이 배수 0). 위치마다 렌더러를 새로 만들어 전환 없이 그린다. 키트 기록은 `kit`, `stage`, `stage0` 렌더러에 `{ record: 'kit', composition }` 을 넘겨 구성 줄로 그리고, 키트 기록을 그리지 못하는 `legacy` 칸은 "해당 없음" 이다.
- 3차원 무대(`stage`, `stage0`): 위치마다 무대가 멈출 때(`info().settled`, 10초 상한)까지 매 프레임 그린 뒤, 재생 캔버스와 무대 캔버스를 담은 상자를 Playwright 스크린숏으로 뜬다(WebGPU 캔버스는 `drawImage` 로 읽으면 비어 있다). 무대 렌더러를 쓰면 행마다 페이지를 새로 연다(한 페이지에서 무대를 수백 개 만들면 GPU 장치가 쌓여 그림이 비거나 WebGL2 로 내려간다). `summary.json` 의 `items[].renderers.stage` 에 `backend`(`webgpu` 또는 `webgl2`), `unsettled`(멈추기 전에 뜬 위치 수), `errors`(뜨지 못한 위치의 사유)가 붙는다. WebGPU 로 그리려면 `--gpu` 를 준다.
- 지표: `kit` 처럼 장면 노드를 내는 렌더러는 위치마다 `packages/scenekit/render/metrics.js` 로 캔버스 밖으로 나간 노드 수(`outside`)와 겹친 글자 수(`overlaps`)를 센다. `overlaps` 는 글자 상자끼리 겹친 쌍(`textText`)과 따로 놓인 글자(눈금, 라벨 등 `text` 노드)가 원이나 선을 덮는 쌍(`textShape`, 같은 값에서 나온 노드끼리는 빼고, 원은 1px 닿는 것도 셈)의 합이다. 문제별 값은 다섯 위치 중 가장 큰 값이다.
- 출력(`<결과 폴더>/replay/`): `index.html`(문제별로 렌더러를 행으로 나란히, 그림마다 지표, 맨 위에 렌더러별 예외·캔버스 밖·겹침 문제 목록), `<id>/<렌더러>-<위치%>.png`, `<id>/envelope.json`(그린 봉투), `summary.json`(행별 결과와 실패 사유 집계, `byRecord` 의 기록 방식별 행 수, `items[].checks` 의 재실행에서 돈 검사 이름, `items[].required` 의 읽은 역할 목록(못 읽었으면 null), `items[].renderers` 의 해당 없음 `{ na: true }`, `items[].renderers` 의 렌더러별 `{ error }` 또는 `{ outside, overlaps }`, 키트 기록 행의 `items[].claims`(재실행한 키트 게이트가 거른 불변식, `result.claims` 와 같은 모양, 불변식이 없으면 null)와 `items[].irFound`(IR 을 꺼냈는지), 그 목록을 모은 `claims`(`[{ id, claims }]`), 최종 구성이 모델이 쓴 구성 요소를 쓴 행의 목록 `custom`(`[{ id, custom: [{ name, why }] }]`), `metrics` 의 렌더러별 `{ errors, outside, overlaps }` 문제 id 목록). 꺼내지 못한 행은 `extract:<사유>`(문제 파일 없음, 잘린 산출물 등), 게이트 C 를 통과하지 못한 행은 `gateC:<실패 검사>` 로 센다.
- 과정 보고서(`<결과 폴더>/replay/<id>/process.html`, 모든 행): `trail` 순서대로 요청(단계, 모드, 형식, 대상, 수정 요청에 넣은 실패)과 작업(모델, 시간, 오류, 호출 비용, 입력 기록, 출력)을 놓는다. 입력 기록은 감사 로그(`<결과 폴더>/<설정>/logs/ai-audit-*.jsonl`)의 `event: 'prompt'` 줄(블록 이름·바이트·캐시, 유형 문서, 사용자 메시지, 같은 작업 id 의 줄이 여럿이면 차례로. 평가 덧씌우기의 `debug.recordPrompts` 가 켜져 있을 때만 생긴다)이고, 접수 선별의 입력 기록(작업 id 없음)은 보고서 맨 위에 둔다. 호출 비용은 같은 작업 id 의 `event: 'stage'` 줄이다. 키트 구성 출력은 구성 줄, 삽입, `notShown`, `claims`, `rationale`, `gaps`, `custom`(이름, 이유, 코드), `required` 를 보인다. 키트 기록의 재실행 결과에는 검사한 입력 수와 남은 불변식(평가한 프레임 수), 버린 불변식(사유, 처음 거짓이 된 입력·프레임·줄)을 표로 둔다. `index.html` 의 키트 기록 행에는 남음·버림 수를 한 줄로 적는다. 그 뒤에 원래 실행의 게이트 A~C 결과, 감사 로그의 게이트 신호(`event: 'signals'`), 행의 호출 비용 표와 합계, 재실행 결과와 그림을 둔다. 없는 기록은 "기록 없음" 이다. `index.html` 의 문제 제목 옆 "과정" 이 이 파일로 간다. `summary.json` 의 `gaps` 는 문제별 `{ id, gaps: [{ ver, state, why, closest }] }`(모든 구성 산출물에서 모아 같은 것을 하나로, `ver` 는 처음 나온 구성 버전)이고 `items[].gaps` 에도 같은 값이 있다.

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--all` | 끔 | 통과하지 않은 행도 재실행한다(입력을 꺼낼 수 있는 행만 그림이 나온다) |
| `--only <id,...>` | 통과 행 전부 | 지정한 id 만 |
| `--renderers <이름,...>` | 등록된 전부 | 그릴 렌더러 |
| `--problems <폴더>` | `results.json` 의 `meta.problemsDir`, 없으면 `eval/problems` | 문제 파일 폴더 |
| `--out <폴더>` | `<결과 폴더>/replay` | 출력 폴더 |
| `--size <WxH>` | `960x540` | 그림 크기 |
| `--port` | 5176 | Vite 포트 |
| `--chromium <경로>` | Playwright 기본 | chromium 실행 파일 |
| `--gpu` | 끔 | 시스템 Chrome(`channel: 'chrome'`)을 GPU 인자(`--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`)로 띄운다 |

## 화면 녹화 검토

운영 화면에서 본 재생 결함을 녹화와 저장 기록으로 확인하는 절차다. 두 스크립트 모두 Claude API 를 부르지 않는다. 결과는 `eval/out/review/<회차 이름>/` 에 모인다(git 밖).

1. AI Problem Lab 에서 문제를 재생하며 녹화한다(Windows 캡처 도구의 녹화는 `%USERPROFILE%\Videos\화면 녹화` 에 저장된다).
2. 같은 화면의 "보기 설정" 에서 "실행 기록 파일로 저장" 을 누른다. `allgomath-record-<문제>-<시각>.json` 이 내려받아진다. 지문, 예제, 계획, 풀이, 구성 또는 삽입 목록, 예제별 기록 봉투, 지금 보기 설정이 들어 있다.
3. 녹화를 시트로 만든다.
4. 저장 기록으로 단계 표와 점검 결과를 만들고, 필요하면 모든 단계를 그린다.

```powershell
node scripts/ai-video-sheet.mjs --latest 2 --case 2026-12-18-prefix-suffix
node scripts/ai-video-sheet.mjs "C:\Users\<사용자>\Videos\화면 녹화\화면 녹화 중 2026-12-18 115657.mp4" --case 2026-12-18-prefix-suffix
node scripts/ai-record.mjs "$env:USERPROFILE\Downloads\allgomath-record-<문제>-<시각>.json" --case 2026-12-18-prefix-suffix --render --gpu
```

`ai-video-sheet.mjs` 는 ffmpeg 와 ffprobe 를 환경 변수 `FFMPEG_DIR`, `PATH`, winget 설치 폴더(`%LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg*`) 순으로 찾는다. 없으면 `winget install Gyan.FFmpeg` 로 설치한다. 녹화마다 `<녹화 이름>/` 에 다음을 쓴다.

- `sheet-NN.jpg`: 초당 `--fps` 장을 `--cols` x `--rows` 로 이어 붙인 시트. 칸마다 녹화 시각을 적는다.
- `changes/NNN-mid.png`, `changes/NNN-settled.png`: 화면이 바뀐 구간마다 전환 도중과 끝난 뒤의 원본 해상도 프레임. `mpdecimate` 로 거의 같은 프레임을 버리고 남은 프레임을 `--gap` 초보다 가깝게 이어지는 구간으로 묶는다. 재생 중에는 발광이 다음 단계까지 남아 구간이 이어지므로 `--split` 초마다 끊는다. 전환 도중 프레임으로 값이 잠깐 틀리게 보이는 결함을 찾는다.
- 회차 폴더의 `video.md`: 녹화별 길이, 해상도, 구간 시각 표.

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--latest <N>` | 없음 | 녹화 폴더에서 최근 N 개 |
| `--case <이름>` | 오늘 날짜 | 회차 폴더 이름 |
| `--out <폴더>` | `eval/out/review/<--case>` | 출력 폴더 |
| `--fps`, `--cols`, `--rows`, `--width` | 1, 3, 6, 640 | 시트의 초당 칸 수, 열, 행, 칸 폭 |
| `--gap`, `--split` | 0.25, 0.95 | 구간을 묶는 간격과 한 구간의 최대 길이(초) |
| `--max-changes` | 80 | 뽑을 구간 수 상한 |

`ai-record.mjs` 는 회차 폴더의 `record/` 에 `steps.md` 를 쓴다. 예제마다 단계, 기록 줄(기록 호출을 넣은 줄), 보일 줄(재생 화면이 강조하는 줄, `packages/scenekit/trace/stepLine.js`), 코드, 바뀐 이름과 값, 설명을 표로 두고 아래 점검 결과를 붙인다.

- `line`: 기록 줄과 그 단계가 기록한 값을 쓴 줄이 다르다. 재생 화면은 쓴 줄을 보이므로 정보로만 본다.
- `pointer`: 단계의 코드 줄이 배열 칸을 읽는데(`a[k]`, 대입의 왼쪽은 뺀다) 그 배열의 구성 줄에 `pointers`, `cuts`, `marks` 가 없다. verbs 기록은 그 배열의 뷰에 `pointer`, `mark`, `swap` 기록이 한 번도 없으면 건다. 코드의 배열 이름과 뷰는 뷰 id, 계획의 `bind`, `sync`·`set` 호출이 넘기는 배열 이름으로 잇는다.
- `dead`, `skip`, `same`: 반복문 안에서 조건문 밖에 있는 `__t.rec` 호출이 같은 반복문의 다른 `__t.rec` 호출보다 프레임을 적게 냈다. `rec` 은 바뀐 값이 없으면 프레임을 내지 않는다. `dead` 는 한 번도 프레임을 내지 않음, `skip` 은 그 호출이 반복 본문의 첫 기록이라 값이 직전 바퀴와 같으면 바퀴의 시작 단계가 빠짐, `same` 은 그 밖이다.
  - `dead` 는 두 경우에도 건다. 기록 자리가 같은 블록의 `break`, `continue`, `return`, `throw` 뒤다(삽입 검사 `packages/scenekit/trace/insert.js` 의 `UNREACHABLE` 과 같은 판정, 두 기록 방식 공통). verbs 기록에서 반복문 안 조건문 밖의 기록 자리(줄)가 프레임을 한 번도 내지 않았는데 같은 반복문의 다른 자리는 냈다(뷰 선언, `begin`·`end`, 달라진 칸만 프레임을 내는 `sync` 는 세지 않는다).
- `invisible`: 단계의 장면(`packages/scenekit/render/model.js` 의 `sceneAt`)이 직전 단계와 같다. 그려지지 않은 이름만 바꾼 단계다.
- `answer`: 마지막 단계의 장면에 그 예제(봉투의 `meta.sample`)의 기대 출력의 마지막 토큰이 없다. 장면의 값 글자(출처가 있는 노드: 칸, 변수 값, 글 줄)에서 찾고, 그래프 노드 번호·간선 가중치·포인터 이름과 풀이의 반복 변수(`for` 의 초기식·증감식이 바꾸는 이름) 값은 뺀다. 수는 값으로, 영문 낱말은 대소문자 없이 비교하고, 글자 배열로 그린 낱말은 같은 줄의 칸을 이어 붙여 찾는다. 마지막 토큰이 수나 영문 낱말이 아니면(격자 출력 등) 판정하지 않는다. 테스트가 여럿인 출력은 마지막 테스트의 답만 본다.
- `stale`: 포인터의 자리는 그대로인데 같은 이름의 변수 값(화면의 변수 줄)이 두 번 이상 바뀌었다. 자리와 값의 차이(`i - 1` 같은 보정)는 보지 않고 바뀐 횟수만 센다. verbs 기록에 같은 자리에 다시 찍은 `pointer` 프레임이 있으면 갱신으로 센다. 트레이서는 같은 기록 자리의 두 번째 호출부터는 뷰 상태를 바꾸지 않는 기록(같은 값의 scalars·map, 같은 자리의 pointer, 같은 표시, 이미 있는 정점·간선)의 프레임을 내지 않으므로(`packages/scenekit/trace/state.js` 의 `isNoOp`), 그런 프레임은 그 자리의 첫 호출이나 옛 기록에만 있다.
- `lag`: 키트 기록에서 배열의 길이가 바뀐 단계인데, 그 단계를 만든 `__t.rec` 호출이 그 배열의 포인터가 읽는 이름을 기록하지 않았다. 포인터가 바뀌기 전 배열의 자리를 가리킨다.
- `active`: 한 줄에서 `active` 표시가 붙은 칸이 3칸 이상으로 늘었고, 표시됐던 칸 중 표시가 풀린 칸이 20% 이하다. 지나간 칸에 현재 표시가 남아 지금 칸을 구별할 수 없다.
- `cramped`: 마지막 장면에서 값 칸의 폭(맞춤 배율을 곱한 값, 기준 캔버스 800x480)이 12px 보다 좁다. verbs 기록의 배열(선언 크기 24 초과)·격자(칸 수 256 초과)는 전체 프레임 동안 쓰이지 않은 끝쪽 칸을 잘라 그린 장면으로 잰다(`packages/scenekit/render/model.js` 의 `usedExtents`). 쓰인 색인(격자는 행 번호와 열 번호 각각)이 0 부터 빈틈 없이 이어지지 않는 뷰와 채움값이 0 인 뷰는 자르지 않는다.

`--render` 면 Vite 개발 서버(기본 포트 5177)의 `eval/replay.html` 에서 게이트 없이 저장된 봉투를 그대로 그린다(`drawRecord`). 모든 단계(0부터 프레임 수까지)를 렌더러마다 `sample-<예제>/<렌더러>-NNN.png` 로 쓰고, ffmpeg 가 있으면 `<렌더러>-sheet.jpg`(4열, 칸마다 단계 번호)를 만든다. 3차원 무대는 8단계마다 페이지를 다시 연다. 페이지 배율은 1.5 다.

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--case <이름>`, `--out <폴더>` | 오늘 날짜, `eval/out/review/<--case>/record` | 출력 위치 |
| `--sample <번호,...>` | 전부 | 예제 번호(0부터) |
| `--render` | 끔 | 단계별 그림을 만든다 |
| `--renderers <이름,...>` | `kit,stage` | `eval/replay.js` 의 렌더러 |
| `--size <WxH>` | `1280x720` | 그림 크기(CSS px) |
| `--gpu` | 끔 | 시스템 Chrome 을 GPU 인자로 띄운다(`ai-replay.mjs` 와 같다) |
| `--port` | 5177 | Vite 포트 |

`ai-vision-judge.mjs` 는 `ai-record.mjs --render` 가 만든 단계 그림(`<steps 폴더>/<id>/steps.md`, `<id>/sample-1/stage-NNN.png`)을 모델에 보여 항목 A~G 를 판정한다. 실제 Claude API 를 부르므로 `--max-usd` 를 준다(Opus 5.5 로 문제당 약 $0.12). 출력은 `<out>/<id>.json`(항목별 `verdict`, `severity`, `frames`, `reason` 과 문제 판정 `verdict`: `ok` 또는 `defect`)과 `<out>/summary.json`(`results[]` 의 `{ id, verdict, fails, usd, ms }`, `passRate`, `--labels` 를 주면 정답지와의 일치 `agreement`)이다. 기본 출력 폴더는 steps 옆 `vision/` 이다. `ai-eval.mjs --vision <out>` 이 이 결과를 지표로 읽는다.

```powershell
node scripts/ai-vision-judge.mjs eval/out/review/<회차>/steps --labels eval/out/review/<회차>/labels.json --max-usd 2
node scripts/ai-vision-judge.mjs eval/out/review/<회차>/steps --score-only
```

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--only <id,...>` | 전부 | 판정할 문제 |
| `--labels <파일>` | 없음 | 눈 검토 정답지. 주면 항목·문제 판정의 일치율을 `summary.json` 의 `agreement` 에 적는다 |
| `--out <폴더>` | steps 옆 `vision/` | 출력 위치 |
| `--model`, `--effort`, `--frames` | `claude-opus-5-5`, `medium`, 8 | 판정 모델, 사고 강도, 보여 줄 단계 그림 수 |
| `--max-usd <금액>` | 2 | 이 실행의 금액 상한 |
| `--exclude <항목,...>` | `F,G` | 문제 판정에서 뺄 항목 |
| `--ai-dir` | `ALLGOMATH_AI_DIR`, 없으면 `../allgomath-ai`, 그것도 없으면 `../../allgomath-ai`(`package.json` 이 있는 폴더) | `@anthropic-ai/sdk` 를 불러올 `allgomath-ai` 폴더. 워크트리(`wt\<이름>`)에서 돌리면 `D:\allgomath-project\allgomath-ai` 가 잡힌다 |
| `--env-file` | `<--ai-dir>/.env` | 키 파일. `ANTHROPIC_API_KEY` 가 환경에 이미 있으면 읽지 않는다. `--score-only`, `--dry-run` 은 SDK 와 키를 쓰지 않는다 |
| `--score-only` | 끔 | API 없이 저장된 판정을 다시 집계한다 |
| `--dry-run` | 끔 | 고른 그림과 예약 금액만 출력한다 |

`ai-playback.mjs` 는 저장 기록을 개발 서버(기본 포트 5180)의 실제 AI Problem Lab 화면에 열고(개발 빌드에서만 있는 `window.__agmOpenRecord`, `useAiPipeline` 의 `openRecord`) 재생 버튼으로 끝까지 재생하는 동안 녹화한다. 시스템 Chrome 을 GPU 인자로 띄우고, 화면은 2538x1306 CSS px, 배율 1.5 다. 녹화 전에 페이지를 한 번 열어 첫 번들링을 끝내고, 녹화는 재생을 누르기 1초 전부터 무대 상자(`.pic`)만 잘라 `<이름>.mp4` 로 쓴다(자르기 전 원본은 `<이름>.webm`). 이어서 `ai-video-sheet.mjs` 로 시트와 바뀐 구간 프레임을 만든다. 사용자가 녹화하는 것과 같은 화면을 사람 없이 얻는 데 쓴다.

```powershell
node scripts/ai-playback.mjs eval/out/review/<회차>/records/boj-1915.json --case <회차> --speed 2
```

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--case <이름>`, `--out <폴더>` | 오늘 날짜, `eval/out/review/<--case>/playback` | 출력 위치 |
| `--speed <초당 단계 수>` | 2 | 재생 속도(속도 막대 `.rate`) |
| `--size <WxH>` | `2538x1306` | 화면 크기(CSS px) |
| `--query <주소 값>` | `renderer=kit&direct=on` | 페이지 주소에 붙이는 값. 기본값은 운영 빌드의 `VITE_AI_RENDERER`, `VITE_AI_DIRECT`(`.github/workflows/deploy-frontend.yml`)와 같은 설정이다. 개발 서버에는 이 환경 변수가 없어, 주소로 주지 않으면 verbs 기록을 운영과 다른 렌더러로 그린다 |
| `--no-sheet` | 끔 | 시트를 만들지 않는다 |
| `--port` | 5180 | Vite 포트 |

## 재생 품질 판정

통과 기준("통과 기준" 절)은 재생이 만들어졌는지를 본다. `scripts/ai-quality.mjs` 는 통과한 문제의 재생이 알고리즘의 단계를 제대로 보이는지를 저장된 결과로 다시 판정한다. Claude API 를 부르지 않는다. 결과 폴더를 `ai-replay.mjs` 로 먼저 다시 돌려 문제마다 `envelope.json`(프레임이 있는 첫 예제)을 만든다.

```powershell
node scripts/ai-replay.mjs eval/out/<실행 폴더> --all --renderers kit --out eval/out/review/quality/<이름>
node scripts/ai-quality.mjs eval/out/<실행 폴더> --replay eval/out/review/quality/<이름>
```

- 재생 품질 통과: "통과 기준" 절의 정의다(`ai-quality.mjs` 의 `FAILING`, `COUNTED`, `replayQuality`). `ai-eval.mjs` 의 보고서와 `--rescore` 도 같은 함수를 쓴다.
- 출력: `<--replay>/quality.md`(유형별 문제 수, 기존 통과, 재생 품질 통과, 점검별 문제 수, 실패한 문제의 점검 문장), `quality.json`(문제별 행). `--out <파일.md>` 로 위치를 바꾼다. 분류와 예제의 기대 출력은 `--problems`(없으면 `results.json` 의 `meta.problemsDir`, 그것도 없으면 `eval/problems`)의 문제 파일에서 읽는다. 문제 파일이 없으면 `answer` 는 판정하지 않는다.
- verbs 기록은 `ai-replay.mjs` 가 고른 삽입 목록(`summary.json` 의 `items[].used`)으로 점검한다. `skip`, `same`, `lag` 은 키트 기록(`__t.rec`)에만 적용된다.
- 재생 출력에 봉투가 없는 통과 행은 `no-replay` 로 실패에 센다. 삽입 검사가 `UNREACHABLE` 을 거절한 뒤로는 그런 기록이 든 옛 결과를 `ai-replay.mjs` 가 게이트에서 떨어뜨려 봉투를 만들지 않는다.
- 보정(2026-12-18, `answer` 를 실패에 세던 때): 눈으로 검토한 10문제(결함 7, 볼 만함 3)에서 실패 판정 7문제 중 결함 6(정밀도 6/7), 결함 7문제 중 실패 판정 6(재현율 6/7)이다. 잘못 떨어뜨린 1문제는 테스트가 둘인 YES/NO 출력이 화면에 없는 것(`answer`)이고, 놓친 1문제는 기록에는 있는 갱신 간선을 렌더러가 강조하지 않은 것이라 기록 점검으로는 잡히지 않는다. `skip`, `pointer` 는 볼 만하다고 본 문제에서만 나와 실패에서 세기만 하는 쪽으로 옮겼다.
- `answer` 는 재생 품질 실패에 세지 않고 정답 표시율("지표" 절)로 따로 센다. `quality.md` 에 정답이 보이는 문제, 보이지 않는 문제, 판정하지 않은 문제 수를 적고, `quality.json` 의 행에 `answer`(true, false, null)를 둔다.
- `--only <id,...>` 로 문제를 고르고, `--export-records <폴더>` 를 주면 문제마다 저장 기록 형식의 `<id>.json`(재생 출력의 봉투 하나)을 쓴다. `ai-record.mjs --render`, `ai-playback.mjs` 가 이 파일을 받는다. 지문과 예제가 들어 있으므로 git 밖(`eval/out`)에 둔다.

## 지표

`report.md`·`rescore.md` 의 "통과 기준" 절 아래 "지표" 표, `results.json` 의 `configs[].pass.metrics`, `metrics.json` 의 `metrics`, `catalog.json` 의 `runs[].metrics` 에 같은 값을 적는다(`metricsSummary`). 분모 `n` 은 통과 집계와 같다(negative, retired 제외). 통과하지 못한 문제는 아래 모든 지표에서 실패로 센다. 통과했지만 판정하지 못한 문제는 `unknown` 으로 따로 세고 분모에 남는다.

| 지표 | 키 | 문제 하나의 성공 조건 |
| --- | --- | --- |
| 생성 성공률 | `generation` | "통과 기준" 절의 통과 |
| 렌더링 성공률 | `render` | 통과했고, 재생 봉투(프레임이 있는 첫 예제)를 `kit` 렌더러로 프레임 수의 0, 25, 50, 75, 100% 위치에서 그릴 때 예외가 없고(`error`), 캔버스 밖 노드(`outside`)와 겹친 글자(`overlaps`)가 위치마다 0 이고(`packages/scenekit/render/metrics.js`, 960x540), 재생 품질 점검의 `cramped` 가 없다. 그림은 Vite 의 `eval/replay.html`(`drawRecord`)에서 그린다. 봉투가 없거나 그리지 않았으면(`--no-render`, 재생 페이지를 열지 못함) 판정하지 못함(`not-drawn`) |
| 재생 품질 통과율 | `quality` | "통과 기준" 절의 재생 품질 통과 |
| 정답 표시율 | `answer` | 통과했고 마지막 장면에 기대 출력의 마지막 값이 보인다(재생 품질 점검의 `answer`). 마지막 토큰이 수나 영문 낱말이 아니면 판정하지 못함 |
| 비전 판정 통과율 | `vision` | 통과했고 `--vision` 으로 읽은 비전 판정(`ai-vision-judge.mjs`)의 문제 판정이 `ok` 다. 판정 결과가 없는 문제는 판정하지 못함이고, 한 문제도 판정하지 않았으면 보고서에 "미측정" 으로 적는다. 같은 규모 비교에는 쓰지 않는다 |

- 각 지표 값은 `{ pass, judged, unknown, rate }`(`rate` 는 `pass / n`, 소수 넷째 자리)이고, `render`, `quality` 는 실패 사유별 문제 수 `why`(`[[사유, 수]]`)도 둔다. 생성 성공률은 `{ pass, rate }` 다.
- `usdPerProblem`: 파이프라인 금액(감사 제외) 합 / `n`. `secPerProblem`: 하네스가 잰 문제당 시간(`result.ms`)의 평균(초).
- 결과 행에는 `render: { pass, why, error, outside, overlaps }` 로 남는다. `why` 는 `error`, `outside`, `overlaps`, `cramped` 중 나온 것, 통과하지 못한 행은 `not-pass`, 판정하지 못한 행은 `not-drawn` 또는 `no-metrics` 다. 문제 표의 "렌더링", "정답 표시" 칸 값은 `O`, `X(사유)`, `X`, `?`, `-` 다.

## 지표표

`scripts/ai-scorecard.mjs` 는 결과 폴더의 `results.json` 과 `<설정>/envelopes` 를 읽어 항목별 지표를 다시 센다. Claude API 를 부르지 않는다.

```powershell
node scripts/ai-scorecard.mjs eval/out/<실행 폴더> [--config baseline] [--label 이름]
```

- 출력: `<실행 폴더>/scorecard.md`(항목별 통과 수와 조건, 중앙값, 유형별 표, 지표마다 실패한 문제), `scorecard.json`(전체 `all`, 유형별 `byCategory`, 문제별 `rows`).
- 묶음과 지표(문제 하나의 통과 조건은 스크립트의 `METRICS`, 기준 값은 `LIMITS`):
  - 풀이: 생성 성공, 풀이 검증 통과(게이트 B), 무작위 대조까지 통과, 수정 없이 풀이 통과, 알고리즘 유형 일치(계획의 유형에 문제 파일의 유형이 있음), 코드 모양(줄 수, 블록 깊이, 함수 길이).
  - 렌더링: 렌더링 성공, 화면 값 대조 통과(게이트 C, 대조하지 못한 뷰 없음), 정답 표시.
  - 가시성: 등급 FULL, 기대 구조가 화면에 있음, 재생 품질 통과, 주 구조가 단계마다 바뀜.
  - 설명: 값이 든 근거 문장이 프레임의 절반 이상, 근거 칸이 있고 모두 범위 안, 풀이 설명 네 항목, 문장 없는 단계 없음.
  - 진행: 단계 수 범위, 한 번에 많이 바뀌는 단계의 비율.
- 통과하지 못한 문제는 풀이 묶음 밖의 지표에서 실패로 센다. 통과했지만 판정하지 못한 문제는 "모름" 으로 따로 센다.
- 설명과 진행 지표는 첫 예제의 봉투로 센다. 근거 문장(`frame.why`)은 키트 방식 기록에만 있다.

`--append <파일.json>` 을 주면 그 파일의 `runs[]` 에 이 실행의 행을 더한다(같은 `runId` 의 행은 바꾼다). 실행별 이력은 `eval/out/scorecards.json` 에 쌓는다.

```powershell
node scripts/ai-scorecard.mjs eval/out/<실행 폴더> --append eval/out/scorecards.json --set main100
```

- 행: `runId`, `label`, `at`, `set`(`--set` 값, 없으면 실행의 세트 목록), `scene`, `modelSource`, `feHead`, `aiHead`, `n`, `kit`, `repairs`, `metrics`(지표마다 `{ pass, unknown, rate }`), `medians`, `groups`(문제 유형이 25개 유형에 드는 묶음 `typed` 와 `category` 가 `other` 인 묶음 `other` 의 같은 집계. 두 묶음이 모두 있을 때만), `judge`·`predict`(같은 폴더에 `judge.json`, `predict.json` 이 있으면 그 요약).
- 채점과 예측을 지표표보다 나중에 돌렸으면 `--append` 를 한 번 더 실행해 행을 바꾼다.
- "기대 구조가 화면에 있음" 은 저장된 `viewsMatch` 를 쓰지 않고 `viewsMatchOf` 로 다시 센다. `a|b` 는 대안 중 하나가 그려졌으면 통과, 기대 뷰가 비었으면 판정하지 않음(모름)이다. 2026-12-31 전의 지표표는 `a|b` 를 실패로, 빈 기대 뷰를 통과로 세었으므로 이 지표는 그 날짜 앞뒤로 이어 비교하지 않는다.

## 예측 정답률

`scripts/ai-predict-cli.mjs` 는 재생을 본 사람이 다음 값을 맞힐 수 있는지를 잰다. 모델 호출은 구독으로 로그인한 Claude Code CLI(`claude -p`)이고 API 청구가 없다.

```powershell
node scripts/ai-predict-cli.mjs eval/out/<실행 폴더> --concurrency 6
node scripts/ai-predict-cli.mjs eval/out/<실행 폴더> --dry
```

- 문항: 첫 예제의 봉투에서 값 판의 칸이 1~3개 바뀌는 단계. 키트 기록은 배열 칸(변수는 빼고, 배열 전체를 새로 기록한 단계도 뺀다), 옛 방식 기록은 `array1d.set`, `array2d.set`, `heap.set`, `map.put` 이 값을 바꾼 칸이다. 문제당 최대 8개(`--max-questions`)를 앞·가운데·뒤에서 고르게 고른다.
- 모델이 받는 것: 지문(1500자까지), 재생한 예제의 입력, 그 단계 전의 화면 값, 직전 14단계의 바뀐 값. 풀이 코드와 코드 줄은 주지 않는다. "설명 있음" 조건에는 풀이 설명(`idea`), 직전 단계들의 근거 문장(없는 단계는 줄 설명), 값 대입 식(`frame.expr`)을 더한다. 묻는 단계 자신의 문장은 주지 않는다.
- 채점: 모델이 답한 칸(판 이름과 색인 경로)과 값이 바뀐 칸 전부와 같으면 정답이다. 칸만 맞은 비율을 따로 적는다.
- 출력: `<실행 폴더>/predict.md`(세트 전체와 기록 방식별, 25개 유형에 드는 문제와 그 밖의 유형 문제별 정답률, 설명 이득, 95% 구간의 반폭), `predict.json`. 이미 답을 받은 문항은 건너뛴다(`--redo` 로 다시).
- 설명 이득은 "설명 있음" 정답률에서 "설명 없음" 정답률을 뺀 값이다. 세트 전체 값으로만 본다(문제별 문항은 8개 이하다).
- 읽는 모델은 `--model`(기본 `claude-haiku-5-5`)이다. 산출물을 만든 모델보다 낮은 등급을 쓴다. `--dry` 는 모델을 부르지 않고 문항 수와 첫 문항의 두 조건 입력을 출력한다.

## 기록 채점

`scripts/ai-judge-cli.mjs` 는 숫자로 세기 어려운 여섯 항목(알고리즘 적절성, 코드 가독성, 핵심 상태가 화면에 있음, 설명이 사실임, 설명으로 이해됨, 진행이 자연스러움)을 모델에게 1~5 점으로 채점받는다. 모델 호출은 구독으로 로그인한 Claude Code CLI(`claude -p`)이고 API 청구가 없다.

```powershell
node scripts/ai-judge-cli.mjs eval/out/<실행 폴더> --set sample-main --concurrency 3
```

- 모델이 받는 것: 문제 파일의 제목과 요약, 풀이 코드와 복잡도, 화면 구성(구성 줄 또는 계획의 뷰), 풀이 설명, 줄 설명, 첫 예제의 단계 표(줄, 바뀐 값, 근거 문장. `--steps` 보다 길면 앞뒤 절반). 그림은 보지 않는다.
- 출력: `<실행 폴더>/judge.md`(항목별 평균과 분포, 문제별 점수와 가장 큰 걸림돌, 3점 이하의 사유), `judge.json`. 이미 채점한 문제는 건너뛴다(`--redo` 로 다시).
- 통과하지 못했거나 봉투가 없는 문제는 채점하지 않는다. 채점 모델은 `--model`(기본 `claude-opus-5-5`), 실행 파일은 환경 변수 `AGM_JUDGE_CLI_BIN` 또는 PATH 의 `claude`.
- 채점 모델과 산출물을 만든 모델이 같은 계열이다. 사람 판정과의 일치는 재지 않았다.

## 실행 규모

`--scale` 로 정한다. 규모와 세트 목록은 `results.json` 의 `meta.scale`, `meta.sets` 와 `metrics.json` 에 남는다.

| 규모 | 문제 | 비용 |
| --- | --- | --- |
| `smoke` | dry-run 문제(`dryRun` 블록이 있는 문제, 지금 13문제)를 dry-run 으로 돌리고, `--smoke-results` 로 준 저장 결과 폴더를 지금 기준으로 다시 판정한다. `--problems` 가 없으면 이 저장소 옆(워크트리면 두 단계 위) `eval-set/problems` 를 쓴다. 카탈로그는 고치지 않는다 | $0 |
| `sample` | `eval/sets/sample-main.txt`(주 세트 유형마다 1문제, 25), `eval/sets/sample-hard.txt`(고난도 세트 유형마다 1문제, 25). 눈 검토 2차(`eval/out/review/visual-round2`)의 25문제를 모두 포함한다 | 실제 API |
| `full` | `source` 가 `boj` 인 문제 전부(주 세트와 고난도 세트, retired 제외) | 실제 API |

- 세트 목록 파일 `eval/sets/<이름>.txt`: 줄마다 문제 id 하나, `#` 뒤는 주석. `dir: <폴더>` 줄이 있으면 그 세트의 문제 파일은 `--problems` 아래 그 하위 폴더에 있고 도구가 함께 읽는다. 하위 폴더 문제는 기본 실행, 주 세트 집계, 카탈로그(`--problems` 최상위 문제만 다룬다)에 들어가지 않고 `--set <이름>` 으로만 돈다. `--set` 으로 고른 문제는 `tier` 가 `hard` 여도 돈다.
- 비교: 결과 폴더의 `metrics.json` 을 `eval/out` 바로 아래 폴더에서 찾아, 규모와 dry-run 여부가 같은 가장 최근 실행을 기준으로 삼는다(`--baseline` 을 주면 그 폴더). 구독 CLI 실행(`--model-source cli`)은 기준으로 고르지 않고, 구독 CLI 실행 자신은 `--baseline` 이 없으면 비교하지 않는다. 보고서의 "같은 규모 직전 실행과 비교" 절에 기준 폴더, 통과에서 실패로·실패에서 통과로 바뀐 문제, 지표 표를 적는다. 생성·렌더링·재생 품질·정답 표시 지표가 기준보다 `--tolerance` 보다 더 내려가면 종료 코드 2 로 끝난다. 렌더링·재생 품질·정답 표시는 두 실행 모두 판정한 문제가 있을 때만 비교한다. 같은 규모의 직전 실행이 없으면 비교하지 않고 0 으로 끝난다.

## 검증 세트

조정 세트(주 세트와 보조 세트)는 프롬프트와 규칙을 쓸 때 실패 사례를 보는 세트이고, 검증 세트는 변경을 받아들일지 정할 때만 돌리는 세트다. 문제 파일은 `eval/problems/holdout-<판>`(git 밖), 목록은 `eval/sets/holdout-<판>.txt`(`dir:` 줄이 있어 `--set holdout-<판>` 으로만 돈다)다.

- 규칙: 검증 세트의 문제별 산출물(풀이, 구성, 재생 기록, 채점 사유)을 보고 프롬프트나 규칙을 쓰지 않는다. 보는 것은 지표, 실패 분류, 유형별 집계다.
- 한 판에서 문제별 산출물을 연 문제가 20개를 넘거나, 그 판으로 내린 받아들임·버림 결정이 10번을 넘으면 그 판을 조정 세트로 내리고 새 시드로 다음 판을 뽑는다. 결정과 열람은 `eval/out/holdout-ledger.md` 에 한 줄씩 적는다.
- 구성: 25개 유형에 드는 문제 50개(유형마다 실버 5~3 에서 1, 골드 5~4 에서 1)와 그 밖의 유형 10개(기하, KMP·트라이, 비트마스크 DP, 트리 DP, 최소 공통 조상·강한 연결 요소, 이분 매칭·플로, 조합론, 게임 이론, 분할 정복, 스위핑)에서 5문제씩 50개(`category: other`, 실버 3~골드 1). `expected.views` 는 앞의 50개는 유형의 필수 뷰, 뒤의 50개는 빈 목록이다.

뽑는 절차(1판은 2026-12-31, 시드 20261231):

1. 브라우저(로그인한 solved.ac 탭)에서 칸(유형 x 등급 구간)마다 검색 결과를 문제 번호 순으로 읽는다. 검색식은 `*<등급 구간> #<태그> %ko` 다. solved.ac API 는 바깥에서 부르면 자격 증명이 필요해 탭 안에서 읽는다.
2. 칸마다 `mulberry32(시드 + 칸 번호)` 의 Fisher-Yates 로 순서를 섞는다. 기존 세트의 문제 번호와 백준 번호가 아닌 문제(100000 이상)를 빼고 앞에서부터 후보 파일 `candidates.txt` 에 적는다(형식은 `scripts/ai-holdout-pick.mjs` 의 `parseCandidates`).
3. 칸의 검색 결과가 0 이면 등급 구간의 위 끝을 한 등급씩 올린다(실버 구간은 골드 4 까지, 골드 구간은 골드 1 까지, 그 밖의 유형은 플래티넘 쪽으로). 실버 구간에서 뽑지 못한 유형은 같은 유형의 골드 구간 목록에서 한 문제를 더 뽑는다.
4. `node scripts/ai-holdout-pick.mjs <candidates.txt> --decisions <decisions.json>` 이 후보를 순서대로 백준 문제 페이지에서 검사해(요청 간격 2초) 제외 조건에 걸리지 않는 첫 후보를 고른다. 제외 조건: 다른 칸에서 이미 뽑음, 스페셜 저지·인터랙티브·함수 구현·투 스텝·클래스 구현 라벨, 지문에 그림이 있음, 예제가 없거나 6개 이상, 지문이 한국어가 아님.
5. solved.ac 태그가 없는 유형(`dp-1d`, `dp-2d`, `dp-interval`)은 지문을 읽고 판정해 `decisions.json` 에 번호마다 `ok` 또는 거절 사유를 적는다. 판정이 없는 후보에서 도구가 멈추고 `pending.json` 에 제목과 지문 발췌를 쓴다(`--inspect` 는 멈추지 않고 판정이 필요한 후보를 모두 적는다).
6. 고른 문제(`picks.json`)를 `ai-eval.mjs --import-boj <번호들> --category <유형 또는 other> --tier <easy|medium> --problems eval/problems/holdout-<판>` 으로 가져오고, `notes` 에 solved.ac 등급과 태그를, `expected.views` 에 유형의 필수 뷰를 적는다.

문제 파일이 없는 PC 에서는 저장소에 있는 추첨 결과 `eval/sets/holdout-<판>.picks.json`(번호, 칸, 등급, 태그만 있다)로 같은 세트를 다시 만든다. `allgomath-ai` 를 빌드한 뒤 실행한다. 백준 요청 간격 때문에 100문제에 4분쯤 걸린다.

```powershell
node scripts/ai-holdout-pick.mjs --picks eval/sets/holdout-1.picks.json --apply eval/problems/holdout-1 --restore
```

추첨 기록(`candidates.txt`, `decisions.json`, `picks.md`, `boj-cache/`)은 `eval/out/holdout-<판>/` 에 둔다. `boj-cache` 에는 지문 발췌가 있어 git 에 올리지 않는다.

## 실패 분류

`report.md`(와 `--rescore` 의 `rescore.md`) 첫머리에 설정마다 행 분류 수 표와 통과하지 못한 문제 목록을 둔다. 결과 행에는 `classify` 로 남는다. 규칙은 `src/lib/evalClassify.js` 다.

- `infra`: 하네스 오류, 또는 게이트 실패 없이 종류 `error`·`limit`(네트워크, 시간 초과, 서버 오류, 한도)로 끝남. `end` 에 종료 종류. 아래 `screen` 에 해당하는 행은 뺀다.
- `screen`: 게이트 실패 없이 접수 선별의 거절로 끝남. 하네스 `result.trail` 의 `apiError` 중 `method` 가 `intake` 이고 `code` 가 `NOT_A_PROBLEM`(409) 또는 `REJECTED_INPUT`(400)인 항목이 있으면 이것이다. `code` 에 그 코드.
- `gate`: 게이트 A·B·C 실패, 재생 기록 없음, 그 밖의 종료(분석 거절, 검증 실패 등)와 negative 문제의 등급 불일치. `gate`, `check`(마지막 실패 검사 또는 종료 종류), `codes`(마지막 게이트의 위반 코드).
- `partial`: 끝까지 돌았지만 등급이 기대보다 낮음. 키트 기록이면 `items` 에 notShown 항목마다 분류를 둔다. 기존 경로면 `reasons` 에 계획 사유 코드를 둔다.
  - `noComponent`: 항목의 식별자가 구성 `gaps` 의 `state` 에도 있거나, 항목 문장이 `state` 와 같다.
  - `drawable`: 항목이 그때 시각화에 쓴 풀이 코드에 선언된 이름(변수, 함수, 매개변수)을 가리키고 `gaps` 에는 없다. 그릴 수 있었는데 구성에서 뺀 것이다.
  - `notState`: 선언된 이름을 가리키지 않거나(입력 파싱 과정처럼 상태가 아닌 것), 가리킨 이름이 모두 선언 뒤에 바뀌지 않는다(대입, 증감, `push`·`sort`·`set` 같은 대상을 바꾸는 호출이 없음. 읽기만 하는 입력 배열).
- `views`: 판정 사유가 `views.*`.
- `pass`: 통과.

키트 등급: 키트 경로는 구성의 `notShown` 항목 중 `notState` 인 것을 등급 계산에서 뺀다(같은 함수 `splitNotShown`). 남은 항목이 없으면 FULL, 있으면 PARTIAL(사유 `VOCAB`, 첫 남은 항목)이다. 결과 행의 `result.notShown` 은 센 항목, `result.notShownIgnored` 는 뺀 항목이고, 구성 원문은 `artifacts.composition.notShown` 에 그대로 있다. `--rescore` 는 이 원문과 그때 시각화에 쓴 풀이 코드로 키트 행의 등급을 다시 계산하고, 등급이 바뀌면 원래 등급을 `result.gradeBefore` 에 남긴다. 입력을 그대로 담고 선언 뒤에 바뀌지 않는 배열을 가리키는 항목은 `notState` 로 빠진다. 풀이 코드를 파싱하지 못하면 이 조건은 보지 않는다.

## custom 승격 초안

```
node scripts/kit-promote.mjs eval/out/<실행 폴더> <문제 id> <name>
```

- `results.json` 에서 문제 id 의 키트 기록 행이 최종 구성에 쓴 custom 항목(`name`)을 찾아 `<실행 폴더>/promote/<name>.js`(구성 요소 틀의 `fromValues`·`build` 에 모델 코드를 `draw(value, box)` 로 옮긴 초안)와 `<name>.spec.js`(테스트 초안, `VALUE` 를 채우면 노드 검사가 돈다)를 쓴다. 후보 목록은 재실행 도구의 `summary.json` 의 `custom` 이다.
- 초안은 검토한 뒤 사람이 `packages/scenekit/scene/components/` 와 그 `__tests__/` 로 옮긴다. `name` 은 영문자로 시작하는 24자 이하(영문자, 숫자, 밑줄)여야 한다. Claude API 를 부르지 않는다.

## 통과 기준

문제 하나는 다음을 모두 만족하면 통과다.

1. 풀이가 게이트 B 를 통과했다.
2. 게이트 C 를 통과했고, 재생할 기록(프레임이 1개 이상인 기록)이 1개 이상이다.
3. 판정 등급이 기대 등급 이상이다(FULL > PARTIAL > NONE).
4. `expected.views` 의 유형마다, 그 유형의 뷰 중 하나 이상이 재생 기록 중 하나 이상에서 화면 상태가 바뀐 프레임을 2개 이상 가진다.
   - 화면 상태가 바뀐 프레임: 프레임을 적용하기 전과 후의 뷰 상태(값, tag, mark, pointer, 그래프의 `current` 포함)를 비교해 다르면 센다. 같은 값을 다시 쓰는 프레임은 세지 않는다. 입력 배열을 한 번 채운 뒤 pointer 와 mark 로 진행을 보여 주는 뷰도 센다.
   - 같은 유형에 움직이지 않는 뷰가 함께 있어도 실패로 세지 않는다. 기대 유형의 뷰가 기록에 없으면(예: scalars 만 남음) 실패다.
   - 원소에 `graph|array2d` 처럼 `|` 로 대안을 적으면, 대안 유형 중 하나의 뷰라도 위 조건을 만족하면 된다. 실패 사유에는 원소 전체(`views.missing.graph|array2d`)를 적는다.
   - `expected.views` 가 비어 있으면 scalars, log 가 아닌 뷰 중 하나 이상이 같은 조건(화면 상태가 바뀐 프레임 2개 이상)을 만족해야 한다. 아니면 `views.noStructure` 로 실패다.
   - `results.json` 의 `result.viewStats` 에 기록마다 뷰별 `changes`(화면 상태)와 `valueChanges`(tag, mark, pointer, `current` 를 뺀 값만)가 있다.
   - 키트 경로로 만든 결과(`result.record` 가 `kit`)는 키트 게이트가 센 통계를 쓴다. 뷰 하나가 구성 줄 하나이고(id `line<줄 번호>`), 유형은 구성 요소의 대응 뷰 유형(없으면 구성 요소 이름)이며, `changes` 는 그 줄이 참조한 기록 이름이 바뀐 프레임 수다. `result.viewTypes` 도 이 유형 목록이다.

재생 품질 통과는 위 통과와 따로 적는 둘째 판정이고 통과 판정을 바꾸지 않는다. 통과한 문제의 재생 봉투(프레임이 있는 첫 예제)에 `ai-record.mjs` 의 점검("화면 녹화 검토" 절)을 돌려 다음이 모두 없으면 재생 품질 통과다.

- `dead`(실행되지 않는 기록), `stale`(포인터 잔류), `active`(현재 표시 누적), `cramped`(읽을 수 없이 좁은 칸), 그리고 `invisible` 단계가 전체 단계의 10%(`INVISIBLE_MAX`) 초과.
- `answer`, `skip`, `pointer`, `lag`, `same`, `line` 은 세기만 한다. `answer`(마지막 장면에 기대 출력 없음)는 정답 표시율("지표" 절)로 따로 집계한다.
- `report.md`·`rescore.md` 의 "통과 기준" 절에 재생 품질 통과 수(분모는 통과와 같은 전체 문제 수), 판정하지 못한 문제 수, 실패 사유별 문제 수를 적고, 분류 표와 문제 표에 칸을 둔다. 문제 표의 값은 `O`, `X(사유)`, `X`(통과하지 못한 문제), `?`(재생 봉투가 없어 판정하지 못함), `-`(negative)다.
- `results.json` 의 행에 `quality: { pass, why, kinds, steps, answer }` 로 남는다. `answer` 는 마지막 장면에 기대 출력이 보이면 true, 없으면 false, 판정하지 않았으면 null 이다. `pass` 는 판정하지 못하면 null, `why` 는 실패 사유(통과하지 못한 행은 `not-pass`, 봉투가 없으면 `no-envelope`), `kinds` 는 나온 점검 전부다. `configs[].pass.quality` 는 `{ pass, judged, unknown, why }` 다.
- 재생 봉투를 남기지 않은 옛 결과 폴더는 `ai-replay.mjs` 로 봉투를 만든 뒤 `--rescore <폴더> --quality-replay <재생 출력 폴더>` 로 판정한다.

`category` 가 `negative` 인 문제와, `category` 가 없고 기대 등급이 NONE 인 문제는 끝까지 돌고 판정 등급이 기대 등급과 같으면 통과로 따로 센다. 이 문제들은 전체 통과율의 분모에 넣지 않는다.

목표선: 전체 통과가 95% 이상, 분류마다 75% 이상(4문제 중 3). `report.md` 의 "통과 기준" 절에 분류별 통과 수, 전체 통과 수, 실패 사유(`게이트.검사`, 등급, 뷰) 분포, 실패한 문제의 마지막 위반 코드 분포, 수정 요청에 보낸 위반 코드 분포, 무작위 대조를 실제로 한 문제 수(대조 1건 이상. 입력 조건을 통과한 무작위 입력이 30건보다 적어 예제만 통과로 남았어도 대조했으면 센다), 문제별 금액과 시간, 제공 단계별 문제 수와 문제별 제공 단계를 적는다. 하네스가 뷰 통계를 돌려주지 않은 옛 결과는 4번을 "판정 불가"(`views.undetermined`)로 적는다.

## 제공 단계

통과 판정과 따로, 문제마다 사용자에게 무엇을 제공했는지를 1~5 로 적는다. 통과 판정은 바꾸지 않는다.

| 단계 | 조건 |
| --- | --- |
| 1 | 통과했고 재생을 제출용 풀이로 만들었다 |
| 2 | 통과했고 재생을 시각화용 풀이(`viz-solution`)로 만들었다 |
| 3 | 통과하지 못했지만 게이트 B 를 통과하고 끝까지 갔다(등급 NONE, 기대 뷰·등급 미달, 게이트 C 실패로 코드만 표시). 시각화 없이 검증된 풀이를 보여 준다 |
| 4 | 풀이를 검증하지 못하고 끝났다(종료 종류 `unverified`) |
| 5 | 그 밖: 거절, 분석 실패, 오류(게이트 B 를 통과한 뒤 오류로 끝난 경우 포함), 결과 없음 |

- 시각화용 풀이 여부는 하네스 결과의 `result.vizSolution` 으로 본다. 이 값이 없는 옛 결과는 `result.trail` 에서 마지막 계획 버전을 만든 plan 요청의 `target` 이 `viz-solution` 이거나 `basedOn` 에 `viz-solution` 이 있으면 시각화용 풀이로 본다.
- 집계는 negative 와 retired 를 뺀 문제로 한다. `report.md` 에 단계별 문제 수, 1~2 단계 비율, 1~3 단계 비율을 적고, `results.json` 의 `configs[].pass.tiers` 에 `{ n, counts: { 1..5 }, upTo2, upTo3 }`(비율은 0~1)로 남긴다.

## 백준 문제 가져오기

```powershell
node scripts/ai-eval.mjs --import-boj 1003,9095 --category dp-1d --tier easy
```

`allgomath-ai` 의 백준 파서(`--ai-dir` 의 `dist/fetch/`, 빌드 필요)로 문제 페이지를 받아 지문과 예제를 문제 파일에 저장한다. `expected` 는 `{ grade: "FULL", views: [] }`, `summary` 와 `notes` 는 빈 문자열로 만들어지므로 받은 뒤 채운다. 이미 있는 파일은 건너뛴다. 같은 번호가 다른 세트 폴더에 이미 있으면(이 저장소의 `eval/problems` 와 `--problems` 의 부모 폴더 각각에서 최상위와 바로 아래 하위 폴더를 본다) 받지 않고 마지막에 `duplicate:` 줄로 적는다. `--category` 는 25개 유형 id 또는 `other`(25개 유형에 들지 않는 문제) 하나다. 백준 요청 간격은 2초 이상이고, 여러 프로세스가 동시에 가져와도 `eval/out/.boj-fetch.lock` 으로 간격을 지킨다. 실패한 번호는 마지막 줄 `failed:` 에 나오고 종료 코드는 1 이다.

## 평가 카탈로그

실제 실행이 끝나면 도구가 두 곳을 갱신한다.

- `eval/out/catalog.json`: `--problems` 폴더(기본 `eval/problems`, `--rescore` 는 그 재판정이 읽은 문제 폴더) 최상위의 문제마다 실행별 결과를 누적한다. 실행에 들어가지 않은 문제는 이전 결과를 둔다.
  - 최상위: `updatedAt`, `categories[]`, `negative`, `problems[]`, `runs[]`, `trend[]`.
  - `trend[]`: 실행마다 runId, at, set, baseline, pass, judged, prevRunId(같은 세트의 바로 앞 실행), regressed, fixed, fresh, common(두 실행에 모두 있는 문제 수), passSame(그중 통과 여부가 같은 수), comboPairs(두 실행 모두 계획이 있는 문제 수), comboSame(그중 뷰 조합이 같은 수). 코드가 같은 두 실행이면 passSame, comboSame 이 측정 잡음의 크기다.
  - `categories[]`: id, content, topFailure, 그리고 세트별 `main`·`aux` 에 pass, total, run, quality(통과한 문제 중 재생 품질 통과 수), qualityJudged(그중 판정한 수), prev(이번 갱신 직전의 통과 수), first(`{ runId, at, pass, n }`, 그 유형·세트 문제가 처음 들어간 실행), planned(최근 결과에 계획이 있는 문제 수), comboTop(가장 흔한 뷰 조합), comboSame(그 조합과 같은 문제 수), freeform(계획이 `freeform` 을 쓴 문제 수).
  - `problems[]`: id, set, url, title, tier, category, summary, expectedViews, expectedGrade, last, history. `history` 는 그 문제를 포함한 실행마다의 `{ runId, at, pass, stage, code, combo, freeform, quality, qualityWhy, render, answer, vision }` 를 시각 순으로 담고(`quality` 는 재생 품질 통과 여부, `render` 는 렌더링 성공 여부, `answer` 는 정답 표시 여부, `vision` 은 비전 판정 통과 여부, 판정하지 못했으면 null), `last` 는 그 마지막 항목이다. `combo` 는 계획의 뷰 유형에서 scalars, log 를 뺀 것을 정렬해 `+` 로 이은 값이다.
  - `runs[]`: runId, at, outDir, set, problems, pass, judged, usd, tiers(제공 단계 집계 `{ n, counts, upTo2, upTo3 }`, 위 "제공 단계"), quality(재생 품질 집계 `{ pass, judged, unknown, why }`), metrics("지표" 절의 지표 다섯 개와 문제당 금액·시간), scale(`--scale` 값, 없으면 null), baseline(개선 전 코드 실행이면 true, `--code` 참고), ids(그 실행에 들어간 문제 id), feHead·aiHead(시작할 때 `--fe-root`, `--ai-dir` 의 git 커밋, 바뀐 파일이 있으면 `+dirty`).
- `--catalog` 문서의 `<!-- generated:start -->` 와 `<!-- generated:end -->` 사이: 개선 추이(실행마다 통과율과, 같은 문제 묶음을 돌린 직전 실행 대비 통과에서 실패·실패에서 통과로 바뀐 수), 유형별 결과(처음 실행 대비, 주 세트의 재생 품질 통과 수 포함), 주 세트(백준)·보조 세트(직접 쓴 문제)의 문제별 결과(재생 품질 칸 포함), 실행 기록(재생 품질 통과 수 포함).
- `--rebuild-catalog [폴더,...]`: 실행하지 않고, `catalog.json` 의 `runs[].outDir` 과 인자로 준 결과 폴더를 시각 순으로 다시 읽어 카탈로그를 처음부터 만든다. 문제 파일은 `--problems` 에서 읽는다. 판정은 지금의 통과 기준으로 한다.

세트는 `source` 로 나눈다. `boj` 는 주 세트, `category` 가 `negative` 인 문제는 negative, 나머지는 보조 세트다. `summary` 가 비어 있으면 카탈로그 문서의 기존 표에 있던 "묻는 것" 칸을 쓴다.

## 호출 지연과 거절

`report.md` 끝의 "호출 지연과 거절" 절과 `results.json` 의 `meta.load` 에 동시 실행 부하 자료를 적는다.

- 작업별 호출 수와 지연의 중앙값·90%·최댓값. 하네스가 작업 접수부터 완료를 본 시각까지 잰 값이라 폴링 간격(0.7초) 단위이고 서버 대기열 시간을 포함한다.
- 상류(Claude API) 오류의 상태별 수와 429 비율(감사 로그의 `upstream`).
- 서버 거절 코드별 수(하네스 trail 의 `apiError`)와 문제 단위 재시도 횟수.

## 금액 원장

실제 실행마다 도구가 `eval/out/spend-YYYY-MM.md`(한국 시간 기준 달)에 시각, 명령, 문제 수, 금액, 누계를 한 줄 적는다. 실행이 중간에 죽어도 결과 폴더의 감사 로그에 남은 금액을 적는다. 시작할 때 이 파일의 누계로 `--total-cap` 까지 남은 금액을 계산한다. `report.md` 끝의 "금액" 절에 문제당 평균과 최댓값, 작업별 금액, 100문제 전체 실행 1회의 예상 금액, 누계와 남은 금액, 출력 상한에 걸려 잘린 호출(TRUNCATED) 수, 그리고 감사 로그에 캐시 토큰이 있으면 작업별 호출 수·캐시 읽은 호출 수·입력 토큰·캐시 읽기·쓰기 토큰을 적는다.

`results.json` 의 문제별 항목:

- `result.gates`: 게이트 A~C 의 검사별 통과 여부. 실패한 검사는 게이트가 돌려준 `detail`(예: 게이트 C viewMatch 면 예제 번호, 뷰 id, 실제 값과 뷰 값이 다른 위치)과 수정 요청용 `repair` 를 담는다.
- `result.vizSolution`: 재생을 시각화용 풀이로 만들었으면 true.
- `result.record`: 재생 기록의 방식. `verbs`(뷰 동사 삽입) 또는 `kit`(값 기록과 구성 줄).
- `result.claims`: 키트 게이트가 거른 불변식 `{ kept: [{ index, expr, text, checked }], dropped: [{ index, expr, text, reason, detail }], inputs: { examples, random } }`. `reason` 은 `invalid`(식 검사 위반), `false`(거짓 또는 평가 예외), `unchecked`(한 번도 평가되지 않음)다. 키트 경로가 아니거나 구성에 불변식이 없으면 null 이다. `report.md` 의 문제 표 "불변식(남음/버림)" 칸이 이 수다.
- `result.mistake`: 틀린 변형 결과 `{ ok, state, reason, size, source, tried }`. `ok` 는 반례를 찾았는지, `reason` 은 못 찾은 사유(`NO_COUNTEREXAMPLE`, `SYNTAX`, `SPECIAL_JUDGE`, `RUNTIME`, 요청이 실패했으면 `REQUEST_FAILED`, 하네스가 기다린 120초 안에 끝나지 않았으면 `TIMEOUT`), `size` 는 반례 입력의 바이트 수, `source` 는 `example` 또는 `random`, `tried` 는 두 코드를 모두 실행해 비교한 입력 수다. `--mistake on` 이 아니면 null 이다.
- `result.trail`: 단계 요청(단계, 모드, 계획·계측 대상 `target`, 계측 형식 `format`, 수정 요청에 보낸 실패 정보, `basedOn`)과 끝난 작업(작업 이름, 모델, 산출물 버전과 내용, 오류, 키트 계측 산출물이면 게이트에 넘긴 역할 목록 `artifact.required`)을 시간 순으로 담는다. 브라우저가 계획을 NONE 으로 내려도 서버가 낸 원래 계획과 모든 삽입 목록이 여기에 남는다.
- `result.artifacts`: 마지막 상태의 IR, 풀이, 완전탐색, 추적 계획, 키트 경로의 구성(`composition`: `scene`, `insertions`, `notes`, `notShown`, `claims`, `rationale`, `gaps`, `custom`. 기존 경로면 null).
- `audit`: 감사 계획, 계측 시도별 게이트 C 결과(`attempts`), 감사 단계의 `trail`.
- `cost`: 감사 로그에서 읽은 단계별 모델, 토큰, 금액.

## 설정 덧씌우기

평가 서버는 `config/ai-guard.yml`, `config/ai-routing.yml` 위에 아래 파일을 합친다(객체는 키별로 합치고 배열과 값은 바꾼다). 운영 진입점 `dist/main.js` 는 이 변수를 읽지 않는다.

- `ALLGOMATH_AI_GUARD_FILE`: 도구가 항상 `allgomath-ai/config/eval/guard.yml` 을 준다. 한 IP 로 세트 전체를 돌리므로 새 지문 하루 한도(IP·cid·전체), IP 금액 한도, 분당 요청 한도, 수정 하루 한도를 풀고, 허용 출처에 `http://localhost:5175` 를 더한다.
- `ALLGOMATH_AI_ROUTING_FILE`: `--routing`, `--compare` 로 준 파일. 예: `config/eval/routing-fable.yml`(Fable 5.2 켬). 이 파일은 단계 1 이 플래티넘 이상으로 매긴 문제의 풀이, 수정 승급, Opus·Sonnet 쌍의 중재만 바꾼다. Fable 비교에 쓰려면 평가 세트에 플래티넘 이상 문제가 들어 있어야 한다. dry-run 의 가짜 게이트웨이는 모델과 관계없이 같은 답을 내므로 비교표의 판정은 같고 단가 차이만 보인다.

## 거짓 거절 감사

끝까지 돈 문제의 판정이 NONE 이나 PARTIAL 이면, 평가 서버의 `POST /api/ai/eval/problems/{hash}/audit` 으로 상위 모델(Opus 5.5, effort high)에 IR, 풀이 코드, 뷰 어휘, 원판정을 주고 추적 계획을 다시 받는다. 받은 계획의 등급이 원판정보다 높으면 단계 4(계측, 수정 2회까지)와 게이트 C 를 브라우저에서 돌린다. 통과하면 거짓 거절 1건이다. 이 경로는 평가 진입점에만 있다.

## 지표 정의

- 게이트 통과율: 파이프라인이 끝까지 돌고 게이트 A, B 가 통과했으며 게이트 C 를 돌린 경우 그것도 통과한 문제 수 / 전체 문제 수.
- 기대 등급 일치율: 끝까지 돈 문제 중 판정 등급이 기대 등급과 같은 비율. 중간에 끝난 문제(형식 실패, 풀이 검증 실패, 한도 등)는 분모에서 빼고 표의 "중간 종료" 에 센다.
- 거짓 거절률: 거짓 거절 건수 / 감사 대상(끝까지 돌았고 판정이 NONE·PARTIAL 인 문제). 감사 호출이 실패한 문제는 분모에서 뺀다.
- 건당 평균 비용: 파이프라인 비용 합 / 전체 문제 수. 감사 비용은 따로 적는다.

## 비용 주의

- 실제 실행은 운영과 같은 API 키를 쓴다. 평가 서버는 공유 Redis 의 일일 예산 원장을 쓰지 않으므로, 같은 날 운영 서버가 쓴 금액과 평가 금액은 서로의 한도에 잡히지 않는다. `--max-usd` 와 실행별 상한(`budget.runCapUsd`, $2)이 평가 쪽의 상한이다.
- dry-run 표의 금액은 프롬프트와 응답의 바이트 수로 어림한 값이다. 실제 출력 토큰(사고 토큰 포함)은 훨씬 많다.

## 평가 세트 형식

`eval/problems/<id>.json` 하나가 한 문제다. `eval/problems/` 는 git 에 올리지 않는다. 넣는 문제는 세 가지다: 운영자나 Claude 가 새로 쓴 문제(`source: "operator"`), 사용 허락을 받은 문제(`source: "licensed"`), `--import-boj` 로 받은 백준 문제(`source: "boj"`, 운영자 PC 의 평가에만 쓴다). 사용자가 운영 서비스에 넣은 지문은 넣지 않는다. 직접 쓰는 문제는 다른 사이트 문제를 옮기거나 고쳐 쓰지 않는다. `eval/problems/` 아래의 하위 폴더(기준 풀이 등)는 도구가 읽지 않고, 기준 풀이가 없는 문제도 실행한다.

```json
{
  "id": "p01-shorter-ahead",
  "source": "operator",
  "title": "앞사람 중 키 작은 사람",
  "statement": "지문 전체",
  "samples": [{ "input": "5\n3 1 4 1 5\n", "output": "6\n" }],
  "expected": { "grade": "FULL", "views": ["array1d", "scalars"] },
  "notes": "",
  "dryRun": { "ir": {}, "solution": {}, "brute": {}, "plan": {}, "insertions": {}, "auditPlan": {}, "auditInsertions": {} }
}
```

| 필드 | 필수 | 뜻 |
| --- | --- | --- |
| `id` | 예 | 소문자, 숫자, `-` 로 41자 이하. 파일 이름과 같게 둔다 |
| `source` | 예 | `operator`, `licensed`, `boj` |
| `url` | `boj` 면 예 | `https://www.acmicpc.net/problem/<번호>` |
| `title`, `summary`, `notes` | 아니오 | 제목, 묻는 것 한 줄(카탈로그에 쓴다), 메모 |
| `statement`, `samples` | 예 | 지문과 예제 1~5개. 예제 출력은 운영자가 확인한 정답 |
| `expected.grade` | 예 | 운영자가 정한 기대 등급(이 어휘로 그릴 수 있는가): `FULL`, `PARTIAL`, `NONE` |
| `expected.views` | 예 | 기대 뷰 유형 목록. `NONE` 이면 빈 배열 |
| `category` | 아니오 | `retired` 면 교체해 뺀 문제다. `--only` 로 직접 고르지 않으면 실행하지 않고, 통과 집계와 카탈로그 집계에서 빼며, 카탈로그 6.3절과 이력에만 남긴다. 다시 판정할 때 결과 행의 분류와 기대 값은 지금 문제 파일의 값을 쓴다. 그 밖의 값은 분류 id(`impl-sim`, `sorting`, `binary-search`, `parametric-search`, `two-pointers`, `sliding-window`, `prefix-sum`, `greedy`, `dp-1d`, `dp-2d`, `dp-knapsack`, `dp-interval`, `grid-search`, `graph-traversal`, `shortest-path`, `mst`, `topo-sort`, `union-find`, `range-tree`, `stack`, `queue-deque`, `heap`, `string`, `number-theory`, `backtracking`), `other`(25개 유형에 들지 않는 문제. 세트 목록의 `dir` 폴더에만 둔다) 또는 `negative` |
| `tier` | 아니오 | `easy`, `medium` 또는 `hard`. 백준 문제 중 `hard` 는 고난도 세트(`set: hard`)로 주 세트 집계에서 빠진다 |
| `dryRun` | 아니오 | dry-run 에서 가짜 게이트웨이가 돌려줄 단계별 산출물. 스키마는 `allgomath-ai/src/schemas/stages.ts`. `auditPlan`, `auditInsertions` 는 감사 단계의 답이다(없으면 `plan`, `insertions`) |

분류마다 4문제(쉬운 것 2, 중간 것 2), 그리고 지금 어휘로 그릴 수 없거나 일부만 그릴 수 있는 `negative` 문제를 둔다.
