import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ChatAgent, RunStage } from "../lib/api-types";
import { AgentFailure, PIPELINE, type AgentQuery, type FailureCode } from "./agent-api";
import { withHistory, type HistoryRow } from "./prompt";

export type Run = { id: string; session_id: string; user_id: string; user_message_id: string; created_at: string };
type StoredFile = { path: string; name: string; size: number };

const MB = 1024 * 1024;
const FILE_RULE: Record<ChatAgent, { extensions: string[]; maxBytes: number }> = {
  proposal: { extensions: ["pdf"], maxBytes: 20 * MB },
  law: { extensions: ["md", "txt"], maxBytes: 5 * MB },
};
const FILE_PATH = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\.(pdf|md|txt)$/;
const RETRY_DELAYS = [500, 1_000, 2_000, 4_000, 8_000];

export class StoreError extends Error {
  constructor(readonly status: number) {
    super(`supabase ${status}`);
  }
  get temporary() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

/** 몇 번 보내도 결과가 같은 요청에만 씁니다. 다 만든 답을 일시 오류로 잃지 않게 합니다. */
export async function retry<T>(call: () => Promise<T>, delays = RETRY_DELAYS): Promise<T> {
  for (const delay of delays) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof StoreError) || !error.temporary) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return call();
}

type Result<T> = { data: T | null; error: unknown; status: number };

function unwrap<T>({ data, error, status }: Result<T>): T {
  if (error || data === null) throw new StoreError(status);
  return data;
}

export class Store {
  private readonly client: SupabaseClient;

  constructor(url: string, key: string, private readonly workerId: string) {
    this.client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(30_000) }) },
    });
  }

  async advertise(): Promise<void> {
    // "now"는 DB가 자기 시각으로 읽습니다. 이 컴퓨터의 시계가 틀려도 됩니다.
    const { error, status } = await this.client
      .from("worker_status")
      .upsert({ worker_id: this.workerId, last_seen_at: "now" });
    if (error) throw new StoreError(status);
  }

  async claim(): Promise<Run | null> {
    return unwrap<Run[]>(await this.client.rpc("claim_next_run", { p_worker_id: this.workerId }))[0] ?? null;
  }

  /** true면 취소됐거나 다른 곳으로 넘어간 작업입니다. */
  async heartbeat(run: Run, stage: RunStage | null): Promise<boolean> {
    return this.runRpc("heartbeat_run", run, { p_stage: stage });
  }

  async complete(run: Run, content: string): Promise<boolean> {
    return retry(() => this.runRpc("complete_run", run, { p_content: content }));
  }

  async fail(run: Run, code: FailureCode): Promise<boolean> {
    return retry(() => this.runRpc("fail_run", run, { p_error_code: code }));
  }

  private async runRpc(name: string, run: Run, params: Record<string, unknown>): Promise<boolean> {
    return unwrap<boolean>(await this.client.rpc(name, { p_run_id: run.id, p_worker_id: this.workerId, ...params }));
  }

  async payload(run: Run): Promise<AgentQuery> {
    const { agent } = await retry(async () =>
      unwrap<{ agent: ChatAgent }>(
        await this.client.from("chat_sessions").select("agent").eq("id", run.session_id).eq("user_id", run.user_id).single(),
      ),
    );
    const rows = await retry(async () =>
      unwrap<(HistoryRow & { id: string; attachment: StoredFile | null })[]>(
        await this.client
          .from("chat_messages")
          .select("id,role,content,attachment")
          .eq("session_id", run.session_id)
          .order("created_at", { ascending: true }),
      ),
    );
    const at = rows.findIndex((row) => row.id === run.user_message_id);
    if (at < 0) throw new AgentFailure("AGENT_ERROR");
    const { content, attachment } = rows[at];
    return {
      // 법률은 사건마다 따로 보므로 앞 대화를 붙이지 않습니다.
      query: agent === "law" ? content : withHistory(content, rows.slice(0, at)),
      pipeline: PIPELINE[agent],
      ...(attachment && { attachment: await retry(() => this.file(run, agent, attachment)) }),
    };
  }

  private async file(run: Run, agent: ChatAgent, file: StoredFile) {
    const rule = FILE_RULE[agent];
    const match = FILE_PATH.exec(file.path);
    if (!match || match[1] !== run.user_id || !rule.extensions.includes(match[2]) || file.size > rule.maxBytes) {
      throw new AgentFailure("INVALID_FILE");
    }
    const { data, error } = await this.client.storage.from("chat-attachments").download(file.path);
    if (error || !data) {
      const { status = 0, statusCode } = (error ?? {}) as { status?: number; statusCode?: string };
      if (status === 404 || String(statusCode) === "404") throw new AgentFailure("INVALID_FILE");
      throw new StoreError(status);
    }
    if (data.size !== file.size) throw new AgentFailure("INVALID_FILE");
    return {
      // 백엔드는 출력할 수 없는 글자와 경로 문자가 든 이름을 거절합니다.
      name: file.name.replace(/[\p{C}\p{Z}/\\]/gu, " "),
      content_base64: Buffer.from(await data.arrayBuffer()).toString("base64"),
    };
  }
}
