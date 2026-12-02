# AI Problem Lab 평가 도구

`scripts/ai-eval.mjs` 는 평가 세트(`eval/problems/*.json`) 전체를 AI Problem Lab 파이프라인에 돌려 게이트 통과율, 기대 등급 일치율, 거짓 거절률, 건당 비용을 잰다. 운영자 PC 에서만 돌리는 도구이고 사용자 요청을 거치지 않는다.

## 구성

- 서버: `allgomath-ai` 의 평가 전용 진입점 `dist/eval/main.js`. 도구가 직접 띄우고 끝나면 끈다. `127.0.0.1` 에만 열고 Redis 대신 프로세스 메모리 저장소를 쓴다. 그래서 공유 Redis 의 산출물 캐시와 일일 예산 원장(`ai:budget`)을 건드리지 않고, 설정마다 캐시가 비어 있는 상태에서 시작한다.
- 브라우저: Playwright 헤드리스 chromium 1개. Vite 개발 서버(기본 포트 5175)의 `eval/harness.html` 을 열어 실제 페이지와 같은 `useAiPipeline`, 게이트 A~C, sandbox 로 문제를 돌린다. 이 페이지는 빌드 입력이 아니라 `dist` 에 들어가지 않는다.
- 비용: 평가 서버의 감사 로그(`eval/out/<실행>/<설정>/logs/ai-audit-*.jsonl`)에서 문제별·단계별 토큰과 금액을 읽는다.

## 준비

`allgomath-ai` 를 `feat/ai-eval` 이후 커밋으로 빌드한다. 실제 API 로 돌릴 때는 `allgomath-ai/.env` 에 `ANTHROPIC_API_KEY` 가 있어야 한다(도구가 `node --env-file` 로 읽는다). 다른 값(포트, 예산, 출처 비밀값, 로그 폴더, Guard·라우팅 덧씌우기)은 도구가 정한다.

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

# 실제 API. 누적 비용이 $3 를 넘으면 멈춘다
node scripts/ai-eval.mjs --max-usd 3

# 현재 라우팅과 Fable 켠 라우팅을 같은 세트에 차례로 돌려 비교표를 만든다
node scripts/ai-eval.mjs --compare config/eval/routing-fable.yml --max-usd 6

# 일부만
node scripts/ai-eval.mjs --only p01-shorter-ahead,p08-multiples-sum --max-usd 1
```

`allgomath-ai` 가 `front_allgo` 옆 폴더가 아니면 `--ai-dir` 로 경로를 주거나 환경 변수를 둔다.

```powershell
$env:ALLGOMATH_AI_DIR = "D:\allgomath-project\allgomath-ai"
node scripts/ai-eval.mjs --dry-run
```

| 옵션 | 기본값 | 뜻 |
| --- | --- | --- |
| `--dry-run` | 끔 | Claude 대신 문제 파일의 `dryRun` 블록으로 답한다. `dryRun` 이 없는 문제는 건너뛴다 |
| `--max-usd <금액>` | 3 | 누적 비용 상한. 문제 하나가 끝날 때마다 감사 로그 합계로 확인하고, 넘으면 남은 문제를 돌리지 않는다. 서버 쪽 일일 예산도 남은 금액으로 띄워 한 문제 안에서도 넘지 않게 한다 |
| `--limit <N>` | 전부 | 앞에서부터 N문제만 |
| `--only <id,...>` | 전부 | 지정한 id 만 |
| `--routing <파일>` | 없음 | 기준 실행에 쓸 라우팅 덧씌우기(`allgomath-ai` 폴더 기준 경로) |
| `--compare <파일,...>` | 없음 | 기준 실행 뒤에 이 라우팅 덧씌우기로 한 번씩 더 돌리고 비교표를 만든다 |
| `--no-audit` | 감사 켬 | 거짓 거절 감사를 하지 않는다 |
| `--problems <폴더>` | `eval/problems` | 평가 세트 폴더 |
| `--ai-dir <폴더>` | `../allgomath-ai` 또는 `ALLGOMATH_AI_DIR` | `allgomath-ai` 저장소 |
| `--out <폴더>` | `eval/out/<시각>` | 결과 폴더 |
| `--port`, `--ai-port`, `--admin-port` | 5175, 8091, 9191 | Vite, 평가 서버 HTTP, 평가 서버 관리 포트 |
| `--chromium <경로>` | Playwright 기본 | chromium 실행 파일 |

결과 폴더에는 `report.md`(표와 실패 상세), `results.json`, 설정별 `logs/`(감사 로그), `*.metrics.prom`(종료 직전 `/metrics`)이 생긴다. `eval/out/` 은 git 에 올리지 않는다.

`results.json` 의 문제별 항목:

- `result.gates`: 게이트 A~C 의 검사별 통과 여부. 실패한 검사는 게이트가 돌려준 `detail`(예: 게이트 C viewMatch 면 예제 번호, 뷰 id, 실제 값과 뷰 값이 다른 위치)과 수정 요청용 `repair` 를 담는다.
- `result.trail`: 단계 요청(단계, 모드, 수정 요청에 보낸 실패 정보, `basedOn`)과 끝난 작업(작업 이름, 모델, 산출물 버전과 내용, 오류)을 시간 순으로 담는다. 브라우저가 계획을 NONE 으로 내려도 서버가 낸 원래 계획과 모든 삽입 목록이 여기에 남는다.
- `result.artifacts`: 마지막 상태의 IR, 풀이, 완전탐색, 추적 계획.
- `audit`: 감사 계획, 계측 시도별 게이트 C 결과(`attempts`), 감사 단계의 `trail`.
- `cost`: 감사 로그에서 읽은 단계별 모델, 토큰, 금액.

## 설정 덧씌우기

평가 서버는 `config/ai-guard.yml`, `config/ai-routing.yml` 위에 아래 파일을 합친다(객체는 키별로 합치고 배열과 값은 바꾼다). 운영 진입점 `dist/main.js` 는 이 변수를 읽지 않는다.

- `ALLGOMATH_AI_GUARD_FILE`: 도구가 항상 `allgomath-ai/config/eval/guard.yml` 을 준다. 한 IP 로 세트 전체를 돌리므로 새 지문 하루 한도, IP 금액 한도, 분당 요청 한도, 수정 하루 한도를 풀고, 허용 출처에 `http://localhost:5175` 를 더한다.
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

`eval/problems/<id>.json` 하나가 한 문제다. `eval/problems/` 는 git 에 올리지 않는다. 운영자가 직접 쓴 문제(`source: "operator"`)나 사용 허락을 받은 문제(`source: "licensed"`)만 넣는다. 사용자가 넣은 지문과 다른 사이트 문제를 옮기거나 고쳐 쓴 것은 넣지 않는다.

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
| `source` | 예 | `operator` 또는 `licensed` |
| `statement`, `samples` | 예 | 지문과 예제 1~5개. 예제 출력은 운영자가 확인한 정답 |
| `expected.grade` | 예 | 운영자가 정한 기대 등급(이 어휘로 그릴 수 있는가): `FULL`, `PARTIAL`, `NONE` |
| `expected.views` | 예 | 기대 뷰 유형 목록. `NONE` 이면 빈 배열 |
| `dryRun` | 아니오 | dry-run 에서 가짜 게이트웨이가 돌려줄 단계별 산출물. 스키마는 `allgomath-ai/src/schemas/stages.ts`. `auditPlan`, `auditInsertions` 는 감사 단계의 답이다(없으면 `plan`, `insertions`) |

목표는 50문제 이상이고, 기대 등급이 FULL, PARTIAL, NONE 에 고루 나뉘게 한다.
