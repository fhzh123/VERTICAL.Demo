"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent, type AgentId } from "@/lib/agents";
import { ApiError, runErrorMessage } from "@/lib/api-client";
import type { Attachment, ChatMessage, ChatRequest, ChatResponse, RunStage, RunStatus, SessionDetailResponse } from "@/lib/api-types";
import { rejectReason } from "@/lib/attachments";
import { formatElapsed, MAX_SESSIONS, MAX_TURNS, progressLabel, safeLink } from "@/lib/chat-view";
import { api, loginGeneration, trackExpiry } from "@/lib/login-session";
import { isActive, watchRun } from "@/lib/run-watcher";
import { refreshSessions, useSessionsState } from "@/lib/store";
import { uploadAttachment } from "@/lib/upload";
import { useAuth } from "./auth-provider";
import { IconArrowUp, IconCorner, IconPaperclip, IconStop, IconX } from "./icons";
import { MascotAvatar } from "./mascot-avatar";

type Run = { id: string; status: RunStatus; stage: RunStage | null; errorCode: string | null };
type Conversation = { id: string; title: string; turnCount: number; messages: ChatMessage[]; run: Run | null };
type Draft = { file: File; uploaded?: Attachment };
type LoadResult = "done" | "failed" | "outdated";
type LoadState = "idle" | "loading" | "missing" | "error";
type Outgoing = { content: string; draft?: Draft | null; attachment?: Attachment; retryOf?: string };

const SESSION_LIMIT_TEXT = new ApiError("SESSION_LIMIT", 409).message;
const TURN_LIMIT_TEXT = new ApiError("TURN_LIMIT", 409).message;

const RELOAD_FIRST_MS = 1000;
const RELOAD_MAX_MS = 30_000;

const CSS = `
.chat .send{margin-left:auto}
.chat .thinking{padding-top:0}
.run-progress{display:flex;align-items:center;gap:10px;min-height:28px;color:var(--muted);font-size:14.5px}
.run-progress time{color:var(--faint);font-variant-numeric:tabular-nums}
.msg-actions{display:flex;margin:8px 0 0 -10px}
.msg-actions .btn{color:var(--muted);border-color:transparent}
.run-end{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.run-end p{margin:0}
.unanswered{margin:6px 4px 0;text-align:right;color:var(--faint);font-size:12.5px}
.chat .key-notice{flex-wrap:wrap}
.chat .dock-note{color:var(--muted)}
.chat .md{overflow-wrap:anywhere}
.chat .md table{overflow-wrap:normal}
.chat .md th{min-width:5em}
.chat .md td{min-width:7em}
`;

function errorText(err: unknown) {
  return err instanceof ApiError ? err.message : "요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
}

export default function Chat({ agentId }: { agentId: AgentId }) {
  const agent = getAgent(agentId)!;
  const router = useRouter();
  const params = useSearchParams();
  const paramSession = params.get("s");
  const paramPrompt = params.get("q");
  const { status: account, openLogin } = useAuth();
  const { sessions } = useSessionsState(account);

  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [loadState, setLoadState] = useState<LoadState>(paramSession ? "loading" : "idle");
  const [input, setInput] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<"idle" | "uploading" | "sending">("idle");
  const [stopping, setStopping] = useState(false);
  const [notice, setNotice] = useState("");

  const openIdRef = useRef<string | null>(null);
  const shownRef = useRef<string | null>(null);
  // 화면이 다른 대화로 바뀌면 번호가 올라가고, 앞 대화의 늦은 응답은 버려집니다.
  const viewRef = useRef(0);
  const loadSeqRef = useRef(0);
  const loadRef = useRef<(id: string, quiet?: boolean) => Promise<LoadResult>>(async () => "outdated");
  const syncSeqRef = useRef(0);
  const watcherRef = useRef<ReturnType<typeof watchRun> | null>(null);
  const uploadRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const accountRef = useRef(account);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stickRef = useRef(true);

  const leave = useCallback(() => {
    viewRef.current++;
    syncSeqRef.current++;
    openIdRef.current = null;
    watcherRef.current?.stop();
    watcherRef.current = null;
    uploadRef.current?.abort();
  }, []);

  /** 보고 있는 대화를 서버 값으로 맞춥니다. 실패하면 받을 때까지 간격을 늘려 가며 다시 조회합니다. */
  const sync = useCallback(async (id: string) => {
    const seq = ++syncSeqRef.current;
    for (let delay = RELOAD_FIRST_MS; ; delay = Math.min(delay * 2, RELOAD_MAX_MS)) {
      // 보내는 중에 받은 내용은 새 질문을 덮을 수 있어 다음 차례로 미룹니다.
      if (!busyRef.current && (await loadRef.current(id, true)) === "done") return;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (seq !== syncSeqRef.current) return;
    }
  }, []);

  const watch = useCallback(
    (sessionId: string, runId: string) => {
      const view = viewRef.current;
      syncSeqRef.current++;
      watcherRef.current?.stop();
      watcherRef.current = watchRun(runId, {
        onUpdate: ({ status, stage, errorCode, message }) => {
          if (view !== viewRef.current) return;
          setConversation((c) => {
            if (c?.run?.id !== runId) return c;
            const add = message && !c.messages.some((m) => m.id === message.id);
            return { ...c, run: { id: runId, status, stage, errorCode }, messages: add ? [...c.messages, message] : c.messages };
          });
          if (isActive(status)) return;
          setStopping(false);
          // 실패하면 질문 횟수가 돌아오므로 서버 값을 다시 받습니다.
          void sync(sessionId);
          void refreshSessions();
        },
        onStop: (err) => {
          if (view !== viewRef.current) return;
          setStopping(false);
          // 401이면 다시 로그인한 뒤 이어집니다.
          if (err.status !== 401) void loadRef.current(sessionId);
        },
      });
    },
    [sync],
  );

  const load = useCallback(
    async (id: string, quiet = false): Promise<LoadResult> => {
      const view = viewRef.current;
      const request = ++loadSeqRef.current;
      const outdated = () => view !== viewRef.current || request !== loadSeqRef.current;
      if (!quiet) setLoadState("loading");
      try {
        const { session, messages, latestRun } = await api<SessionDetailResponse>(`/api/sessions/${encodeURIComponent(id)}`);
        if (outdated()) return "outdated";
        if (session.agent !== agentId) {
          router.replace(`/agent/${session.agent}?s=${session.id}`);
          return "done";
        }
        openIdRef.current = session.id;
        setConversation({ id: session.id, title: session.title, turnCount: session.turnCount, messages, run: latestRun });
        setLoadState("idle");
        if (latestRun && isActive(latestRun.status)) watch(session.id, latestRun.id);
        return "done";
      } catch (err) {
        if (outdated()) return "outdated";
        const status = err instanceof ApiError ? err.status : 0;
        if (status === 401) setLoadState("idle");
        else if (!quiet) setLoadState(status === 404 ? "missing" : "error");
        // 401은 다시 로그인하면 불러오고, 404는 다시 물어도 같습니다.
        return status === 401 || status === 404 ? "done" : "failed";
      }
    },
    [agentId, router, watch],
  );
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // 주소의 대화가 바뀌면 그 대화를 불러옵니다. 방금 만든 대화면 그대로 둡니다.
  useEffect(() => {
    const shown = `${agentId}/${paramSession ?? ""}`;
    const moved = shownRef.current !== null && shownRef.current !== shown;
    shownRef.current = shown;
    if (paramSession && openIdRef.current === paramSession) return;
    leave();
    setConversation(null);
    // 쓰던 글과 파일이 다른 대화로 따라가지 않게 함께 비웁니다.
    if (moved) {
      setInput("");
      setDraft(null);
    }
    setNotice("");
    setStopping(false);
    if (paramSession) void load(paramSession);
    else setLoadState("idle");
  }, [paramSession, agentId, leave, load]);

  useEffect(() => leave, [leave]);

  // 만료된 뒤 다시 로그인하면 보던 대화를 이어 갑니다. 입력하던 글과 파일은 그대로 있습니다.
  useEffect(() => {
    const before = accountRef.current;
    accountRef.current = account;
    if (account !== "user" || before !== "guest" || !paramSession) return;
    if (openIdRef.current === paramSession) void sync(paramSession);
    else void load(paramSession);
  }, [account, paramSession, load, sync]);

  useEffect(() => {
    if (paramPrompt && !paramSession) {
      setInput(paramPrompt);
      textareaRef.current?.focus();
    }
  }, [paramPrompt, paramSession]);

  // 세션을 지워 자리가 나면 한도 안내를 거둡니다.
  useEffect(() => {
    if (sessions.length < MAX_SESSIONS) setNotice((n) => (n === SESSION_LIMIT_TEXT ? "" : n));
  }, [sessions.length]);

  // 입력창 높이 자동 조절
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [input]);

  // 스크롤: 사용자가 위로 올려 읽는 중이면 따라 내려가지 않습니다.
  useEffect(() => {
    const scroller = document.getElementById("content");
    if (!scroller) return;
    const onScroll = () => {
      stickRef.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);

  const run = conversation?.run ?? null;
  const running = Boolean(run && isActive(run.status));
  const messages = conversation?.messages ?? [];

  useEffect(() => {
    const scroller = document.getElementById("content");
    if (stickRef.current) scroller?.scrollTo({ top: scroller.scrollHeight });
  }, [messages.length, run?.status]);

  const turnsUsedUp = (conversation?.turnCount ?? 0) >= MAX_TURNS;
  const locked = turnsUsedUp && !running;
  const guest = account === "guest";
  const canSend = Boolean(input.trim()) && phase === "idle" && !turnsUsedUp && loadState === "idle";

  const pickFiles = (files: FileList) => {
    if (!files.length || !agent.attachment || busyRef.current || turnsUsedUp) return;
    if (guest) return openLogin();
    const reason = rejectReason(agent.attachment, Array.from(files));
    setNotice(reason ?? "");
    if (!reason) setDraft({ file: files[0] });
  };

  const submit = async ({ content, draft: outgoingDraft, attachment, retryOf }: Outgoing) => {
    if (agentId === "finance" || busyRef.current || running || turnsUsedUp || loadState !== "idle") return;
    if (guest) return openLogin();

    const view = viewRef.current;
    const login = loginGeneration();
    const sessionId = openIdRef.current ?? undefined;
    const file = outgoingDraft?.file;
    // 응답을 못 받고 다시 보내도 질문이 두 번 저장되지 않게 같은 요청에는 같은 번호를 씁니다.
    const key = JSON.stringify([agentId, sessionId, content, file && [file.name, file.size, file.lastModified], retryOf]);
    if (requestRef.current?.key !== key) requestRef.current = { key, id: crypto.randomUUID() };

    busyRef.current = true;
    // 보내는 사이에 도착한 옛 대화 내용이 새 질문을 덮지 않게 합니다.
    loadSeqRef.current++;
    setNotice("");
    try {
      let sent = attachment ?? outgoingDraft?.uploaded;
      if (!sent && file) {
        const controller = new AbortController();
        uploadRef.current = controller;
        setPhase("uploading");
        sent = await trackExpiry(() => uploadAttachment(agentId, file, controller.signal));
        if (controller.signal.aborted) return;
        const uploaded = sent;
        setDraft((d) => (d?.file === file ? { file, uploaded } : d));
      }
      setPhase("sending");
      const body: ChatRequest = { agent: agentId, content, clientRequestId: requestRef.current.id };
      if (sessionId) body.sessionId = sessionId;
      if (sent) body.attachment = sent;
      const accepted = await api<ChatResponse>("/api/chat", { method: "POST", body });

      requestRef.current = null;
      if (!retryOf) {
        setInput((current) => (current.trim() === content ? "" : current));
        setDraft((d) => (d?.file === file ? null : d));
      }
      void refreshSessions();
      if (view !== viewRef.current) return;

      stickRef.current = true;
      openIdRef.current = accepted.sessionId;
      const question: ChatMessage = {
        id: `sent-${accepted.runId}`,
        role: "user",
        content,
        attachment: sent ?? null,
        createdAt: new Date().toISOString(),
      };
      setConversation((c) => ({
        id: accepted.sessionId,
        title: c?.title ?? content.replace(/\s+/g, " ").slice(0, 40),
        turnCount: accepted.turnCount,
        messages: [...(c?.messages ?? []), question],
        run: { id: accepted.runId, status: "queued", stage: null, errorCode: null },
      }));
      // router.replace는 늦게 반영돼서, 보내자마자 새로고침하면 대화를 잃습니다.
      if (!sessionId) window.history.replaceState(null, "", `/agent/${agentId}?s=${accepted.sessionId}`);
      watch(accepted.sessionId, accepted.runId);
    } catch (err) {
      if (uploadRef.current?.signal.aborted) return;
      if (err instanceof ApiError) {
        // 만료되면 로그인 창이 뜨므로 문구는 생략합니다. 이미 다시 로그인했으면 보내지 못했다고 알립니다.
        if (err.code === "UNAUTHENTICATED" && login === loginGeneration()) return;
        // 올려 둔 파일을 서버가 찾지 못한 경우일 수 있어 다음에는 새로 올립니다.
        if (err.code === "INVALID_FILE") setDraft((d) => d && { file: d.file });
        if (err.code === "SESSION_LIMIT") void refreshSessions();
      }
      if (view === viewRef.current) setNotice(errorText(err));
    } finally {
      uploadRef.current = null;
      busyRef.current = false;
      setPhase("idle");
    }
  };

  const sendInput = () => {
    if (canSend) void submit({ content: input.trim(), draft });
  };

  const stopRun = async () => {
    if (phase === "uploading") {
      uploadRef.current?.abort();
      return;
    }
    if (!run || stopping) return;
    const view = viewRef.current;
    setStopping(true);
    setNotice("");
    try {
      await api(`/api/runs/${encodeURIComponent(run.id)}/cancel`, { method: "POST" });
      await watcherRef.current?.check();
    } catch (err) {
      if (view !== viewRef.current) return;
      if (!(err instanceof ApiError && err.status === 401)) setNotice(errorText(err));
    } finally {
      if (view === viewRef.current) setStopping(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendInput();
    }
  };

  const lastQuestion = messages.findLast((m) => m.role === "user");
  const sessionsFull = !conversation && sessions.length >= MAX_SESSIONS;

  const composer = (
    <>
      {locked ? (
        <div className="key-notice" role="note">
          <span>{TURN_LIMIT_TEXT}</span>
          <Link href={`/agent/${agentId}`} className="btn sm">
            새 대화
          </Link>
        </div>
      ) : (
        sessionsFull && notice !== SESSION_LIMIT_TEXT && (
          <div className="key-notice" role="note">
            <span>{SESSION_LIMIT_TEXT}</span>
          </div>
        )
      )}
      <form
        className="composer"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files.length) {
            e.preventDefault();
            pickFiles(e.dataTransfer.files);
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          sendInput();
        }}
      >
        <input
          type="file"
          ref={fileInputRef}
          hidden
          onChange={(e) => {
            if (e.currentTarget.files) pickFiles(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
        />
        {draft && (
          <ul className="attached-files" aria-label="보낼 첨부 파일">
            <li title={draft.file.name}>
              <IconPaperclip size={15} />
              <span>{draft.file.name}</span>
              <button
                type="button"
                disabled={phase !== "idle"}
                aria-label={`${draft.file.name} 첨부 제거`}
                onClick={() => {
                  setDraft(null);
                  setNotice("");
                }}
              >
                <IconX size={14} />
              </button>
            </li>
          </ul>
        )}
        {draft && !input.trim() && phase === "idle" && (
          <p className="attachment-status" role="status">
            파일과 함께 보낼 요청을 적어 주세요.
          </p>
        )}
        {phase === "uploading" && (
          <p className="attachment-status" role="status">
            파일을 올리는 중
          </p>
        )}
        {notice && (
          <p className="attachment-error" role="alert">
            {notice}
          </p>
        )}
        <label htmlFor="prompt" className="sr-only">
          {agent.name}에게 보낼 메시지
        </label>
        <textarea
          id="prompt"
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={agent.placeholder}
          disabled={locked}
          rows={2}
          autoFocus
        />
        <div className="composer-bar">
          {agent.attachment && (
            <button
              type="button"
              className="attach-button"
              disabled={phase !== "idle" || turnsUsedUp}
              onClick={() => fileInputRef.current?.click()}
              aria-label="파일 첨부"
              title={agent.attachment.label}
            >
              <IconPaperclip size={18} />
            </button>
          )}
          {running || phase === "uploading" ? (
            <button type="button" className="send stop" onClick={() => void stopRun()} disabled={stopping} aria-label={running ? "답변 멈추기" : "올리기 취소"}>
              <IconStop />
            </button>
          ) : (
            <button type="submit" className="send" disabled={!canSend} aria-label="보내기">
              <IconArrowUp size={18} />
            </button>
          )}
        </div>
      </form>
      {conversation && !locked && <p className="dock-note">이 대화에서 {MAX_TURNS - conversation.turnCount}번 더 질문할 수 있어요.</p>}
      {agent.notice && <p className="dock-note">{agent.notice}</p>}
    </>
  );

  let body: React.ReactNode;
  if (loadState === "loading") {
    body = (
      <div className="thread" role="status">
        <div className="run-progress">
          <Dots />
          대화를 불러오는 중
        </div>
      </div>
    );
  } else if (loadState === "missing" || loadState === "error") {
    body = (
      <section className="chat-empty">
        <h1>{loadState === "missing" ? "대화를 찾을 수 없습니다" : "대화를 불러오지 못했습니다"}</h1>
        {loadState === "missing" ? (
          <Link href={`/agent/${agentId}`} className="btn">
            새 대화 시작하기
          </Link>
        ) : (
          <button type="button" className="btn" onClick={() => (guest ? openLogin() : paramSession && void load(paramSession))}>
            다시 불러오기
          </button>
        )}
      </section>
    );
  } else if (!conversation) {
    body = (
      <section className="chat-empty" aria-label="새 대화">
        <h1>
          <MascotAvatar agentId={agent.id} size={44} />
          {agent.greeting}
        </h1>
        {composer}
        <div className="examples" aria-label="질문 예시">
          {agent.examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setInput(ex);
                textareaRef.current?.focus();
              }}
            >
              <IconCorner />
              {ex}
            </button>
          ))}
        </div>
      </section>
    );
  } else {
    body = (
      <>
        <div className="thread" aria-live="polite">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <Question key={m.id} message={m} unanswered={messages[i + 1]?.role === "user"} />
            ) : (
              <div key={m.id} className="msg assistant">
                <MascotAvatar agentId={agent.id} />
                <Answer content={m.content} />
              </div>
            ),
          )}
          {run && run.status !== "succeeded" && lastQuestion && (
            <div className={`msg assistant${run.status === "failed" ? " error" : ""}`}>
              <MascotAvatar agentId={agent.id} />
              {running ? (
                <div className="run-progress">
                  <Dots />
                  <span>{stopping ? "답변을 멈추는 중" : progressLabel(run.status, run.stage)}</span>
                  <Elapsed since={lastQuestion.createdAt} />
                </div>
              ) : (
                <div className="md run-end">
                  <p>{run.status === "failed" ? `${runErrorMessage(run.errorCode)} 질문 횟수는 돌려드렸어요.` : "답변을 멈췄습니다."}</p>
                  {!turnsUsedUp && (
                    <button
                      type="button"
                      className="btn quiet sm"
                      disabled={phase !== "idle"}
                      onClick={() =>
                        void submit({ content: lastQuestion.content, attachment: lastQuestion.attachment ?? undefined, retryOf: run.id })
                      }
                    >
                      다시 보내기
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="dock">
          <div className="dock-inner">{composer}</div>
        </div>
      </>
    );
  }

  return (
    <div className="chat">
      <style href="chat" precedence="default">
        {CSS}
      </style>
      <div className="chat-head">
        <span className="agent-chip">
          <MascotAvatar agentId={agent.id} />
          {agent.name}
        </span>
        {conversation && <span className="title">{conversation.title}</span>}
      </div>
      {body}
    </div>
  );
}

function Dots() {
  return (
    <span className="thinking" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time role="timer" aria-label="경과 시간">
      {formatElapsed(now - Date.parse(since))}
    </time>
  );
}

function Question({ message, unanswered }: { message: ChatMessage; unanswered: boolean }) {
  return (
    <div className="msg">
      <div className="msg user" style={{ margin: 0 }}>
        <div className="bubble">
          {message.attachment && (
            <ul className="attached-files" aria-label="첨부 파일">
              <li title={message.attachment.name}>
                <IconPaperclip size={15} />
                <span>{message.attachment.name}</span>
              </li>
            </ul>
          )}
          {message.content}
        </div>
      </div>
      {unanswered && <p className="unanswered">답변을 받지 못한 질문입니다.</p>}
    </div>
  );
}

function Answer({ content }: { content: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState<"" | "done" | "failed">("");

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await copyAnswer(content, ref.current?.innerHTML ?? "");
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <div style={{ minWidth: 0 }}>
      <div className="md" ref={ref}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          urlTransform={safeLink}
          components={{
            a: ({ href, children }) =>
              href ? (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              ),
            // 답변에 적힌 외부 이미지는 자동으로 불러오지 않습니다.
            img: ({ alt }) => <span>{alt}</span>,
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
      <div className="msg-actions">
        <button type="button" className="btn quiet sm" onClick={() => void copy()}>
          <span aria-live="polite">{copied === "done" ? "복사했습니다" : copied === "failed" ? "복사하지 못했습니다" : "복사"}</span>
        </button>
      </div>
    </div>
  );
}

/** 문서 편집기에 붙이면 표와 제목이 살아 있고, 일반 입력칸에는 Markdown이 들어갑니다. */
async function copyAnswer(markdown: string, html: string) {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([markdown], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return;
    } catch {
      /* 서식 복사를 막은 브라우저에서는 글자만 복사합니다 */
    }
  }
  await navigator.clipboard.writeText(markdown);
}
