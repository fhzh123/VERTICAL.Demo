"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent, MODELS, type AgentId, type ModelId } from "@/lib/agents";
import {
  getSession,
  newId,
  readSettings,
  saveSession,
  updateSettings,
  useSettings,
  type ChatMessage,
  type Session,
} from "@/lib/store";
import { IconArrowUp, IconChevron, IconCorner, IconPaperclip, IconStop, IconX } from "./icons";
import { ATTACHMENT_ACCEPT, attachmentLimit, MAX_ATTACHMENTS, MAX_REQUEST_BYTES, prepareAttachment, type PreparedAttachment } from "@/lib/attachments";
import { readAttachments, writeAttachments } from "@/lib/attachment-store";
import { MascotAvatar } from "./mascot-avatar";

const ERROR_MARK = "[[error]]";

export default function Chat({ agentId }: { agentId: AgentId }) {
  const agent = getAgent(agentId)!;
  const router = useRouter();
  const params = useSearchParams();
  const paramSession = params.get("s");
  const paramPrompt = params.get("q");
  const settings = useSettings();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [title, setTitle] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [draftFiles, setDraftFiles] = useState<PreparedAttachment[]>([]);
  const [preparingFiles, setPreparingFiles] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const preparationRef = useRef<AbortController | null>(null);

  const sessionRef = useRef<Session | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);

  // 주소의 세션이 바뀌면 그 세션을 불러옵니다. 방금 만든 세션이면 그대로 둡니다.
  useEffect(() => {
    setHydrated(true);
    if (paramSession && sessionRef.current?.id === paramSession) return;
    abortRef.current?.abort();
    abortRef.current = null;
    preparationRef.current?.abort();
    preparationRef.current = null;
    setDraftFiles([]);
    setPreparingFiles(false);
    setAttachmentError("");
    const found = paramSession ? getSession(paramSession) : undefined;
    if (found && found.agent === agentId) {
      sessionRef.current = found;
      setMessages(found.messages);
      setTitle(found.title);
    } else {
      sessionRef.current = null;
      setMessages([]);
      setTitle("");
    }
    setStreaming(false);
  }, [paramSession, agentId]);

  useEffect(() => {
    if (paramPrompt && !paramSession) {
      setInput(paramPrompt);
      textareaRef.current?.focus();
    }
  }, [paramPrompt, paramSession]);

  useEffect(() => () => {
    abortRef.current?.abort();
    abortRef.current = null;
    preparationRef.current?.abort();
    preparationRef.current = null;
  }, []);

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

  useEffect(() => {
    if (stickRef.current) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const persist = useCallback((next: ChatMessage[]) => {
    const s = sessionRef.current;
    if (!s) return;
    const updated = { ...s, messages: next, updatedAt: Date.now() };
    sessionRef.current = updated;
    saveSession(updated);
  }, []);

  const attached = messages.flatMap((message) => message.attachments ?? []);
  const atFileLimit = attached.length + draftFiles.length >= MAX_ATTACHMENTS;

  async function addFiles(selected: FileList) {
    const files = Array.from(selected);
    if (!files.length || abortRef.current || preparationRef.current) return;
    setAttachmentError("");
    if (attached.length + draftFiles.length + files.length > MAX_ATTACHMENTS) {
      setAttachmentError("대화 하나에 파일을 최대 5개까지 첨부할 수 있습니다.");
      return;
    }

    const controller = new AbortController();
    preparationRef.current = controller;
    setPreparingFiles(true);
    try {
      const added: PreparedAttachment[] = [];
      for (const file of files) {
        try {
          added.push(await prepareAttachment(file, newId()));
        } catch (err) {
          throw new Error(`‘${file.name}’ 파일을 첨부할 수 없습니다. ${err instanceof Error ? err.message : "파일을 읽을 수 없습니다."}`);
        }
        if (controller.signal.aborted) return;
      }
      const next = [...draftFiles, ...added];
      const limit = attachmentLimit([...attached, ...next.map(({ info }) => info)]);
      if (limit) throw new Error(limit);
      setDraftFiles(next);
    } catch (err) {
      if (!controller.signal.aborted) setAttachmentError((err as Error).message);
    } finally {
      if (preparationRef.current === controller) {
        preparationRef.current = null;
        setPreparingFiles(false);
      }
    }
  }

  const send = useCallback(
    async (text: string) => {
      const content = text.trim() || (draftFiles.length ? "첨부 파일의 내용을 요약해 주세요." : "");
      if (!content || abortRef.current || preparationRef.current) return;
      const { apiKey, model } = readSettings();
      if (!apiKey) return;

      const now = Date.now();
      const session: Session = sessionRef.current ?? {
        id: newId(),
        agent: agentId,
        title: (text.trim() || draftFiles[0]?.info.name || content).replace(/\s+/g, " ").slice(0, 40),
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      const userMessage: ChatMessage = { role: "user", content };
      if (draftFiles.length) userMessage.attachments = draftFiles.map(({ info }) => info);
      const history: ChatMessage[] = [...messages.filter((m) => !m.error), userMessage];
      const expected = history.flatMap((message) => message.attachments ?? []);
      let reply: ChatMessage = { role: "assistant", content: "" };

      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      setAttachmentError("");
      let sent = false;

      try {
        const payload = JSON.stringify({
          agent: agentId,
          model,
          messages: history.map(({ role, content, attachments }) => ({ role, content, attachments })),
        });
        let body: string | FormData = payload;
        const headers: Record<string, string> = { "x-claude-key": apiKey };
        if (expected.length) {
          const limit = attachmentLimit(expected);
          if (limit) throw new Error(limit);
          if (new Blob([payload]).size + expected.reduce((sum, file) => sum + file.size, 0) > MAX_REQUEST_BYTES - 8_000) {
            throw new Error("대화와 첨부 파일이 너무 큽니다. 새 대화에서 필요한 파일을 첨부해 주세요.");
          }

          const previous = expected.length > draftFiles.length ? await readAttachments(session.id) : [];
          const files = new Map([...previous, ...draftFiles].map((file) => [file.info.id, file]));
          const form = new FormData();
          form.set("payload", payload);
          for (const item of expected) {
            const file = files.get(item.id);
            if (!file) throw new Error("이 브라우저에서 이전 첨부 파일을 찾을 수 없습니다. 새 대화에 다시 첨부해 주세요.");
            form.set("attachment-" + item.id, file.data, item.name);
          }
          body = form;
          if (draftFiles.length && !controller.signal.aborted) await writeAttachments(session.id, draftFiles);
        } else {
          headers["Content-Type"] = "application/json";
        }
        if (controller.signal.aborted) return;

        if (!sessionRef.current) {
          sessionRef.current = session;
          setTitle(session.title);
          router.replace(`/agent/${agentId}?s=${session.id}`, { scroll: false });
        }
        sent = true;
        setMessages([...history, reply]);
        persist(history);
        setInput("");
        setDraftFiles([]);
        stickRef.current = true;

        const res = await fetch("/api/chat", {
          method: "POST",
          headers,
          body,
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error ?? (res.status === 413
            ? "대화와 첨부 파일이 너무 큽니다. 새 대화에서 다시 보내 주세요."
            : `서버 오류 (${res.status})`));
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let acc = "";
        let lastSave = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done || abortRef.current !== controller) break;
          acc += decoder.decode(value, { stream: true });
          const errAt = acc.indexOf(ERROR_MARK);
          if (errAt >= 0) {
            const partial = acc.slice(0, errAt).trim();
            const msg = acc.slice(errAt + ERROR_MARK.length).trim();
            reply = partial
              ? { role: "assistant", content: `${partial}\n\n${msg}` }
              : { role: "assistant", content: msg, error: true };
          } else {
            reply = { role: "assistant", content: acc };
          }
          setMessages([...history, reply]);
          if (Date.now() - lastSave > 800) {
            persist([...history, reply]);
            lastSave = Date.now();
          }
        }
        if (!reply.content.trim()) reply = { role: "assistant", content: "빈 답변을 받았습니다. 다시 보내 주세요.", error: true };
      } catch (err) {
        if (!sent) {
          if (!controller.signal.aborted) setAttachmentError((err as Error).message || "첨부 파일을 준비하지 못했습니다.");
          return;
        }
        if ((err as Error).name === "AbortError") {
          reply = reply.content ? reply : { role: "assistant", content: "답변을 멈췄습니다.", error: true };
        } else {
          reply = { role: "assistant", content: (err as Error).message || "연결에 실패했습니다.", error: true };
        }
      } finally {
        if (abortRef.current === controller) {
          if (sent) {
            const final = [...history, reply];
            setMessages(final);
            persist(final.filter((m) => !m.error));
          }
          setStreaming(false);
          abortRef.current = null;
        }
      }
    },
    [agentId, draftFiles, messages, persist, router],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  const hasKey = hydrated && Boolean(settings.apiKey);
  const empty = messages.length === 0;

  const composer = (
    <form
      className="composer"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void send(input);
      }}
    >
      <input
        type="file"
        ref={fileInputRef}
        accept={ATTACHMENT_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          if (e.currentTarget.files) void addFiles(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      {draftFiles.length > 0 && (
        <ul className="attached-files" aria-label="보낼 첨부 파일">
          {draftFiles.map(({ info }) => (
            <li key={info.id} title={info.name}>
              <IconPaperclip size={15} />
              <span>{info.name}</span>
              <button
                type="button"
                disabled={streaming || preparingFiles}
                aria-label={info.name + " 첨부 제거"}
                onClick={() => {
                  setDraftFiles((files) => files.filter((file) => file.info.id !== info.id));
                  setAttachmentError("");
                }}
              >
                <IconX size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {preparingFiles && <p className="attachment-status" role="status">파일을 읽는 중…</p>}
      {attachmentError && <p className="attachment-error" role="alert">{attachmentError}</p>}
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
        rows={2}
        autoFocus
      />
      <div className="composer-bar">
        <button
          type="button"
          className="attach-button"
          disabled={streaming || preparingFiles || atFileLimit}
          onClick={() => fileInputRef.current?.click()}
          aria-label="파일 첨부"
          title="PDF, 이미지, DOCX, PPTX 첨부"
        >
          <IconPaperclip size={18} />
        </button>
        {draftFiles.length > 0 && <span className="attachment-notice">보내기를 누르면 파일 내용이 Claude로 전달됩니다.</span>}
        <ModelSelect value={settings.model} />
        {streaming ? (
          <button type="button" className="send stop" onClick={() => abortRef.current?.abort()} aria-label="답변 멈추기">
            <IconStop />
          </button>
        ) : (
          <button type="submit" className="send" disabled={(!input.trim() && !draftFiles.length) || !hasKey || preparingFiles} aria-label="보내기">
            <IconArrowUp size={18} />
          </button>
        )}
      </div>
    </form>
  );

  const keyNotice = hydrated && !settings.apiKey && (
    <div className="key-notice" role="note">
      <span>대화하려면 설정에서 Claude API 키를 먼저 넣어 주세요.</span>
      <Link href="/settings" className="btn sm">
        설정 열기
      </Link>
    </div>
  );

  return (
    <div className="chat">
      <div className="chat-head">
        <span className="agent-chip">
          <MascotAvatar agentId={agent.id} />
          {agent.name}
        </span>
        {title && <span className="title">{title}</span>}
      </div>

      {empty ? (
        <section className="chat-empty" aria-label="새 대화">
          <h1>
            <MascotAvatar agentId={agent.id} size={44} />
            {agent.greeting}
          </h1>
          {keyNotice}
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
      ) : (
        <>
          <div className="thread" aria-live="polite">
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="msg user">
                  <div className="bubble">
                    {m.attachments?.length ? (
                      <ul className="attached-files" aria-label="첨부 파일">
                        {m.attachments.map((file) => (
                          <li key={file.id} title={file.name}>
                            <IconPaperclip size={15} />
                            <span>{file.name}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {m.content}
                  </div>
                </div>
              ) : (
                <div key={i} className={`msg assistant${m.error ? " error" : ""}`}>
                  <MascotAvatar agentId={agent.id} />
                  <div className="md">
                    {m.content ? (
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                    ) : (
                      <span className="thinking" aria-label="답변 준비 중">
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                  </div>
                </div>
              ),
            )}
            <div ref={endRef} />
          </div>
          <div className="dock">
            <div className="dock-inner">
              {keyNotice}
              {composer}
              {!attached.length && <p className="dock-note">데모 1단계: 사내 자료 연동 전이라 Claude 기본 지식으로 답합니다.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ModelSelect({ value }: { value: ModelId }) {
  return (
    <label className="model-select">
      <span className="sr-only">모델</span>
      <select value={value} onChange={(e) => updateSettings({ model: e.target.value as ModelId })}>
        {MODELS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <IconChevron />
    </label>
  );
}
