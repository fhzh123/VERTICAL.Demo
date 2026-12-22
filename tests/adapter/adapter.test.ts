import { describe, expect, it, vi } from "vitest";
import { AgentFailure, RateLimited, readEvents, type AgentQuery } from "../../adapter/agent-api";
import { withHistory } from "../../adapter/prompt";
import { retry, StoreError, type Run } from "../../adapter/store";
import { TIMING, Worker } from "../../adapter/worker";

const run: Run = { id: "r", session_id: "s", user_id: "u", user_message_id: "m", created_at: "" };
const fast = { ...TIMING, heartbeat: 5, rateLimit: 5, poll: 5, status: 5 };

function setup(query: (p: AgentQuery, signal: AbortSignal) => Promise<string>, over: Record<string, unknown> = {}, timing = fast) {
  const jobs = {
    advertise: vi.fn(async () => {}),
    claim: vi.fn(async (): Promise<Run | null> => null),
    heartbeat: vi.fn(async () => false),
    complete: vi.fn(async () => true),
    fail: vi.fn(async () => true),
    payload: vi.fn(async (): Promise<AgentQuery> => ({ query: "비밀 질문", pipeline: "proposal" })),
    ...over,
  };
  const api = { ready: vi.fn(async () => new Set(["proposal"])), query: vi.fn(query) };
  const logs: string[] = [];
  const worker = new Worker(jobs, api, 1, (m) => logs.push(m), timing);
  const once = async () => {
    const stop = new AbortController();
    jobs.claim.mockImplementationOnce(async () => {
      stop.abort();
      return run;
    });
    await worker.run(stop.signal);
  };
  return { jobs, api, logs, once };
}

describe("웹 어댑터", () => {
  it("답을 저장하고 로그에 질문과 답을 남기지 않는다", async () => {
    const t = setup(async () => "비밀 답");
    await t.once();
    expect(t.jobs.complete).toHaveBeenCalledWith(run, "비밀 답");
    expect(t.jobs.fail).not.toHaveBeenCalled();
    expect(t.logs.join()).not.toContain("비밀");
  });

  it("실행 자리가 차면 기다렸다가 다시 보낸다", async () => {
    let n = 0;
    const t = setup(async () => {
      if (n++ < 2) throw new RateLimited();
      return "답";
    });
    await t.once();
    expect(t.api.query).toHaveBeenCalledTimes(3);
    expect(t.jobs.complete).toHaveBeenCalled();
  });

  it.each([
    [new AgentFailure("INVALID_FILE"), "INVALID_FILE"],
    [new TypeError("fetch failed"), "AGENT_OFFLINE"],
    [new Error("?"), "AGENT_ERROR"],
  ])("실패를 코드로 저장한다 (%s)", async (error, code) => {
    const t = setup(async () => {
      throw error;
    });
    await t.once();
    expect(t.jobs.fail).toHaveBeenCalledWith(run, code);
  });

  it("준비되지 않은 에이전트의 질문은 바로 끝낸다", async () => {
    const t = setup(async () => "답", { payload: vi.fn(async () => ({ query: "q", pipeline: "legal_ontology" })) });
    await t.once();
    expect(t.api.query).not.toHaveBeenCalled();
    expect(t.jobs.fail).toHaveBeenCalledWith(run, "AGENT_OFFLINE");
  });

  const hang = (_: AgentQuery, signal: AbortSignal) =>
    new Promise<string>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

  it("사용자가 멈추면 요청을 끊고 아무것도 저장하지 않는다", async () => {
    let beats = 0;
    const t = setup(hang, { heartbeat: vi.fn(async () => ++beats > 2) });
    await t.once();
    expect(t.jobs.complete).not.toHaveBeenCalled();
    expect(t.jobs.fail).not.toHaveBeenCalled();
  });

  it("생존 신호의 통신 오류로는 답을 버리지 않는다", async () => {
    const t = setup(() => new Promise((r) => setTimeout(() => r("답"), 30)), {
      heartbeat: vi.fn(async () => {
        throw new StoreError(503);
      }),
    });
    await t.once();
    expect(t.jobs.complete).toHaveBeenCalled();
  });

  it("너무 오래 걸리면 시간 초과로 끝낸다", async () => {
    const t = setup(hang, {}, { ...fast, run: 30 });
    await t.once();
    expect(t.jobs.fail).toHaveBeenCalledWith(run, "RUN_TIMEOUT");
  });

  it("일시 오류만 다시 시도한다", async () => {
    const flaky = vi.fn().mockRejectedValueOnce(new StoreError(503)).mockResolvedValue("ok");
    expect(await retry(flaky, [1, 1])).toBe("ok");
    const denied = vi.fn().mockRejectedValue(new StoreError(403));
    await expect(retry(denied, [1, 1])).rejects.toThrow();
    expect(denied).toHaveBeenCalledTimes(1);
  });

  it("글자 중간에서 잘린 조각과 U+2028이 든 답을 읽는다", async () => {
    const bytes = new TextEncoder().encode(`event: final\r\ndata: {"a":"가\u2028나\u0085"}\r\n\r\n`);
    async function* body() {
      for (const byte of bytes) yield Uint8Array.of(byte);
    }
    const events = [];
    for await (const e of readEvents(body())) events.push(e);
    expect(events).toEqual([{ event: "final", data: { a: "가\u2028나\u0085" } }]);
  });

  it("답을 받은 앞 대화만 최근 것부터 붙인다", () => {
    expect(withHistory("새 질문", [{ role: "user", content: "실패한 질문" }])).toBe("새 질문");
    const rows = Array.from({ length: 9 }, (_, i) => [
      { role: "user" as const, content: `질문${i}` },
      { role: "assistant" as const, content: "답".repeat(5_000) },
    ]).flat();
    const text = withHistory("새 질문", rows);
    expect(text).toContain("질문8");
    expect(text).not.toContain("질문0");
    expect(text.endsWith("새 질문")).toBe(true);
    expect(text.length).toBeLessThan(13_000);
  });
});
