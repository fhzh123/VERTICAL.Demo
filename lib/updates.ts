import { createClient } from "@supabase/supabase-js";
import type { AgentId } from "./agents";

export type UpdateBlock =
  | { type: "p"; text: string }
  | { type: "h"; text: string }
  | { type: "list"; items: string[] }
  | { type: "change"; before: string; after: string }
  | { type: "try"; agent: AgentId; prompt: string; label?: string };

export type Update = {
  slug: string;
  version: string;
  title: string;
  summary: string;
  published_on: string; // YYYY-MM-DD
  body: UpdateBlock[];
};

/** Supabase가 비어 있거나 연결되지 않았을 때 쓰는 기록. 새 업데이트는 Supabase의 updates 테이블에 추가합니다. */
export const SEED_UPDATES: Update[] = [
  {
    slug: "v0-1-demo-open",
    version: "v0.1",
    title: "셀동이 데모 페이지 첫 공개",
    summary: "에이전트 세 개를 고르고 바로 대화할 수 있는 화면을 열었습니다. 이번 단계의 답변은 Claude 기본 대화입니다.",
    published_on: "2026-12-04",
    body: [
      {
        type: "p",
        text: "앞으로 셀동이의 진행 상황은 별도 문서 대신 이 페이지에 기능을 하나씩 쌓는 방식으로 보고합니다. 왼쪽 업데이트 목록의 항목 하나가 보고 한 건이고, 각 항목에서 바뀐 기능을 바로 눌러볼 수 있습니다.",
      },
      { type: "h", text: "이번에 생긴 것" },
      {
        type: "list",
        items: [
          "첫 화면에서 법률, 제안서, 금융 에이전트 중 하나를 고르면 대화 화면으로 이동합니다.",
          "대화는 세션으로 저장되고, 왼쪽 사이드바의 세션 목록에서 다시 열 수 있습니다.",
          "설정에서 Claude API 키와 기본 모델을 정하고, 화면을 라이트, 다크, 시스템 설정 중 하나로 맞출 수 있습니다.",
          "사이드바는 왼쪽 위 버튼으로 접고 펼 수 있습니다.",
        ],
      },
      {
        type: "change",
        before: "진행 상황을 매번 문서로 정리해 공유",
        after: "데모 페이지에 기능과 보고가 함께 쌓이고, 보고서에서 바로 시연",
      },
      { type: "h", text: "직접 해보기" },
      {
        type: "p",
        text: "설정에 API 키를 넣은 뒤 아래 버튼을 누르면 질문이 채워진 대화 화면이 열립니다.",
      },
      {
        type: "try",
        agent: "law",
        prompt: "데이터 라벨링 용역 계약서에서 꼭 확인해야 할 조항을 정리해줘",
        label: "법률 에이전트로 계약서 질문하기",
      },
      { type: "h", text: "아직 안 되는 것" },
      {
        type: "list",
        items: [
          "에이전트별 사내 검색 연동(법령 검색, Notion, Slack, GitBook, 지식 그래프)은 다음 단계에서 붙입니다. 지금은 세 에이전트 모두 역할 안내만 다른 Claude 기본 대화입니다.",
          "세션은 이 브라우저에만 저장됩니다. 다른 기기에서는 보이지 않습니다.",
        ],
      },
    ],
  },
];

function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function listUpdates(): Promise<Update[]> {
  const sb = client();
  if (!sb) return SEED_UPDATES;
  const { data, error } = await sb
    .from("updates")
    .select("slug, version, title, summary, published_on, body")
    .order("published_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error || !data || data.length === 0) return SEED_UPDATES;
  return data as Update[];
}

export async function getUpdate(slug: string): Promise<Update | undefined> {
  const all = await listUpdates();
  return all.find((u) => u.slug === slug);
}

export function formatDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}
