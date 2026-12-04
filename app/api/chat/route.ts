import Anthropic from "@anthropic-ai/sdk";
import { getAgent, MODELS } from "@/lib/agents";

export const maxDuration = 300;

type Body = {
  agent: string;
  model: string;
  messages: { role: "user" | "assistant"; content: string }[];
};

function errorResponse(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

export async function POST(req: Request) {
  const apiKey = req.headers.get("x-claude-key")?.trim();
  if (!apiKey) return errorResponse(401, "설정에서 Claude API 키를 먼저 넣어 주세요.");

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return errorResponse(400, "요청 형식이 올바르지 않습니다.");
  }

  const agent = getAgent(body.agent);
  if (!agent) return errorResponse(400, "알 수 없는 에이전트입니다.");
  const model = MODELS.find((m) => m.id === body.model)?.id ?? MODELS[0].id;
  const messages = (body.messages ?? []).filter((m) => m.content?.trim());
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return errorResponse(400, "보낼 메시지가 없습니다.");
  }

  const client = new Anthropic({ apiKey });
  // Haiku 5.5는 서버 측 fallback을 지원하지 않습니다.
  const useFallback = model !== "claude-haiku-5-5";

  const stream = client.beta.messages.stream({
    model,
    max_tokens: 16000,
    system: agent.system,
    messages,
    output_config: { effort: "low" },
    ...(useFallback
      ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
      : {}),
  });

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(encoder.encode("\n\n[이 요청에는 답변할 수 없습니다.]"));
        } else if (final.stop_reason === "max_tokens") {
          controller.enqueue(encoder.encode("\n\n[답변이 길어서 중간에 끊겼습니다.]"));
        }
        controller.close();
      } catch (err) {
        controller.enqueue(encoder.encode(`\n\n[[error]]${describeError(err)}`));
        controller.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "API 키가 올바르지 않습니다. 설정에서 다시 확인해 주세요.";
  if (err instanceof Anthropic.PermissionDeniedError) return "이 API 키로는 선택한 모델을 쓸 수 없습니다.";
  if (err instanceof Anthropic.RateLimitError) return "요청이 많아 잠시 막혔습니다. 조금 뒤에 다시 보내 주세요.";
  if (err instanceof Anthropic.BadRequestError) return `요청이 거절되었습니다: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Claude API 오류 (${err.status ?? "연결"}): ${err.message}`;
  if (err instanceof Error && err.name === "AbortError") return "요청을 멈췄습니다.";
  return "답변을 받는 중 연결이 끊겼습니다.";
}
