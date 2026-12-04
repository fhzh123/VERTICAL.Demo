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
import { IconArrowUp, IconChevron, IconCorner, IconStop } from "./icons";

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

  useEffect(() => () => abortRef.current?.abort(), []);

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

  const send = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || streaming) return;
      const { apiKey, model } = readSettings();
      if (!apiKey) return;

      if (!sessionRef.current) {
        const now = Date.now();
        const s: Session = {
          id: newId(),
          agent: agentId,
          title: content.replace(/\s+/g, " ").slice(0, 40),
          createdAt: now,
          updatedAt: now,
          messages: [],
        };
        sessionRef.current = s;
        setTitle(s.title);
        router.replace(`/agent/${agentId}?s=${s.id}`, { scroll: false });
      }

      const history: ChatMessage[] = [...messages.filter((m) => !m.error), { role: "user", content }];
      let reply: ChatMessage = { role: "assistant", content: "" };
      setMessages([...history, reply]);
      persist(history);
      setInput("");
      setStreaming(true);
      stickRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-claude-key": apiKey },
          body: JSON.stringify({
            agent: agentId,
            model,
            messages: history.map(({ role, content }) => ({ role, content })),
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error ?? `서버 오류 (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let acc = "";
        let lastSave = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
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
        if ((err as Error).name === "AbortError") {
          reply = reply.content ? reply : { role: "assistant", content: "답변을 멈췄습니다.", error: true };
        } else {
          reply = { role: "assistant", content: (err as Error).message || "연결에 실패했습니다.", error: true };
        }
      } finally {
        const final = [...history, reply];
        setMessages(final);
        persist(final.filter((m) => !m.error));
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [agentId, messages, persist, router, streaming],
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
      onSubmit={(e) => {
        e.preventDefault();
        void send(input);
      }}
    >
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
        <ModelSelect value={settings.model} />
        {streaming ? (
          <button type="button" className="send stop" onClick={() => abortRef.current?.abort()} aria-label="답변 멈추기">
            <IconStop />
          </button>
        ) : (
          <button type="submit" className="send" disabled={!input.trim() || !hasKey} aria-label="보내기">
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
        <span className="agent-chip" data-agent={agent.id}>
          <span className="seal" data-agent={agent.id} aria-hidden>
            {agent.mark}
          </span>
          {agent.name}
        </span>
        {title && <span className="title">{title}</span>}
      </div>

      {empty ? (
        <section className="chat-empty" aria-label="새 대화">
          <h1>
            <span className="seal lg" data-agent={agent.id} aria-hidden>
              {agent.mark}
            </span>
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
                  <div className="bubble">{m.content}</div>
                </div>
              ) : (
                <div key={i} className={`msg assistant${m.error ? " error" : ""}`}>
                  <span className="seal" data-agent={agent.id} aria-hidden>
                    {agent.mark}
                  </span>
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
              <p className="dock-note">데모 1단계: 사내 자료 연동 전이라 Claude 기본 지식으로 답합니다.</p>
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
