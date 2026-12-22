import "server-only";
import { NextResponse } from "next/server";
import type { ApiErrorCode, ApiErrorResponse, ChatAgent } from "../api-types";

const errors = {
  UNAUTHENTICATED: [401, "로그인이 필요합니다."],
  SESSION_NOT_FOUND: [404, "대화를 찾을 수 없습니다."],
  RUN_NOT_FOUND: [404, "답변 작업을 찾을 수 없습니다."],
  RUN_IN_PROGRESS: [409, "다른 답변을 작성하고 있습니다. 끝난 뒤 다시 보내 주세요."],
  SESSION_LIMIT: [409, "세션 10개를 모두 쓰고 있습니다. 쓰지 않는 세션을 삭제하면 새로 시작할 수 있어요."],
  TURN_LIMIT: [409, "이 대화의 질문 10번을 모두 썼습니다. 새 대화를 시작해 주세요."],
  INVALID_INPUT: [400, "요청 내용을 확인해 주세요."],
  INVALID_FILE: [400, "첨부 파일을 확인해 주세요."],
  AGENT_UNAVAILABLE: [400, "아직 사용할 수 없는 에이전트입니다."],
  TOO_MANY_ATTEMPTS: [429, "로그인 시도가 많습니다. 잠시 뒤 다시 시도해 주세요."],
  AGENT_OFFLINE: [503, "셀동이가 잠시 자리를 비웠습니다. 잠시 뒤 다시 시도해 주세요."],
} satisfies Record<ApiErrorCode, [number, string]>;

export const privateCacheControl = "private, no-store";

export class ApiError extends Error {
  constructor(readonly code: ApiErrorCode, message = errors[code][1]) {
    super(message);
  }
}

export function isApiErrorCode(value: string): value is ApiErrorCode {
  return Object.hasOwn(errors, value);
}

export function json<T>(body: T, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": privateCacheControl } });
}

export function empty() {
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": privateCacheControl } });
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  // Next can construct request.url from its listening address behind a proxy.
  const host = request.headers.get("host");
  if (!host) return origin === url.origin;
  if (!/^[a-z0-9.[\]:_-]+$/i.test(host)) return false;
  try {
    return origin === new URL(`${url.protocol}//${host}`).origin;
  } catch {
    return false;
  }
}

export function apiErrorResponse(error: unknown) {
  const failure = error instanceof ApiError ? error : new ApiError("AGENT_OFFLINE");
  return json<ApiErrorResponse>(
    { error: { code: failure.code, message: failure.message } },
    errors[failure.code][0],
  );
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError("INVALID_INPUT");
  }

  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw new ApiError("INVALID_INPUT");
  }
  if (!object(value)) throw new ApiError("INVALID_INPUT");
  return value;
}

export function chatAgent(value: unknown): ChatAgent {
  if (value === "law" || value === "proposal") return value;
  throw new ApiError(value === "finance" ? "AGENT_UNAVAILABLE" : "INVALID_INPUT");
}
