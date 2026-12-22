import type { Page, Route } from "@playwright/test";
import type {
  ApiErrorCode,
  ChatMessage,
  ChatRequest,
  MeResponse,
  RunStage,
  RunStatus,
  SessionSummary,
} from "../../lib/api-types";

export const TEST_USER = {
  email: "e2e-user@example.com",
  displayName: "테스트 사용자",
  password: "e2e-pass-ok",
};

export const LOGIN_FAIL_MESSAGE = "이메일 또는 비밀번호가 맞지 않습니다.";

const ERROR_STATUS: Record<ApiErrorCode, number> = {
  UNAUTHENTICATED: 401,
  SESSION_NOT_FOUND: 404,
  RUN_NOT_FOUND: 404,
  RUN_IN_PROGRESS: 409,
  SESSION_LIMIT: 409,
  TURN_LIMIT: 409,
  INVALID_INPUT: 400,
  INVALID_FILE: 400,
  AGENT_UNAVAILABLE: 400,
  TOO_MANY_ATTEMPTS: 429,
  AGENT_OFFLINE: 503,
};

const ERROR_MESSAGE: Record<ApiErrorCode, string> = {
  UNAUTHENTICATED: "로그인이 필요합니다.",
  SESSION_NOT_FOUND: "대화를 찾을 수 없습니다.",
  RUN_NOT_FOUND: "진행 중인 답변을 찾을 수 없습니다.",
  RUN_IN_PROGRESS: "다른 답변을 작성하고 있습니다. 끝난 뒤 다시 보내 주세요.",
  SESSION_LIMIT: "세션 10개를 모두 쓰고 있습니다. 쓰지 않는 세션을 삭제하면 새로 시작할 수 있어요.",
  TURN_LIMIT: "이 대화의 질문 10번을 모두 썼습니다. 새 대화를 시작해 주세요.",
  INVALID_INPUT: LOGIN_FAIL_MESSAGE,
  INVALID_FILE: "첨부 파일을 읽지 못했습니다.",
  AGENT_UNAVAILABLE: "이 에이전트는 아직 대화를 받을 수 없습니다.",
  TOO_MANY_ATTEMPTS: "로그인 시도가 많습니다. 잠시 뒤 다시 시도해 주세요.",
  AGENT_OFFLINE: "셀동이가 잠시 자리를 비웠습니다. 잠시 뒤 다시 시도해 주세요.",
};

type StoredSession = SessionSummary & { messages: ChatMessage[] };

type StoredRun = {
  id: string;
  sessionId: string;
  status: RunStatus;
  stage: RunStage | null;
  startedAt: string | null;
  errorCode: string | null;
  message?: ChatMessage;
  polls: number;
};

export type MockOptions = {
  loggedIn?: boolean;
  holdRuns?: boolean;
  completeAfterPolls?: number;
  answerText?: string;
};

function nowIso() {
  return new Date().toISOString();
}

function uuid() {
  return crypto.randomUUID();
}

async function readJson<T>(route: Route): Promise<T | null> {
  try {
    return route.request().postDataJSON() as T;
  } catch {
    return null;
  }
}

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: { "Cache-Control": "private, no-store" },
    body: JSON.stringify(body),
  });
}

function fail(route: Route, code: ApiErrorCode, message = ERROR_MESSAGE[code]) {
  return json(route, ERROR_STATUS[code], { error: { code, message } });
}

function empty(route: Route, status = 204) {
  return route.fulfill({ status, body: "" });
}

export class ApiMock {
  loggedIn: boolean;
  holdRuns: boolean;
  completeAfterPolls: number;
  answerText: string;
  sessions: StoredSession[] = [];
  runs = new Map<string, StoredRun>();
  activeRunId: string | null = null;

  constructor(options: MockOptions = {}) {
    this.loggedIn = Boolean(options.loggedIn);
    this.holdRuns = Boolean(options.holdRuns);
    this.completeAfterPolls = options.completeAfterPolls ?? 2;
    this.answerText = options.answerText ?? "테스트 답변입니다.";
  }

  me(): MeResponse {
    if (!this.loggedIn) return { user: null };
    return {
      user: { email: TEST_USER.email, displayName: TEST_USER.displayName },
      usage: { sessions: this.sessions.length, maxSessions: 10 },
    };
  }

  seedSessions(count: number, agent: SessionSummary["agent"] = "proposal") {
    const stamp = nowIso();
    for (let i = 1; i <= count; i += 1) {
      this.sessions.push({
        id: uuid(),
        agent,
        title: `테스트 세션 ${i}`,
        turnCount: 1,
        updatedAt: stamp,
        messages: [
          {
            id: uuid(),
            role: "user",
            content: `이전 질문 ${i}`,
            attachment: null,
            createdAt: stamp,
          },
        ],
      });
    }
  }

  seedTurnLimitSession() {
    const stamp = nowIso();
    const session: StoredSession = {
      id: uuid(),
      agent: "proposal",
      title: "한도 세션",
      turnCount: 10,
      updatedAt: stamp,
      messages: Array.from({ length: 10 }, (_, i) => ({
        id: uuid(),
        role: "user" as const,
        content: `질문 ${i + 1}`,
        attachment: null,
        createdAt: stamp,
      })),
    };
    this.sessions.unshift(session);
    return session;
  }

  releaseRuns() {
    this.holdRuns = false;
    for (const run of this.runs.values()) {
      if (run.status === "queued" || run.status === "running") this.succeed(run);
    }
  }

  /** 진행 중인 작업을 실패로 끝내고 서버처럼 질문 횟수를 돌려줍니다. */
  failRuns(errorCode = "AGENT_OFFLINE") {
    for (const run of this.runs.values()) {
      if (run.status !== "queued" && run.status !== "running") continue;
      run.status = "failed";
      run.errorCode = errorCode;
      const session = this.sessions.find((item) => item.id === run.sessionId);
      if (session) session.turnCount -= 1;
      if (this.activeRunId === run.id) this.activeRunId = null;
    }
  }

  private succeed(run: StoredRun) {
    const session = this.sessions.find((item) => item.id === run.sessionId);
    const message: ChatMessage = {
      id: uuid(),
      role: "assistant",
      content: this.answerText,
      attachment: null,
      createdAt: nowIso(),
    };
    run.status = "succeeded";
    run.stage = "writing";
    run.message = message;
    if (session && !session.messages.some((item) => item.id === message.id)) {
      session.messages.push(message);
    }
    if (this.activeRunId === run.id) this.activeRunId = null;
  }

  private async requireUser(route: Route) {
    if (this.loggedIn) return true;
    await fail(route, "UNAUTHENTICATED");
    return false;
  }

  async handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/api/me" && method === "GET") {
      return json(route, 200, this.me());
    }

    if (path === "/api/auth/login" && method === "POST") {
      const body = await readJson<{ email?: string; password?: string }>(route);
      const email = body?.email?.trim() ?? "";
      const password = body?.password ?? "";
      if (email === TEST_USER.email && password === TEST_USER.password) {
        this.loggedIn = true;
        return json(route, 200, {
          user: { email: TEST_USER.email, displayName: TEST_USER.displayName },
        });
      }
      return fail(route, "INVALID_INPUT", LOGIN_FAIL_MESSAGE);
    }

    if (path === "/api/auth/logout" && method === "POST") {
      this.loggedIn = false;
      return empty(route);
    }

    if (path.startsWith("/api/auth/")) {
      return fail(route, "INVALID_INPUT");
    }

    if (path === "/api/sessions" && method === "GET") {
      if (!(await this.requireUser(route))) return;
      return json(route, 200, {
        sessions: this.sessions.map(({ messages: _messages, ...summary }) => summary),
      });
    }

    const sessionMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (sessionMatch) {
      if (!(await this.requireUser(route))) return;
      const session = this.sessions.find((item) => item.id === sessionMatch[1]);
      if (!session) return fail(route, "SESSION_NOT_FOUND");
      if (method === "GET") {
        const latest = [...this.runs.values()].reverse().find((run) => run.sessionId === session.id) ?? null;
        return json(route, 200, {
          session: {
            id: session.id,
            agent: session.agent,
            title: session.title,
            turnCount: session.turnCount,
            updatedAt: session.updatedAt,
          },
          messages: session.messages,
          latestRun: latest
            ? {
                id: latest.id,
                status: latest.status,
                stage: latest.stage,
                startedAt: latest.startedAt,
                errorCode: latest.errorCode,
              }
            : null,
        });
      }
      if (method === "DELETE") {
        this.sessions = this.sessions.filter((item) => item.id !== session.id);
        for (const [id, run] of this.runs) {
          if (run.sessionId === session.id) this.runs.delete(id);
        }
        if (this.activeRunId && !this.runs.has(this.activeRunId)) this.activeRunId = null;
        return empty(route);
      }
    }

    if (path === "/api/uploads" && method === "POST") {
      if (!(await this.requireUser(route))) return;
      const body = await readJson<{ name?: string }>(route);
      const name = body?.name ?? "file.bin";
      const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
      const fileId = uuid();
      return json(route, 200, {
        path: `e2e-user/${fileId}${ext}`,
        signedUrl: "https://example.invalid/upload",
        token: "e2e-upload-token",
      });
    }

    if (path === "/api/chat" && method === "POST") {
      if (!(await this.requireUser(route))) return;
      const body = await readJson<ChatRequest>(route);
      if (!body?.content?.trim() || (body.agent !== "law" && body.agent !== "proposal")) {
        return fail(route, body?.agent === "finance" ? "AGENT_UNAVAILABLE" : "INVALID_INPUT");
      }
      if (this.activeRunId) return fail(route, "RUN_IN_PROGRESS");

      let session = body.sessionId ? this.sessions.find((item) => item.id === body.sessionId) : undefined;
      if (body.sessionId && !session) return fail(route, "SESSION_NOT_FOUND");
      if (!session) {
        if (this.sessions.length >= 10) return fail(route, "SESSION_LIMIT");
        session = {
          id: uuid(),
          agent: body.agent,
          title: body.content.trim().slice(0, 40),
          turnCount: 0,
          updatedAt: nowIso(),
          messages: [],
        };
        this.sessions.unshift(session);
      }
      if (session.turnCount >= 10) return fail(route, "TURN_LIMIT");

      const stamp = nowIso();
      session.turnCount += 1;
      session.updatedAt = stamp;
      session.messages.push({
        id: uuid(),
        role: "user",
        content: body.content.trim(),
        attachment: body.attachment ?? null,
        createdAt: stamp,
      });

      const run: StoredRun = {
        id: uuid(),
        sessionId: session.id,
        status: "queued",
        stage: null,
        startedAt: stamp,
        errorCode: null,
        polls: 0,
      };
      this.runs.set(run.id, run);
      this.activeRunId = run.id;
      return json(route, 202, { sessionId: session.id, runId: run.id, turnCount: session.turnCount });
    }

    const runMatch = path.match(/^\/api\/runs\/([^/]+)(?:\/(cancel))?$/);
    if (runMatch) {
      if (!(await this.requireUser(route))) return;
      const run = this.runs.get(runMatch[1]);
      if (!run) return fail(route, "RUN_NOT_FOUND");
      if (runMatch[2] === "cancel" && method === "POST") {
        run.status = "cancelled";
        if (this.activeRunId === run.id) this.activeRunId = null;
        return empty(route);
      }
      if (method === "GET") {
        run.polls += 1;
        if (run.status === "queued") {
          run.status = "running";
          run.stage = "planning";
        } else if (run.status === "running" && run.stage === "planning") {
          run.stage = "collecting";
        } else if (run.status === "running" && run.stage === "collecting") {
          run.stage = "writing";
        }
        if (!this.holdRuns && run.status === "running" && run.polls >= this.completeAfterPolls) {
          this.succeed(run);
        }
        return json(route, 200, {
          status: run.status,
          stage: run.stage,
          startedAt: run.startedAt,
          errorCode: run.errorCode,
          ...(run.message ? { message: run.message } : {}),
        });
      }
    }

    return route.fallback();
  }
}

/** 테스트가 풀어 줄 때까지 응답을 붙잡아 둡니다. */
export function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

export function unauthenticated(route: Route) {
  return fail(route, "UNAUTHENTICATED");
}

export async function installApiMock(page: Page, options: MockOptions = {}) {
  const mock = new ApiMock(options);
  await page.route("**/api/**", (route) => mock.handle(route));
  return mock;
}
