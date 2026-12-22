import type { ApiErrorCode, ApiErrorResponse } from "./api-types";

export type ClientErrorCode = ApiErrorCode | "NETWORK" | "UNKNOWN";

const OFFLINE = "셀동이가 잠시 자리를 비웠습니다. 잠시 뒤 다시 시도해 주세요.";

const MESSAGES: Partial<Record<ClientErrorCode, string>> = {
  UNAUTHENTICATED: "로그인이 필요합니다. 로그인한 뒤 다시 보내 주세요.",
  SESSION_NOT_FOUND: "대화를 찾을 수 없습니다.",
  RUN_NOT_FOUND: "진행 중인 답변을 찾을 수 없습니다.",
  RUN_IN_PROGRESS: "다른 답변을 작성하고 있습니다. 끝난 뒤 다시 보내 주세요.",
  SESSION_LIMIT: "세션 10개를 모두 쓰고 있습니다. 쓰지 않는 세션을 삭제하면 새로 시작할 수 있어요.",
  TURN_LIMIT: "이 대화의 질문 10번을 모두 썼습니다. 새 대화를 시작해 주세요.",
  AGENT_OFFLINE: OFFLINE,
  NETWORK: "연결이 끊겼습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.",
};

const RUN_MESSAGES: Record<string, string> = {
  AGENT_OFFLINE: OFFLINE,
  RUN_TIMEOUT: "답변이 너무 오래 걸려 중단했습니다.",
  INVALID_FILE: "첨부 파일을 읽지 못했습니다. 글자를 선택할 수 있는 파일인지 확인해 주세요.",
};

export class ApiError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    readonly status: number,
    serverMessage?: string,
  ) {
    super(MESSAGES[code] ?? (serverMessage || "요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요."));
    this.name = "ApiError";
  }
}

/** 답변 작성이 실패했을 때 보여줄 문구. 모르는 코드도 빈 화면으로 두지 않습니다. */
export function runErrorMessage(code: string | null) {
  return (code && RUN_MESSAGES[code]) || "답변을 만들지 못했습니다.";
}

export async function api<T = void>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
      cache: "no-store",
    });
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new ApiError("NETWORK", 0);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as Partial<ApiErrorResponse> | null;
    throw new ApiError(data?.error?.code ?? (res.status === 401 ? "UNAUTHENTICATED" : "UNKNOWN"), res.status, data?.error?.message);
  }
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new ApiError("NETWORK", res.status);
  }
}
