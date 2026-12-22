"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AGENTS } from "@/lib/agents";
import { deleteSession, useSessions, type Session } from "@/lib/store";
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

export default function SessionList() {
  const sessions = useSessions();
  const params = useSearchParams();
  const router = useRouter();
  const current = params.get("s");

  if (sessions.length === 0) {
    return <p className="sb-empty">대화를 시작하면 여기에 세션이 쌓입니다.</p>;
  }

  return (
    <>
      {groupSessions(sessions).map((g) => (
        <div key={g.label}>
          <div className="sb-group">{g.label}</div>
          {g.items.map((s) => {
            const agent = AGENTS.find((a) => a.id === s.agent);
            return (
              <Link
                key={s.id}
                href={`/agent/${s.agent}?s=${s.id}`}
                className="sb-item"
                aria-current={current === s.id ? "page" : undefined}
                title={`${agent?.name ?? ""}: ${s.title}`}
              >
                {agent && <MascotAvatar agentId={agent.id} size={18} />}
                <span className="t">{s.title}</span>
                <button
                  className="del"
                  aria-label={`"${s.title}" 세션 삭제`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    deleteSession(s.id);
                    if (current === s.id) router.push(`/agent/${s.agent}`);
                  }}
                >
                  <IconTrash />
                </button>
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}
