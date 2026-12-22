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

/**
 * 코드에 든 기록. Supabase에서 읽은 글과 slug 기준으로 합치며, 같은 slug면 Supabase 글을 씁니다.
 * Supabase가 비어 있거나 연결되지 않았을 때는 이 기록만 보여줍니다.
 */
export const SEED_UPDATES: Update[] = [
  {
    slug: "v0-2-web-agent",
    version: "v0.2",
    title: "이제 웹에서도 셀동이와 일할 수 있어요",
    summary: "Slack에서 쓰던 법률, 제안서 에이전트를 웹에 연결했습니다. 회사 계정으로 로그인하면 바로 대화할 수 있습니다.",
    published_on: "2026-12-22",
    body: [
      { type: "h", text: "이번에 생긴 것" },
      {
        type: "list",
        items: [
          "계정 로그인",
          "사내 자료와 판례를 찾아 출처와 함께 답하는 대화",
          "RFP PDF로 만드는 제안서 초안",
          "어느 기기에서나 이어지는 세션",
        ],
      },
      {
        type: "change",
        before: "Claude API 키를 직접 넣고 기본 대화만 가능",
        after: "로그인만 하면 Slack 셀동이와 같은 백엔드가 답변",
      },
      {
        type: "try",
        agent: "proposal",
        prompt: "자동 레드티밍 파이프라인은 어떤 구조야?",
        label: "제안서 에이전트에게 사내 문서 묻기",
      },
      {
        type: "try",
        agent: "law",
        prompt: "의뢰인에게 줄 법률의견서 써줘",
        label: "법률 에이전트에게 의견서 맡기기",
      },
      { type: "h", text: "알아 두실 점" },
      {
        type: "list",
        items: [
          "계정당 세션 10개, 세션당 질문 10번까지 쓸 수 있습니다.",
          "제안서는 텍스트 PDF 1개, 법률은 md나 txt 1개를 첨부할 수 있습니다.",
          "결과는 초안이므로 사용하기 전에 확인이 필요합니다.",
        ],
      },
      { type: "h", text: "아직 안 되는 것" },
      {
        type: "list",
        items: ["금융 에이전트", "Slack 대화 검색 (Slack 셀동이에서만 됩니다)", "HWP 파일과 스캔 PDF"],
      },
    ],
  },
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

/** 날짜, 버전 순으로 최신이 위 */
function compareUpdates(a: Update, b: Update) {
  if (a.published_on !== b.published_on) return a.published_on < b.published_on ? 1 : -1;
  return compareVersions(b.version, a.version);
}

function compareVersions(a: string, b: string) {
  const parse = (v: string) => v.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 코드 글과 DB 글을 slug 기준으로 합친다. 같은 slug면 DB 글을 쓴다. */
function mergeUpdates(db: Update[]): Update[] {
  const bySlug = new Map<string, Update>();
  for (const u of SEED_UPDATES) bySlug.set(u.slug, u);
  for (const u of db) bySlug.set(u.slug, u);
  return [...bySlug.values()].sort(compareUpdates);
}

export async function listUpdates(): Promise<Update[]> {
  const sb = client();
  if (!sb) return mergeUpdates([]);
  const { data, error } = await sb
    .from("updates")
    .select("slug, version, title, summary, published_on, body")
    .order("published_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error || !data) return mergeUpdates([]);
  return mergeUpdates(data as Update[]);
}

export async function getUpdate(slug: string): Promise<Update | undefined> {
  const all = await listUpdates();
  return all.find((u) => u.slug === slug);
}

export function formatDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}
