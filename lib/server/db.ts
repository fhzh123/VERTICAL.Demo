import "server-only";
import { createClient } from "@supabase/supabase-js";
import type {
  Attachment, ChatAgent, ChatMessage, ChatResponse, RunResponse, RunStage, RunStatus,
  SessionDetailResponse, SessionSummary, UploadResponse,
} from "../api-types";
import { ownedFileExtension } from "./attachments";
import { ApiError, isApiErrorCode } from "./http";

const sessionFields = "id,agent,title,turn_count,updated_at";
const messageFields = "id,role,content,attachment,created_at";
const runFields = "id,status,stage,started_at,error_code,session_id,finished_at";
const activeRunStatuses = ["queued", "running"];

type SessionRow = {
  id: string; agent: ChatAgent; title: string; turn_count: number; updated_at: string;
};
type MessageRow = {
  id: string; role: ChatMessage["role"]; content: string; attachment: Attachment | null;
  created_at: string;
};
type RunRow = {
  id: string; status: RunStatus; stage: RunStage | null; started_at: string | null;
  error_code: string | null; session_id: string; finished_at: string | null;
};
type TurnRow = { session_id: string; run_id: string; turn_count: number };
type TurnInput = {
  agent: ChatAgent; sessionId: string | null; content: string; attachment: Attachment | null;
  clientRequestId: string;
};

function sessionSummary(row: SessionRow): SessionSummary {
  return {
    id: row.id, agent: row.agent, title: row.title, turnCount: row.turn_count, updatedAt: row.updated_at,
  };
}

function chatMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id, role: row.role, content: row.content, attachment: row.attachment,
    createdAt: row.created_at,
  };
}

function runResponse(row: RunRow): RunResponse {
  return { status: row.status, stage: row.stage, startedAt: row.started_at, errorCode: row.error_code };
}

function checkDatabaseError(error: { code: string; message: string } | null) {
  if (!error) return;
  if (error.code === "P0001" && isApiErrorCode(error.message)) throw new ApiError(error.message);
  throw new ApiError("AGENT_OFFLINE");
}

function missingObject(error: { status?: number | string; statusCode?: string }) {
  return [error.status, error.statusCode].some((status) => Number(status) === 404);
}

function serviceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export async function recordLoginAttempt(keys: {
  p_email_key: string; p_ip_key: string | null; p_pair_key: string | null;
}) {
  const { error } = await serviceClient().rpc("record_login_attempt", keys);
  if (!error) return;
  if (error.code === "P0001" && error.message === "TOO_MANY_ATTEMPTS") {
    throw new ApiError("TOO_MANY_ATTEMPTS");
  }
  throw new ApiError("AGENT_OFFLINE");
}

export async function clearLoginPair(key: string) {
  const { error } = await serviceClient().rpc("clear_login_pair", { p_pair_key: key });
  if (error) throw new ApiError("AGENT_OFFLINE");
}

export function databaseFor(userId: string) {
  const client = serviceClient();
  const attachments = client.storage.from("chat-attachments");

  function sessions() {
    return client.from("chat_sessions").select(sessionFields).eq("user_id", userId);
  }

  async function session(id: string) {
    const { data, error } = await sessions().eq("id", id).maybeSingle<SessionRow>();
    checkDatabaseError(error);
    if (!data) throw new ApiError("SESSION_NOT_FOUND");
    return data;
  }

  function messages() {
    return client.from("chat_messages").select(`${messageFields},chat_sessions!inner(user_id)`)
      .eq("chat_sessions.user_id", userId);
  }

  async function sessionMessages(id: string) {
    const pageSize = 100;
    const rows: MessageRow[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await messages().eq("session_id", id)
        .order("created_at").order("id").range(offset, offset + pageSize - 1).overrideTypes<MessageRow[]>();
      checkDatabaseError(error);
      rows.push(...(data ?? []));
      if (!data || data.length < pageSize) return rows;
    }
  }

  function runs() {
    return client.from("agent_runs").select(runFields).eq("user_id", userId);
  }

  async function expireRuns() {
    const { error } = await client.rpc("expire_stale_runs");
    checkDatabaseError(error);
  }

  async function cancelRun(id: string) {
    const { error } = await client.rpc("cancel_run", { p_run_id: id, p_user_id: userId });
    checkDatabaseError(error);
  }

  async function usedByOtherSession(path: string, id: string) {
    const { data, error } = await messages().neq("session_id", id)
      .contains("attachment", { path }).limit(1);
    checkDatabaseError(error);
    return Boolean(data?.length);
  }

  return {
    userId,
    async activeUser() {
      const { data, error } = await client.from("profiles").select("email,display_name")
        .eq("user_id", userId).eq("is_active", true).maybeSingle();
      checkDatabaseError(error);
      return data ? { email: data.email as string, displayName: data.display_name as string } : null;
    },
    async sessionCount() {
      const { count, error } = await client.from("chat_sessions").select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      checkDatabaseError(error);
      return count ?? 0;
    },
    async listSessions() {
      const { data, error } = await sessions().order("updated_at", { ascending: false })
        .order("id").overrideTypes<SessionRow[]>();
      checkDatabaseError(error);
      return (data ?? []).map(sessionSummary);
    },
    async sessionAgent(id: string) {
      return (await session(id)).agent;
    },
    async sessionDetail(id: string): Promise<SessionDetailResponse> {
      await expireRuns();
      const ownedSession = await session(id);
      const { data, error } = await runs().eq("session_id", id).order("created_at", { ascending: false })
        .order("id", { ascending: false }).limit(1).maybeSingle<RunRow>();
      checkDatabaseError(error);
      return {
        session: sessionSummary(ownedSession),
        messages: (await sessionMessages(id)).map(chatMessage),
        latestRun: data ? { id: data.id, ...runResponse(data) } : null,
      };
    },
    async deleteSession(id: string) {
      // A turn that arrives during deletion changes updated_at. Retry against
      // the new session state so its run and attachment are handled as well.
      for (let attempt = 0; attempt < 3; attempt++) {
        const ownedSession = await session(id);
        const { data: active, error: activeError } = await runs().eq("session_id", id)
          .in("status", activeRunStatuses).maybeSingle<RunRow>();
        checkDatabaseError(activeError);
        if (active) await cancelRun(active.id);

        const paths = new Set((await sessionMessages(id)).flatMap(({ attachment }) =>
          attachment && ownedFileExtension(attachment.path, userId) ? [attachment.path] : [],
        ));
        for (const path of paths) {
          if (await usedByOtherSession(path, id)) paths.delete(path);
        }
        if (paths.size) {
          // Keep the session row available for a retry if Storage is unavailable.
          const { error } = await attachments.remove([...paths]);
          if (error && !missingObject(error)) throw new ApiError("AGENT_OFFLINE");
        }

        const { data: deleted, error } = await client.from("chat_sessions").delete()
          .eq("user_id", userId).eq("id", id).eq("updated_at", ownedSession.updated_at).select("id");
        checkDatabaseError(error);
        if (deleted?.length) return;
      }
      throw new ApiError("RUN_IN_PROGRESS");
    },
    async previousTurn(clientRequestId: string): Promise<ChatResponse | null> {
      const { data, error } = await runs().eq("client_request_id", clientRequestId).maybeSingle<RunRow>();
      checkDatabaseError(error);
      if (!data) return null;
      const previous = await session(data.session_id);
      return { sessionId: previous.id, runId: data.id, turnCount: previous.turn_count };
    },
    async startTurn(input: TurnInput): Promise<ChatResponse> {
      const { data, error } = await client.rpc("start_chat_turn", {
        p_user_id: userId, p_session_id: input.sessionId, p_agent: input.agent,
        p_content: input.content, p_attachment: input.attachment, p_client_request_id: input.clientRequestId,
      }).single<TurnRow>();
      checkDatabaseError(error);
      if (!data) throw new ApiError("AGENT_OFFLINE");
      return { sessionId: data.session_id, runId: data.run_id, turnCount: data.turn_count };
    },
    async runStatus(id: string): Promise<RunResponse> {
      await expireRuns();
      const { data, error } = await runs().eq("id", id).maybeSingle<RunRow>();
      checkDatabaseError(error);
      if (!data) throw new ApiError("RUN_NOT_FOUND");

      const response = runResponse(data);
      if (data.status === "succeeded" && data.finished_at) {
        // complete_run sets the message and run timestamps to the same value.
        const { data: message, error: messageError } = await messages().eq("session_id", data.session_id)
          .eq("role", "assistant").eq("created_at", data.finished_at).maybeSingle<MessageRow>();
        checkDatabaseError(messageError);
        if (message) response.message = chatMessage(message);
      }
      return response;
    },
    cancelRun,
    async signUpload(path: string): Promise<UploadResponse> {
      if (!ownedFileExtension(path, userId)) throw new ApiError("INVALID_FILE");
      try {
        const { data, error } = await client.rpc("stale_chat_attachments", { p_user_id: userId });
        if (!error && Array.isArray(data)) {
          const stale = data.filter((candidate: unknown): candidate is string =>
            typeof candidate === "string" && Boolean(ownedFileExtension(candidate, userId)));
          if (stale.length) await attachments.remove(stale);
        }
      } catch {
        // Storage cleanup gets another chance at the next upload.
      }
      const { data, error } = await attachments.createSignedUploadUrl(path, { upsert: false });
      if (error) throw new ApiError("AGENT_OFFLINE");
      return data;
    },
    async downloadAttachment(path: string, expectedSize: number) {
      if (!ownedFileExtension(path, userId)) throw new ApiError("INVALID_FILE");
      const { data: info, error: infoError } = await attachments.info(path);
      if (infoError) throw new ApiError(missingObject(infoError) ? "INVALID_FILE" : "AGENT_OFFLINE");
      if (info.size !== expectedSize) throw new ApiError("INVALID_FILE", "첨부 파일 크기를 확인해 주세요.");

      const { data, error } = await attachments.download(path, {}, { cache: "no-store" }).asStream();
      if (error) throw new ApiError(missingObject(error) ? "INVALID_FILE" : "AGENT_OFFLINE");
      return data;
    },
  };
}
