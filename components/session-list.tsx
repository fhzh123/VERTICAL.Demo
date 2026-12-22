"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AGENTS } from "@/lib/agents";
import { deleteSession, refreshSessions, useSessionsState, type Session } from "@/lib/store";
import { ApiError } from "@/lib/api-client";
import { MAX_SESSIONS } from "@/lib/chat-view";
import { useAuth } from "./auth-provider";
import { IconTrash } from "./icons";
import { MascotAvatar } from "./mascot-avatar";

function groupSessions(sessions: Session[]) {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const week = startToday - 6 * 86400000;
  const groups: { label: string; items: Session[] }[] = [
    { label: "오늘", items: [] },
    { label: "지난 7일", items: [] },
    { label: "그 이전", items: [] },
  ];
  for (const s of sessions) {
    if (s.updatedAt >= startToday) groups[0].items.push(s);
    else if (s.updatedAt >= week) groups[1].items.push(s);
    else groups[2].items.push(s);
  }
  return groups.filter((g) => g.items.length > 0);
}

const CSS = `
.sb-row-wrap{position:relative}
.sb-row-wrap .sb-item{padding-right:40px}
.sb-row-wrap .del{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:28px;height:28px;display:grid;place-items:center;border-radius:6px;color:var(--faint);opacity:0}
.sb-row-wrap:hover .del,.sb-row-wrap .del:focus-visible{opacity:1}
.sb-row-wrap .del:hover{color:var(--danger);background:var(--hover)}
@media (hover:none){.sb-row-wrap .del{opacity:1}}
.sb-confirm{margin:2px 0;padding:10px;border-radius:9px;background:var(--hover);font-size:13.5px;line-height:1.5}
.sb-confirm p{margin:0 0 8px;overflow-wrap:anywhere}
.sb-confirm .bad{color:var(--danger)}
.sb-confirm div{display:flex;gap:6px}
`;

export default function SessionList() {
  const { status: account, sessionExpired } = useAuth();
  const { status, sessions } = useSessionsState(account);
  const params = useSearchParams();
  const router = useRouter();
  const current = params.get("s");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  if (status === "loading") return null;
  if (status === "error") {
    return (
      <div className="sb-empty">
        <p>세션을 불러오지 못했습니다.</p>
        <button type="button" className="btn quiet sm" onClick={() => void refreshSessions()}>
          다시 불러오기
        </button>
      </div>
    );
  }

  const ask = (id: string | null) => {
    setConfirming(id);
    setFailed(false);
  };

  const remove = async (s: Session) => {
    setDeleting(true);
    setFailed(false);
    try {
      await deleteSession(s.id);
      setConfirming(null);
      // 지우는 동안 다른 대화로 옮겼을 수 있어 지금 주소를 다시 봅니다.
      if (new URLSearchParams(window.location.search).get("s") === s.id) router.push(`/agent/${s.agent}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setConfirming(null);
        sessionExpired();
      } else {
        setFailed(true);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <style href="session-list" precedence="default">
        {CSS}
      </style>
      {status === "ready" && (
        <div className="sb-group">
          세션 {sessions.length}/{MAX_SESSIONS}
        </div>
      )}
      {sessions.length === 0 && <p className="sb-empty">대화를 시작하면 여기에 세션이 쌓입니다.</p>}
      {groupSessions(sessions).map((g) => (
        <div key={g.label}>
          <div className="sb-group">{g.label}</div>
          {g.items.map((s) => {
            const agent = AGENTS.find((a) => a.id === s.agent);
            if (confirming === s.id) {
              return (
                <div key={s.id} className="sb-confirm" role="group" aria-label="세션 삭제 확인">
                  <p>&ldquo;{s.title}&rdquo; 대화와 첨부 파일을 모두 삭제할까요? 되돌릴 수 없습니다.</p>
                  {failed && (
                    <p className="bad" role="alert">
                      삭제하지 못했습니다. 다시 시도해 주세요.
                    </p>
                  )}
                  <div>
                    <button type="button" className="btn sm" disabled={deleting} onClick={() => void remove(s)}>
                      {deleting ? "삭제하는 중" : "삭제"}
                    </button>
                    <button type="button" className="btn quiet sm" disabled={deleting} autoFocus onClick={() => ask(null)}>
                      취소
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <div key={s.id} className="sb-row-wrap">
                <Link
                  href={`/agent/${s.agent}?s=${s.id}`}
                  className="sb-item"
                  aria-current={current === s.id ? "page" : undefined}
                  title={`${agent?.name ?? ""}: ${s.title}`}
                >
                  {agent && <MascotAvatar agentId={agent.id} size={18} />}
                  <span className="t">{s.title}</span>
                </Link>
                <button type="button" className="del" disabled={deleting} aria-label={`"${s.title}" 세션 삭제`} onClick={() => ask(s.id)}>
                  <IconTrash />
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
