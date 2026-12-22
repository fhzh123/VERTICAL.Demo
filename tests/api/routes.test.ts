import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "../../app/api/auth/login/route";
import { POST as logout } from "../../app/api/auth/logout/route";
import { POST as chat } from "../../app/api/chat/route";
import { GET as me } from "../../app/api/me/route";
import { GET as sessions } from "../../app/api/sessions/route";
import { GET as session, DELETE as deleteSession } from "../../app/api/sessions/[id]/route";
import { GET as run } from "../../app/api/runs/[id]/route";
import { POST as cancel } from "../../app/api/runs/[id]/cancel/route";
import { POST as upload } from "../../app/api/uploads/route";
import { uploadAttachment } from "../../lib/upload";

const auth = vi.hoisted(() => ({
  getClaims: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  setCookies: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _publishableKey: string,
    config: { cookies: { setAll: typeof auth.setCookies } },
  ) => {
    auth.setCookies.mockImplementation(config.cookies.setAll);
    return { auth };
  },
}));

const app = "https://app.example.test";
const backend = "https://backend.example.test";
const account = randomUUID();
const otherAccount = randomUUID();
const sessionId = randomUUID();
const runId = randomUUID();
const clientRequestId = randomUUID();
const attachmentId = randomUUID();
const changedAt = "2026-01-01T01:00:00.000Z";
const storedPath = `${account}/${attachmentId}.txt`;
const accountProfile = { email: "fixture@example.test", display_name: "Fixture" };
const sessionRow = { id: sessionId, agent: "law", title: "Fixture", turn_count: 1, updated_at: changedAt };
const runRow = {
  id: runId, session_id: sessionId, status: "succeeded", stage: "writing",
  started_at: changedAt, finished_at: changedAt, error_code: null,
};
const messageRow = {
  id: randomUUID(), role: "assistant", content: "fixture", attachment: null, created_at: changedAt,
};

const fetchBackend = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
let handleBackend: (url: URL, init: RequestInit) => Response | Promise<Response> | undefined;

function request(path: string, method = "GET", body?: object, origin = app) {
  return new NextRequest(app + path, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

function payload(overrides: Record<string, unknown> = {}) {
  return { agent: "law", clientRequestId, content: "fixture", ...overrides };
}

function pdfFixture() {
  const stream = "BT /F1 12 Tf 10 10 Td (Fixture) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.7\n";
  const entries = ["0000000000 65535 f \n"];
  for (const [index, object] of objects.entries()) {
    entries.push(`${String(pdf.length).padStart(10, "0")} 00000 n \n`);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  return new TextEncoder().encode(pdf + `xref\n0 ${entries.length}\n${entries.join("")}` +
    `trailer\n<< /Size ${entries.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code, message: expect.any(String) } });
}

function authenticate(userId = account) {
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: userId } }, error: null });
}

beforeEach(() => {
  vi.resetAllMocks();
  authenticate();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", backend);
  vi.stubEnv("SUPABASE_SECRET_KEY", randomUUID());
  handleBackend = () => undefined;
  fetchBackend.mockImplementation(async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const override = await handleBackend(url, init);
    if (override) return override;

    if (url.pathname === "/rest/v1/profiles") {
      expect(url.searchParams.get("user_id")).toBe(`eq.${account}`);
      expect(url.searchParams.get("is_active")).toBe("eq.true");
      return Response.json([accountProfile]);
    }
    if (url.pathname === "/rest/v1/rpc/expire_stale_runs") return Response.json(0);
    if (url.pathname === "/rest/v1/rpc/record_login_attempt" ||
        url.pathname === "/rest/v1/rpc/clear_login_pair") return new Response(null, { status: 204 });
    if (url.pathname === "/rest/v1/rpc/stale_chat_attachments") return Response.json([]);
    if (url.pathname === "/rest/v1/chat_sessions" || url.pathname === "/rest/v1/agent_runs") {
      expect(url.searchParams.get("user_id")).toBe(`eq.${account}`);
      return Response.json([]);
    }
    throw new Error(`Unexpected backend endpoint ${url.pathname}`);
  });
  vi.stubGlobal("fetch", fetchBackend);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("cookie authentication", () => {
  it("shows a guest for /api/me and returns 401 for every protected endpoint", async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    const guest = await me(request("/api/me"));
    expect(guest.status).toBe(200);
    expect(guest.headers.get("cache-control")).toBe("private, no-store");
    expect(await guest.json()).toEqual({ user: null });

    const responses = await Promise.all([
      sessions(request("/api/sessions")),
      session(request(`/api/sessions/${sessionId}`), context(sessionId)),
      deleteSession(request(`/api/sessions/${sessionId}`, "DELETE"), context(sessionId)),
      chat(request("/api/chat", "POST", payload())),
      upload(request("/api/uploads", "POST", {})),
      run(request(`/api/runs/${runId}`), context(runId)),
      cancel(request(`/api/runs/${runId}/cancel`, "POST"), context(runId)),
    ]);
    for (const response of responses) await expectError(response, 401, "UNAUTHENTICATED");
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("rejects an existing validated cookie after the account is disabled", async () => {
    handleBackend = (url) => url.pathname === "/rest/v1/profiles" ? Response.json([]) : undefined;
    await expectError(await sessions(request("/api/sessions")), 401, "UNAUTHENTICATED");
    expect(await (await me(request("/api/me"))).json()).toEqual({ user: null });
    expect(auth.getClaims).toHaveBeenCalledTimes(2);
    expect(fetchBackend).toHaveBeenCalledTimes(2);
  });

  it("returns the active profile and user-scoped session count", async () => {
    handleBackend = (url, init) => {
      if (url.pathname !== "/rest/v1/chat_sessions") return;
      expect(init.method).toBe("HEAD");
      expect(url.searchParams.get("user_id")).toBe(`eq.${account}`);
      return new Response(null, { headers: { "Content-Range": "*/3" } });
    };
    expect(await (await me(request("/api/me"))).json()).toEqual({
      user: { email: accountProfile.email, displayName: accountProfile.display_name },
      usage: { sessions: 3, maxSessions: 10 },
    });
  });

  it("blocks a different origin before authentication or any mutation", async () => {
    const response = await login(request("/api/auth/login", "POST", {}, "https://other.example.test"));
    await expectError(response, 400, "INVALID_INPUT");
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("uses the incoming host when Next's listening address differs", async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    const behindProxy = new NextRequest("https://localhost:3000/api/chat", {
      method: "POST", headers: { origin: app, host: "app.example.test" },
    });
    await expectError(await chat(behindProxy), 401, "UNAUTHENTICATED");
  });

  it("sets cookies only after the new account passes claims and active-profile checks", async () => {
    const cookie = randomUUID();
    auth.signInWithPassword.mockImplementation(async () => {
      auth.setCookies([{ name: "fixture-session", value: cookie, options: { httpOnly: true } }]);
      return { data: { user: { id: account } }, error: null };
    });
    const credentials = { email: `${randomUUID()}@example.test`, password: randomUUID() };
    const response = await login(request("/api/auth/login", "POST", credentials));
    expect(response.status).toBe(200);
    expect(response.cookies.get("fixture-session")?.value).toBe(cookie);
    expect(response.headers.get("cache-control")).toBe("private, no-store");

    handleBackend = (url) => url.pathname === "/rest/v1/profiles" ? Response.json([]) : undefined;
    const rejected = await login(request("/api/auth/login", "POST", credentials));
    await expectError(rejected, 401, "UNAUTHENTICATED");
    expect(rejected.headers.has("set-cookie")).toBe(false);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("uses the same private counters across a trusted IPv6 /64 and maps the DB limit to 429", async () => {
    vi.stubEnv("VERCEL", "1");
    auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { status: 400 } });
    const keys: object[] = [];
    handleBackend = (url, init) => {
      if (url.pathname !== "/rest/v1/rpc/record_login_attempt") return;
      keys.push(JSON.parse(String(init.body)));
      return keys.length < 2 ? new Response(null, { status: 204 })
        : Response.json({ code: "P0001", message: "TOO_MANY_ATTEMPTS" }, { status: 400 });
    };
    const first = request("/api/auth/login", "POST", { email: "Fixture@Example.test", password: randomUUID() });
    first.headers.set("x-vercel-forwarded-for", "2001:0db8:0000:0001::1");
    await expectError(await login(first), 401, "UNAUTHENTICATED");
    const second = request("/api/auth/login", "POST", { email: "fixture@example.test", password: randomUUID() });
    second.headers.set("x-vercel-forwarded-for", "2001:db8:0:1:ba00::2");
    await expectError(await login(second), 429, "TOO_MANY_ATTEMPTS");
    expect(auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(keys[0]).toEqual({
      p_email_key: expect.stringMatching(/^[a-f0-9]{64}$/),
      p_ip_key: expect.stringMatching(/^[a-f0-9]{64}$/),
      p_pair_key: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(keys[1]).toEqual(keys[0]);
  });

  it("fails closed on a limiter outage and ignores IP headers outside Vercel", async () => {
    vi.stubEnv("VERCEL", "0");
    handleBackend = (url, init) => {
      if (url.pathname !== "/rest/v1/rpc/record_login_attempt") return;
      expect(JSON.parse(String(init.body))).toMatchObject({ p_ip_key: null, p_pair_key: null });
      return Response.json({ code: "XX000", message: "fixture" }, { status: 500 });
    };
    const attempt = request("/api/auth/login", "POST", { email: "fixture@example.test", password: randomUUID() });
    attempt.headers.set("x-vercel-forwarded-for", "192.0.2.1");
    await expectError(await login(attempt), 503, "AGENT_OFFLINE");
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("clears just the recorded pair after a successful login", async () => {
    vi.stubEnv("VERCEL", "1");
    const order: string[] = [];
    let recordedPair: string;
    auth.signInWithPassword.mockImplementation(async () => {
      order.push("auth");
      return { data: { user: { id: account } }, error: null };
    });
    handleBackend = (url, init) => {
      if (url.pathname === "/rest/v1/rpc/record_login_attempt") {
        order.push("record");
        recordedPair = JSON.parse(String(init.body)).p_pair_key;
        expect(recordedPair).toMatch(/^[a-f0-9]{64}$/);
        return new Response(null, { status: 204 });
      }
      if (url.pathname === "/rest/v1/rpc/clear_login_pair") {
        order.push("clear");
        expect(JSON.parse(String(init.body))).toEqual({ p_pair_key: recordedPair });
        return new Response(null, { status: 204 });
      }
    };
    const attempt = request("/api/auth/login", "POST", { email: "fixture@example.test", password: randomUUID() });
    attempt.headers.set("x-vercel-forwarded-for", "192.0.2.1");
    expect((await login(attempt)).status).toBe(200);
    expect(order).toEqual(["record", "auth", "clear"]);
  });

  it("clears the device's cookie without looking up the account", async () => {
    auth.getClaims.mockRejectedValue(new Error("fixture"));
    handleBackend = () => Response.json({}, { status: 503 });
    auth.signOut.mockImplementation(async () => {
      auth.setCookies([{ name: "fixture-session", value: "", options: { maxAge: 0 } }]);
      return { error: null };
    });
    const response = await logout(request("/api/auth/logout", "POST"));
    expect(response.status).toBe(204);
    expect(response.cookies.get("fixture-session")?.maxAge).toBe(0);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(auth.getClaims).not.toHaveBeenCalled();
    expect(fetchBackend).not.toHaveBeenCalled();
  });
});

describe("scoped sessions and runs", () => {
  it("returns 404 for a session owned by a different account on read, write and delete", async () => {
    const path = `/api/sessions/${sessionId}`;
    handleBackend = (url) => {
      if (url.pathname !== "/rest/v1/chat_sessions") return;
      const owner = url.searchParams.get("user_id");
      return Response.json(owner === `eq.${account}` ? [] : [sessionRow]);
    };
    await expectError(await session(request(path), context(sessionId)), 404, "SESSION_NOT_FOUND");
    await expectError(await deleteSession(request(path, "DELETE"), context(sessionId)), 404, "SESSION_NOT_FOUND");
    await expectError(await chat(request("/api/chat", "POST", payload({ sessionId }))), 404, "SESSION_NOT_FOUND");
  });

  it("returns 404 for a run owned by a different account on read and cancel", async () => {
    handleBackend = (url, init) => {
      if (url.pathname === "/rest/v1/agent_runs") {
        return Response.json(url.searchParams.get("user_id") === `eq.${account}` ? [] : [runRow]);
      }
      if (url.pathname === "/rest/v1/rpc/cancel_run") {
        expect(JSON.parse(String(init.body))).toEqual({ p_run_id: runId, p_user_id: account });
        return Response.json({ code: "P0001", message: "RUN_NOT_FOUND" }, { status: 400 });
      }
    };
    const path = `/api/runs/${runId}`;
    await expectError(await run(request(path), context(runId)), 404, "RUN_NOT_FOUND");
    await expectError(await cancel(request(path + "/cancel", "POST"), context(runId)), 404, "RUN_NOT_FOUND");
  });

  it("loads the message associated with a completed run", async () => {
    handleBackend = (url) => {
      if (url.pathname === "/rest/v1/agent_runs") {
        expect(url.searchParams.get("user_id")).toBe(`eq.${account}`);
        return Response.json([runRow]);
      }
      if (url.pathname === "/rest/v1/chat_messages") {
        expect(url.searchParams.get("chat_sessions.user_id")).toBe(`eq.${account}`);
        expect(url.searchParams.get("session_id")).toBe(`eq.${sessionId}`);
        expect(url.searchParams.get("created_at")).toBe(`eq.${changedAt}`);
        expect(url.searchParams.get("role")).toBe("eq.assistant");
        return Response.json([messageRow]);
      }
    };
    const response = await run(request(`/api/runs/${runId}`), context(runId));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "succeeded", stage: "writing", startedAt: changedAt, errorCode: null,
      message: {
        id: messageRow.id, content: messageRow.content, role: "assistant",
        attachment: null, createdAt: changedAt,
      },
    });
  });

  it("keeps the latest failed run in the session detail", async () => {
    handleBackend = (url) => {
      if (url.pathname === "/rest/v1/chat_sessions") return Response.json([sessionRow]);
      if (url.pathname === "/rest/v1/agent_runs") {
        return Response.json([{ ...runRow, status: "failed", error_code: "RUN_TIMEOUT" }]);
      }
      if (url.pathname === "/rest/v1/chat_messages") return Response.json([]);
    };
    const response = await session(request(`/api/sessions/${sessionId}`), context(sessionId));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      session: { id: sessionId, turnCount: 1 },
      latestRun: { id: runId, status: "failed", errorCode: "RUN_TIMEOUT" },
    });
  });

  it("cancels the run before removing its attached file and deleting the session", async () => {
    const operations: string[] = [];
    handleBackend = (url, init) => {
      if (url.pathname === "/rest/v1/chat_sessions") {
        expect(url.searchParams.get("user_id")).toBe(`eq.${account}`);
        if (init.method === "DELETE") operations.push("delete");
        return Response.json([sessionRow]);
      }
      if (url.pathname === "/rest/v1/agent_runs") return Response.json([{ ...runRow, status: "queued" }]);
      if (url.pathname === "/rest/v1/rpc/cancel_run") {
        operations.push("cancel");
        return Response.json(true);
      }
      if (url.pathname === "/rest/v1/chat_messages") {
        if (url.searchParams.get("session_id")?.startsWith("neq.")) return Response.json([]);
        return Response.json([{ ...messageRow, attachment: { path: storedPath } }]);
      }
      if (url.pathname === "/storage/v1/object/chat-attachments") {
        operations.push("remove");
        expect(JSON.parse(String(init.body))).toEqual({ prefixes: [storedPath] });
        return Response.json([]);
      }
    };
    const response = await deleteSession(request(`/api/sessions/${sessionId}`, "DELETE"), context(sessionId));
    expect(response.status).toBe(204);
    expect(operations).toEqual(["cancel", "remove", "delete"]);
  });

  it("rejects finance before creating a run", async () => {
    await expectError(await chat(request("/api/chat", "POST", payload({ agent: "finance" }))), 400, "AGENT_UNAVAILABLE");
    expect(fetchBackend).toHaveBeenCalledTimes(1);
  });

  it("accepts 20,000 Unicode characters and rejects a longer question before submitting it", async () => {
    const atLimit = "🙂".repeat(20_000);
    handleBackend = (url, init) => {
      if (url.pathname !== "/rest/v1/rpc/start_chat_turn") return;
      expect(JSON.parse(String(init.body)).p_content).toBe(atLimit);
      return Response.json({ session_id: sessionId, run_id: runId, turn_count: 1 });
    };
    expect((await chat(request("/api/chat", "POST", payload({ content: atLimit })))).status).toBe(202);
    await expectError(await chat(request("/api/chat", "POST", payload({ content: atLimit + "a" }))),
      400, "INVALID_INPUT");
    expect(fetchBackend.mock.calls.filter(([url]) => String(url).endsWith("/rpc/start_chat_turn"))).toHaveLength(1);
  });

  it("returns the original run when a request ID is retried", async () => {
    handleBackend = (url) => {
      if (url.pathname === "/rest/v1/agent_runs") {
        expect(url.searchParams.get("client_request_id")).toBe(`eq.${clientRequestId}`);
        expect(url.searchParams.get("user_id")).toBe(`eq.${account}`);
        return Response.json([runRow]);
      }
      if (url.pathname === "/rest/v1/chat_sessions") return Response.json([sessionRow]);
    };
    const response = await chat(request("/api/chat", "POST", payload()));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ sessionId, runId, turnCount: 1 });
    expect(fetchBackend.mock.calls.some(([url]) => String(url).includes("/rpc/start_chat_turn"))).toBe(false);
  });

  it.each([["SESSION_LIMIT", 409], ["TURN_LIMIT", 409], ["RUN_IN_PROGRESS", 409], ["AGENT_OFFLINE", 503]])(
    "maps the %s RPC error to the API response",
    async (message, status) => {
      handleBackend = (url) => url.pathname === "/rest/v1/rpc/start_chat_turn"
        ? Response.json({ code: "P0001", message }, { status: 400 })
        : undefined;
      await expectError(await chat(request("/api/chat", "POST", payload())), status, message);
    },
  );
});

describe("attachments", () => {
  const mebibyte = 1024 * 1024;

  it("uses the bucket's markdown MIME type when the browser supplies no type", async () => {
    const file = new File(["fixture"], "fixture.md");
    expect(file.type).toBe("");
    const signedUrl = backend + "/signed-upload";
    const path = `${account}/${attachmentId}.md`;
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      if (url === "/api/uploads") {
        expect(JSON.parse(init.body)).toMatchObject({ type: "text/markdown" });
        return Response.json({ signedUrl, path });
      }
      expect(url).toBe(signedUrl);
      expect(new Headers(init.headers).get("content-type")).toBe("text/markdown");
      expect(init.body).toBe(file);
      return new Response(null, { status: 200 });
    }));
    expect(await uploadAttachment("law", file, new AbortController().signal)).toMatchObject({ path, type: "text/markdown" });
  });

  it.each(["lookup", "delete", "none"])("signs an upload after best-effort cleanup (%s)", async (failure) => {
    const operations: string[] = [];
    handleBackend = (url, init) => {
      if (url.pathname === "/rest/v1/rpc/stale_chat_attachments") {
        operations.push("lookup");
        expect(JSON.parse(String(init.body))).toEqual({ p_user_id: account });
        return failure === "lookup" ? Response.json({ code: "XX000" }, { status: 500 })
          : Response.json([storedPath, `${otherAccount}/${attachmentId}.txt`]);
      }
      if (url.pathname === "/storage/v1/object/chat-attachments") {
        operations.push("delete");
        expect(JSON.parse(String(init.body))).toEqual({ prefixes: [storedPath] });
        return failure === "delete" ? Response.json({ message: "fixture" }, { status: 500 }) : Response.json([]);
      }
      if (url.pathname.startsWith("/storage/v1/object/upload/sign/")) {
        operations.push("sign");
        return Response.json({ url: url.pathname.replace("/storage/v1", "") + `?token=${randomUUID()}` });
      }
    };
    expect((await upload(request("/api/uploads", "POST", {
      agent: "law", name: "fixture.txt", size: 10, type: "text/plain",
    }))).status).toBe(200);
    expect(operations).toEqual(failure === "lookup" ? ["lookup", "sign"] : ["lookup", "delete", "sign"]);
  });

  it.each([
    { agent: "proposal", name: "file.txt", size: 1, type: "text/plain" },
    { agent: "law", name: "file.pdf", size: 1, type: "application/pdf" },
    { agent: "proposal", name: "file.pdf", size: 20 * mebibyte + 1, type: "application/pdf" },
    { agent: "law", name: "file.md", size: 5 * mebibyte + 1, type: "text/markdown" },
    { agent: "law", name: "file.txt", size: 0, type: "" },
    { agent: "proposal", name: "file.pdf", size: 1, type: "image/png" },
  ])("rejects signing an invalid $agent attachment ($name, $size, $type)", async (file) => {
    await expectError(await upload(request("/api/uploads", "POST", file)), 400, "INVALID_FILE");
    expect(fetchBackend).toHaveBeenCalledTimes(1);
  });

  it.each([
    { agent: "proposal", name: "첨부.PDF", size: 20 * mebibyte, type: "", extension: "pdf" },
    { agent: "law", name: "첨부.md", size: 5 * mebibyte, type: "", extension: "md" },
  ])("signs a private, non-overwritable path at the $agent size limit", async ({ extension, ...file }) => {
    const token = randomUUID();
    handleBackend = (url, init) => {
      if (!url.pathname.startsWith("/storage/v1/object/upload/sign/")) return;
      expect(new Headers(init.headers).has("x-upsert")).toBe(false);
      return Response.json({ url: url.pathname.replace("/storage/v1", "") + `?token=${token}` });
    };
    const result = await upload(request("/api/uploads", "POST", file));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      path: expect.stringMatching(new RegExp(`^${account}/[0-9a-f-]{36}\\.${extension}$`)),
      signedUrl: expect.stringContaining(backend),
      token,
    });
  });

  it.each([
    `${otherAccount}/${attachmentId}.txt`, `${account}/../${attachmentId}.txt`,
    `${account}/${attachmentId}.bin`, `${account}/${attachmentId}%2ftest.txt`,
  ])("rejects a forged path without downloading it", async (path) => {
    const response = await chat(request("/api/chat", "POST", payload({
      attachment: { path, name: "file.txt", size: 1, type: "text/plain" },
    })));
    await expectError(response, 400, "INVALID_FILE");
    expect(fetchBackend).toHaveBeenCalledTimes(2);
  });

  it("rejects an owned path when the object does not exist", async () => {
    handleBackend = (url) => url.pathname.startsWith("/storage/v1/object/info/")
      ? Response.json({ message: "not found", statusCode: "404" }, { status: 404 })
      : undefined;
    const response = await chat(request("/api/chat", "POST", payload({
      attachment: { path: storedPath, name: "file.txt", size: 1, type: "text/plain" },
    })));
    await expectError(response, 400, "INVALID_FILE");
  });

  it.each([
    { agent: "proposal", extension: "pdf", bytes: new TextEncoder().encode("%PDF-1.7\nfixture"), meta: 16 },
    { agent: "law", extension: "txt", bytes: new Uint8Array([0, 1, 2]), meta: 3 },
    { agent: "law", extension: "md", bytes: new Uint8Array([65, 66]), meta: 2, claimed: 1 },
  ])("rejects invalid stored $extension bytes or a false size", async ({ agent, extension, bytes, meta, claimed }) => {
    handleBackend = (url) => {
      if (url.pathname.startsWith("/storage/v1/object/info/")) return Response.json({ size: meta });
      if (url.pathname.startsWith("/storage/v1/object/chat-attachments/")) return new Response(bytes);
    };
    const path = `${account}/${attachmentId}.${extension}`;
    const response = await chat(request("/api/chat", "POST", payload({
      agent, attachment: { path, name: `file.${extension}`, size: claimed ?? meta, type: "" },
    })));
    await expectError(response, 400, "INVALID_FILE");
    expect(fetchBackend.mock.calls.some(([url]) => String(url).includes("/rpc/start_chat_turn"))).toBe(false);
  });

  it.each([
    { agent: "law", extension: "txt", bytes: new TextEncoder().encode("fixture"), mime: "text/plain" },
    { agent: "law", extension: "md", bytes: new Uint8Array([0x81, 0x41, 0xc7, 0xd1]), mime: "text/markdown" },
    { agent: "proposal", extension: "pdf", bytes: pdfFixture(), mime: "application/pdf" },
  ])("starts a turn with validated $extension bytes and canonical metadata", async ({ agent, extension, bytes, mime }) => {
    const path = `${account}/${attachmentId}.${extension}`;
    const name = `file.${extension}`;
    const size = bytes.length;
    handleBackend = (url, init) => {
      if (url.pathname.startsWith("/storage/v1/object/info/")) return Response.json({ size });
      if (url.pathname.startsWith("/storage/v1/object/chat-attachments/")) return new Response(bytes);
      if (url.pathname === "/rest/v1/rpc/start_chat_turn") {
        expect(JSON.parse(String(init.body))).toEqual({
          p_user_id: account, p_session_id: null, p_agent: agent, p_content: "fixture",
          p_attachment: { path, name, size, type: mime }, p_client_request_id: clientRequestId,
        });
        return Response.json({ session_id: sessionId, run_id: runId, turn_count: 1 });
      }
    };
    const response = await chat(request("/api/chat", "POST", payload({
      agent, attachment: { path, name, size, type: "" },
    })));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ sessionId, runId, turnCount: 1 });
  });
});
