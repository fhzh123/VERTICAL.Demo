export type HistoryRow = { role: "user" | "assistant"; content: string };

const TOTAL_CHARS = 12_000;
const ANSWER_CHARS = 3_000;

const cut = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}\n(뒤는 줄임)` : text);

/**
 * `local` 입구는 앞 대화를 기억하지 않아 질문 앞에 붙여 보냅니다.
 * 답을 받지 못한 질문은 빼고, 길면 최근 것부터 남깁니다.
 */
export function withHistory(question: string, rows: HistoryRow[]): string {
  const turns: string[] = [];
  let asked: string | null = null;
  for (const row of rows) {
    if (row.role === "user") asked = row.content;
    else if (asked !== null) {
      turns.push(`질문: ${cut(asked, ANSWER_CHARS)}\n답: ${cut(row.content, ANSWER_CHARS)}`);
      asked = null;
    }
  }
  const kept: string[] = [];
  let size = 0;
  for (const turn of turns.reverse()) {
    if (size + turn.length > TOTAL_CHARS) break;
    size += turn.length;
    kept.unshift(turn);
  }
  if (kept.length === 0) return question;
  return `[앞 대화: 이번 질문을 이해하는 데만 참고]\n${kept.join("\n\n")}\n\n[이번 질문]\n${question}`;
}
