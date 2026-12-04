import Anthropic from "@anthropic-ai/sdk";

// 키가 유효한지만 확인합니다. 모델 목록 조회는 토큰을 쓰지 않습니다.
export async function POST(req: Request) {
  const apiKey = req.headers.get("x-claude-key")?.trim();
  if (!apiKey) return Response.json({ ok: false, error: "키를 입력해 주세요." });
  try {
    const client = new Anthropic({ apiKey, maxRetries: 0 });
    await client.models.retrieve("claude-opus-5-5");
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return Response.json({ ok: false, error: "유효하지 않은 키입니다. 복사한 값을 다시 확인해 주세요." });
    }
    if (err instanceof Anthropic.PermissionDeniedError) {
      return Response.json({ ok: false, error: "이 키에는 Claude 모델 사용 권한이 없습니다." });
    }
    if (err instanceof Anthropic.APIError) {
      return Response.json({ ok: false, error: `확인 중 오류가 났습니다 (${err.status ?? "연결"}).` });
    }
    return Response.json({ ok: false, error: "Claude API에 연결하지 못했습니다." });
  }
}
