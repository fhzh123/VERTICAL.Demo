import type { NextRequest } from "next/server";
import { verifiedAttachment } from "../../../lib/server/attachments";
import { withAccount } from "../../../lib/server/auth";
import { ApiError, chatAgent, isUuid, json, readJson } from "../../../lib/server/http";

export function POST(request: NextRequest) {
  return withAccount(request, async ({ db }) => {
    const body = await readJson(request);
    const agent = chatAgent(body.agent);
    const { sessionId = null, clientRequestId, content, attachment } = body;
    if (!isUuid(clientRequestId) || (sessionId !== null && !isUuid(sessionId)) ||
        typeof content !== "string" || !content.trim() || content.includes("\0")) {
      throw new ApiError("INVALID_INPUT");
    }
    const maxCharacters = 20_000;
    if (content.length > 2 * maxCharacters ||
        (content.length > maxCharacters && [...content].length > maxCharacters)) {
      throw new ApiError("INVALID_INPUT", "질문은 20,000자까지 보낼 수 있습니다.");
    }

    if (sessionId && await db.sessionAgent(sessionId) !== agent) throw new ApiError("INVALID_INPUT");
    const previous = await db.previousTurn(clientRequestId);
    if (previous) return json(previous, 202);

    const file = attachment === undefined ? null : await verifiedAttachment(agent, attachment, db);
    return json(await db.startTurn({ agent, sessionId, clientRequestId, content, attachment: file }), 202);
  });
}
