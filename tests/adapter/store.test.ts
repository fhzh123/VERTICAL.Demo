import { afterEach, describe, expect, it, vi } from "vitest";
import { Store, type Run } from "../../adapter/store";

const user = "11111111-1111-4111-8111-111111111111";
const run: Run = { id: "run", session_id: "ses", user_id: user, user_message_id: "m3", created_at: "" };
const path = `${user}/22222222-2222-4222-8222-222222222222.pdf`;

function stub(agent: string, attachment: unknown, file: Response = new Response("%PDF")) {
  const calls: { url: string; body: unknown }[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (url.includes("/storage/")) return file;
    if (url.includes("chat_sessions")) return json({ agent });
    if (url.includes("chat_messages")) {
      return json([
        { id: "m1", role: "user", content: "앞 질문", attachment: null },
        { id: "m2", role: "assistant", content: "앞 답", attachment: null },
        { id: "m3", role: "user", content: "이번 질문", attachment },
      ]);
    }
    if (url.includes("claim_next_run")) return json([run]);
    if (url.includes("/rpc/")) return json(true);
    return new Response(null, { status: 201 });
  });
  return calls;
}
const store = () => new Store("http://db.test", "sb_secret_test", "w1");

afterEach(() => vi.unstubAllGlobals());

describe("어댑터의 Supabase 요청", () => {
  it("DB 함수의 인자 이름을 맞춰 부른다", async () => {
    const calls = stub("proposal", null);
    await store().advertise();
    expect(await store().claim()).toEqual(run);
    await store().heartbeat(run, "writing");
    await store().complete(run, "답");
    await store().fail(run, "AGENT_ERROR");
    const own = { p_run_id: "run", p_worker_id: "w1" };
    expect(calls.map((c) => c.body)).toEqual([
      { worker_id: "w1", last_seen_at: "now" },
      { p_worker_id: "w1" },
      { ...own, p_stage: "writing" },
      { ...own, p_content: "답" },
      { ...own, p_error_code: "AGENT_ERROR" },
    ]);
  });

  it("제안서에는 앞 대화와 파일을 붙인다", async () => {
    stub("proposal", { path, name: "제안\u00a0요청서.pdf", size: 4 });
    const payload = await store().payload(run);
    expect(payload.pipeline).toBe("proposal");
    expect(payload.query).toContain("앞 답");
    expect(payload.attachment).toEqual({ name: "제안 요청서.pdf", content_base64: "JVBERg==" });
  });

  it("법률에는 앞 대화를 붙이지 않는다", async () => {
    stub("law", null);
    expect(await store().payload(run)).toEqual({ query: "이번 질문", pipeline: "legal_ontology" });
  });

  it.each([
    ["다른 사람의 파일", { path: path.replace("1111", "9999"), name: "a.pdf", size: 4 }],
    ["크기가 다른 파일", { path, name: "a.pdf", size: 5 }],
  ])("%s은 보내지 않는다", async (_, attachment) => {
    stub("proposal", attachment);
    await expect(store().payload(run)).rejects.toMatchObject({ code: "INVALID_FILE" });
  });

  it("없는 파일은 INVALID_FILE로 본다", async () => {
    stub("proposal", { path, name: "a.pdf", size: 4 }, new Response('{"statusCode":"404","error":"not_found","message":"x"}', { status: 400 }));
    await expect(store().payload(run)).rejects.toMatchObject({ code: "INVALID_FILE" });
  });
});
