import type { RunStage } from "../lib/api-types";
import { AgentFailure, RateLimited, type AgentApi, type AgentQuery, type FailureCode } from "./agent-api";
import { StoreError, type Run, type Store } from "./store";

export const TIMING = {
  status: 15_000,
  heartbeat: 3_000, // 사용자가 멈춘 것도 이 간격으로 압니다.
  poll: 1_000,
  rateLimit: 2_000,
  queue: 5 * 60_000,
  run: 9.5 * 60_000, // DB가 10분에 만료시키기 전에 스스로 끝냅니다.
};

type Api = Pick<AgentApi, "ready" | "query">;
type Jobs = Pick<Store, "advertise" | "claim" | "heartbeat" | "complete" | "fail" | "payload">;
/** 질문, 답, 파일 이름은 넘기지 않습니다. */
type Log = (message: string) => void;

const errorName = (error: unknown) => (error instanceof StoreError ? error.message : error instanceof Error ? error.name : "unknown");

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

export class Worker {
  private available = new Set<string>();

  constructor(
    private readonly jobs: Jobs,
    private readonly api: Api,
    private readonly concurrency: number,
    private readonly log: Log = console.log,
    private readonly timing = TIMING,
  ) {}

  /** stop이 오면 새 작업을 받지 않고, 하던 작업을 마치고 끝냅니다. */
  async run(stop: AbortSignal): Promise<void> {
    await Promise.all([this.advertise(stop), ...Array.from({ length: this.concurrency }, () => this.take(stop))]);
  }

  private async advertise(stop: AbortSignal) {
    let last = "";
    while (!stop.aborted) {
      let state: string;
      try {
        this.available = await this.api.ready();
        if (this.available.size > 0) await this.jobs.advertise();
        state = this.available.size > 0 ? `연결됨: ${[...this.available].join(", ")}` : "쓸 수 있는 에이전트가 없습니다";
      } catch (error) {
        this.available = new Set();
        state = `연결 확인 실패: ${errorName(error)}`;
      }
      if (state !== last) this.log(state);
      last = state;
      await pause(this.timing.status, stop);
    }
  }

  private async take(stop: AbortSignal) {
    while (!stop.aborted) {
      let run: Run | null = null;
      if (this.available.size > 0) {
        try {
          run = await this.jobs.claim();
        } catch (error) {
          this.log(`작업 가져오기 실패: ${errorName(error)}`);
        }
      }
      if (run) await this.handle(run);
      else await pause(this.timing.poll, stop);
    }
  }

  async handle(run: Run): Promise<void> {
    const started = Date.now();
    const lost = new AbortController();
    const expired = AbortSignal.timeout(this.timing.run);
    const signal = AbortSignal.any([lost.signal, expired]);
    let stage: RunStage | null = null;

    const beat = async () => {
      while (!signal.aborted) {
        try {
          if (await this.jobs.heartbeat(run, stage)) lost.abort();
        } catch {
          // 통신 오류는 다음 차례에 다시 보냅니다. DB는 2분까지 기다립니다.
        }
        await pause(this.timing.heartbeat, signal);
      }
    };
    const beating = beat();

    let code: FailureCode | null = null;
    try {
      const payload = await this.jobs.payload(run);
      if (!this.available.has(payload.pipeline)) throw new AgentFailure("AGENT_OFFLINE");
      const answer = await this.ask(payload, signal, started, (next) => (stage = next));
      // 답을 저장하는 동안에도 생존 신호를 이어 갑니다.
      await this.jobs.complete(run, answer);
    } catch (error) {
      if (lost.signal.aborted) code = null;
      else if (expired.aborted) code = "RUN_TIMEOUT";
      else if (error instanceof AgentFailure) code = error.code;
      else if (error instanceof RateLimited) code = "RUN_TIMEOUT";
      else if (error instanceof TypeError) code = "AGENT_OFFLINE"; // fetch의 연결 실패
      else code = "AGENT_ERROR";
      if (code) {
        this.log(`실패 run=${run.id} code=${code} error=${errorName(error)}`);
        await this.jobs.fail(run, code).catch((e) => this.log(`실패 저장 오류 run=${run.id} error=${errorName(e)}`));
      }
    } finally {
      lost.abort();
      await beating;
    }
    if (!code) this.log(`끝남 run=${run.id} ${Math.round((Date.now() - started) / 1000)}초`);
  }

  private async ask(payload: AgentQuery, signal: AbortSignal, started: number, onStage: (stage: RunStage) => void) {
    for (;;) {
      signal.throwIfAborted();
      try {
        return await this.api.query(payload, signal, onStage);
      } catch (error) {
        if (!(error instanceof RateLimited) || Date.now() - started > this.timing.queue) throw error;
        await pause(this.timing.rateLimit, signal);
      }
    }
  }
}
