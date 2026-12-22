import type { RunStage, RunStatus } from "./api-types";

export const MAX_TURNS = 10;
export const MAX_SESSIONS = 10;

const STAGE_LABELS: Record<RunStage, string> = {
  planning: "질문을 살펴보는 중",
  collecting: "근거를 찾는 중",
  writing: "답변을 쓰는 중",
};

export function progressLabel(status: RunStatus, stage: RunStage | null) {
  if (status === "queued") return "순서를 기다리는 중";
  return (stage && STAGE_LABELS[stage]) || "답변을 준비하는 중";
}

export function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  return minutes ? `${minutes}분 ${total % 60}초` : `${total}초`;
}

/** 답변 안의 링크는 http와 https만 엽니다. */
export function safeLink(url: string) {
  return /^https?:\/\//i.test(url) ? url : "";
}
