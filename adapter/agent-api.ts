// 셀동이 Agent API를 있는 그대로 부릅니다. 이미 있는 `local` 입구만 쓰며, 백엔드 코드를 바꿀 필요가 없습니다.
import type { ChatAgent, RunStage } from "../lib/api-types";

export const PIPELINE: Record<ChatAgent, string> = { proposal: "proposal", law: "legal_ontology" };

export type AgentQuery = {
  query: string;
  pipeline: string;
  attachment?: { name: string; content_base64: string };
};

export type FailureCode = "AGENT_ERROR" | "AGENT_OFFLINE" | "INVALID_FILE" | "RUN_TIMEOUT";

export class AgentFailure extends Error {
  constructor(readonly code: FailureCode) {
    super(code);
  }
}

/** 백엔드의 실행 자리가 찼습니다. 잠시 뒤 다시 보냅니다. */
export class RateLimited extends Error {}

const FILE_ERRORS = ["invalid_attachment", "attachment_not_supported", "attachment_unreadable"];

function failure(error: unknown, status = 200): Error {
  if (error === "rate_limited" || status === 429) return new RateLimited();
  if (typeof error === "string" && FILE_ERRORS.includes(error)) return new AgentFailure("INVALID_FILE");
  if (error === "timeout" || status === 504) return new AgentFailure("RUN_TIMEOUT");
  if (status === 503 || error === "retrieval_not_ready" || error === "retrieval_unavailable") {
    return new AgentFailure("AGENT_OFFLINE");
  }
  return new AgentFailure("AGENT_ERROR");
}

function stageOf(step: unknown): RunStage | null {
  if (typeof step !== "string") return null;
  if (step === "preparation.rfp_brief" || step === "plan") return "planning";
  if (step === "write") return "writing";
  if (step === "pipeline.ready" || step.startsWith("collect.") || step.startsWith("agent.")) return "collecting";
  return null;
}

/** 줄은 CR, LF로만 나눕니다. 답에 든 U+2028 같은 글자를 줄바꿈으로 보면 JSON이 잘립니다. */
export async function* readEvents(body: AsyncIterable<Uint8Array>) {
  const decoder = new TextDecoder();
  let rest = "";
  let event = "";
  let data: string[] = [];
  for await (const chunk of body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
      if (line === "") {
        if (event && data.length) yield { event, data: JSON.parse(data.join("\n")) as Record<string, unknown> };
        event = "";
        data = [];
      } else if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        data.push(line.slice(5).trimStart());
      }
    }
  }
}

export class AgentApi {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  private headers() {
    return { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" };
  }

  /** 이 토큰으로 지금 쓸 수 있는 pipeline */
  async ready(): Promise<Set<string>> {
    const response = await fetch(`${this.url}/pipelines`, { headers: this.headers(), signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`pipelines ${response.status}`);
    const { pipelines } = (await response.json()) as { pipelines: { name: string; ready: boolean }[] };
    const wanted = Object.values(PIPELINE);
    return new Set(pipelines.filter((p) => p.ready === true && wanted.includes(p.name)).map((p) => p.name));
  }

  async query(payload: AgentQuery, signal: AbortSignal, onStage: (stage: RunStage) => void): Promise<string> {
    const response = await fetch(`${this.url}/query/stream`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(payload),
      signal,
    });
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      throw failure(body?.error, response.status);
    }
    for await (const { event, data } of readEvents(response.body)) {
      if (event === "error") throw failure(data.error);
      if (event === "progress") {
        const stage = stageOf(data.step);
        if (stage) onStage(stage);
      }
      if (event === "final") {
        const content = (data.artifact as { content?: unknown } | undefined)?.content;
        if (typeof content === "string" && content.trim()) return content;
        break;
      }
    }
    throw new AgentFailure("AGENT_ERROR");
  }
}
