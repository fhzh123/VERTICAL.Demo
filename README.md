# VERTICAL.Demo

셀렉트스타 사내 에이전트 **셀동이**의 시연 및 진행 보고 페이지입니다. 이 페이지가 곧 보고서이자 신사업 프로토타입입니다. 현재 버전은 **0.2.0**입니다.

- 첫 화면에서 법률, 제안서, 금융 에이전트를 고릅니다. 법률과 제안서는 회사 계정으로 로그인하면 대화할 수 있고, 금융은 준비 중입니다.
- 법률과 제안서 에이전트는 Slack에서 쓰는 셀동이와 같은 백엔드로 답합니다. 출처가 붙은 Markdown 답변을 받고, 제안서는 텍스트 PDF, 법률은 md나 txt 파일 1개를 첨부할 수 있습니다.
- 왼쪽 사이드바는 **세션**과 **업데이트** 두 가지만 보여줍니다. 업데이트 항목 하나가 보고 한 건입니다.
- 설정에서는 화면 모드(라이트, 다크, 시스템)를 정합니다.

## 구조

브라우저는 Vercel에 올린 Next.js 앱만 호출합니다. 앱은 로그인 쿠키를 확인한 뒤 Supabase에 계정, 세션, 질문, 첨부 파일, 작업 대기열을 저장합니다. 사내 웹 어댑터가 Supabase에서 대기 중인 작업을 가져가 셀동이 백엔드에 전달하고, 답변을 다시 Supabase에 저장합니다. 브라우저는 작업이 끝날 때까지 상태를 주기적으로 확인합니다. 사내 서버 구조는 이 저장소에 적지 않습니다.

| 경로 | 내용 |
|---|---|
| `app/page.tsx` | 에이전트 선택 화면 |
| `app/agent/[id]` | 대화 화면 (`components/chat.tsx`) |
| `app/updates/[slug]` | 업데이트 보고 페이지 |
| `app/settings` | 화면 모드 |
| `app/api` | 로그인, 세션, 업로드, 질문, 작업 상태 API |
| `lib/agents.ts` | 에이전트 이름, 역할, 예시 질문, 입력창 안내, 첨부 규칙 |
| `lib/updates.ts` | 업데이트 읽기 (코드에 든 기록과 Supabase 글을 slug 기준으로 합침) |
| `adapter` | 웹 어댑터. 대기 중인 질문을 셀동이 백엔드에 전달하고 답을 저장 |
| `scripts/account.ts` | 계정 관리 명령 |
| `supabase/migrations` | 테이블, 함수, 저장소 정의 |
| `tests` | 단위 테스트와 e2e 테스트 |

계정 정보, 세션, 첨부 파일은 Supabase에 저장되고 본인 계정으로만 볼 수 있습니다. 계정당 세션은 10개, 세션당 질문은 10번까지입니다.

## 환경 변수

이름만 적습니다. 값은 저장소에 넣지 않습니다.

| 이름 | 쓰는 곳 | 설명 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel, 로컬 | Supabase 프로젝트 주소. 브라우저에도 노출됨 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Vercel, 로컬 | 공개 키. 브라우저에도 노출됨 |
| `SUPABASE_SECRET_KEY` | Vercel, 어댑터, 로컬 | 서버 전용 키. 브라우저, 저장소, 로그에 넣지 않음 |
| `AGENT_API_URL` | 어댑터 | 셀동이 Agent API 주소 |
| `AGENT_API_TOKEN` | 어댑터 | Agent API `local` 채널의 토큰 |
| `ADAPTER_CONCURRENCY` | 어댑터 | 동시에 처리할 질문 수. 기본값 2 |
| `ADAPTER_WORKER_ID` | 어댑터 | 어댑터 이름. 기본값은 컴퓨터 이름. 여러 개를 켜면 서로 다르게 |
| `ACCOUNT_PASSWORD` | 계정 명령 실행할 때만 | 계정 발급과 비밀번호 변경에 쓰는 비밀번호. 없으면 숨김 입력 |

## 업데이트 추가하기

새 글은 `lib/updates.ts`의 `SEED_UPDATES`에 넣거나 Supabase의 `updates` 테이블에 한 줄을 넣습니다. 두 곳에 같은 `slug`가 있으면 Supabase 글을 씁니다. 목록은 날짜, 버전 순으로 최신이 위입니다. 테이블에 넣은 글은 1분 안에 사이드바와 보고 페이지에 반영됩니다. `body`는 블록 배열입니다.

```json
[
  { "type": "p", "text": "문단" },
  { "type": "h", "text": "소제목" },
  { "type": "list", "items": ["항목 1", "항목 2"] },
  { "type": "change", "before": "이전", "after": "이번부터" },
  { "type": "try", "agent": "law", "prompt": "바로 보낼 질문", "label": "버튼 위 설명" }
]
```

## 로컬 실행

```bash
npm install
cp .env.example .env.local   # Supabase 값 입력
npm run dev
```

Supabase 값이 없으면 업데이트 목록은 코드에 든 기록만 보여주고, 로그인과 대화는 되지 않습니다.

## 웹 어댑터

셀동이 Agent API에 접속할 수 있는 컴퓨터에서 켜 둡니다. 어댑터가 Supabase와 Agent API에 먼저 접속하므로 포트를 열 필요가 없습니다. 꺼져 있으면 화면에 자리를 비웠다고 나오고 질문을 받지 않습니다.

```bash
npm run adapter
```

Agent API는 고치지 않고 이미 있는 `local` 채널로 부릅니다. 그래서 다음 차이가 있습니다.

- Slack 대화는 찾지 않습니다.
- 앞 대화는 질문 앞에 붙여 보냅니다(제안서만, 최근 것부터 12,000자). 앞에서 첨부한 RFP는 이어지지 않으니 다시 첨부해야 합니다.

## 계정 발급

계정은 관리자가 명령으로 만듭니다. 가입 화면은 없습니다. `.env.local`의 Supabase 값이 필요하고, 비밀번호는 `ACCOUNT_PASSWORD` 환경 변수로 넘기거나 실행할 때 숨김 입력으로 받습니다. 명령줄 인자에는 비밀번호를 쓰지 않습니다.

```bash
npm run account -- create --email <이메일> --name <이름>
npm run account -- set-password --email <이메일>
npm run account -- disable --email <이메일>
npm run account -- list
```

## 테스트

```bash
npm test            # 단위 테스트 (vitest)
npm run test:e2e    # 브라우저 테스트 (Playwright)
npm run lint        # 타입 검사
```
