# VERTICAL.Demo

셀렉트스타 사내 에이전트 **셀동이**의 시연 및 진행 보고 페이지입니다. 이 페이지가 곧 보고서이자 신사업 프로토타입입니다.

- 첫 화면에서 법률, 제안서, 금융 에이전트를 고르면 대화 화면으로 이동합니다.
- 왼쪽 사이드바는 **세션**과 **업데이트** 두 가지만 보여줍니다. 업데이트 항목 하나가 보고 한 건입니다.
- 설정에서 Claude API 키, 기본 모델, 화면 모드(라이트, 다크, 시스템)를 정합니다.

지금은 1단계라 세 에이전트 모두 역할 안내만 다른 Claude 기본 대화입니다. 사내 검색 연동은 다음 단계에서 붙입니다.

## 구조

| 경로 | 내용 |
|---|---|
| `app/page.tsx` | 에이전트 선택 화면 |
| `app/agent/[id]` | 대화 화면 (`components/chat.tsx`) |
| `app/updates/[slug]` | 업데이트 보고 페이지 |
| `app/settings` | API 키, 모델, 화면 모드 |
| `app/api/chat` | 브라우저가 보낸 키로 Claude API를 스트리밍 호출 |
| `lib/agents.ts` | 에이전트 이름, 역할, 시스템 프롬프트 |
| `lib/updates.ts` | 업데이트 읽기 (Supabase, 없으면 코드에 든 기록) |
| `supabase/migrations` | `updates` 테이블 정의 |

API 키와 세션은 브라우저 localStorage에만 저장됩니다. 서버는 키를 저장하지 않고, 대화 요청을 Claude API로 넘길 때만 씁니다.

## 업데이트 추가하기

Supabase의 `updates` 테이블에 한 줄을 넣으면 1분 안에 사이드바와 보고 페이지에 반영됩니다. `body`는 블록 배열입니다.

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
cp .env.example .env.local   # Supabase 값 입력 (비워도 동작)
npm run dev
```
