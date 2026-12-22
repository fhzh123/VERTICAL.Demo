"use client";

import { useEffect, useSyncExternalStore } from "react";
import { ApiError } from "./api-client";
import type { ChatAgent, SessionListResponse, SessionSummary } from "./api-types";
import { api, loginGeneration } from "./login-session";

export type Theme = "light" | "dark" | "system";
export type Settings = { theme: Theme; sidebarOpen: boolean };
export type Session = { id: string; agent: ChatAgent; title: string; turnCount: number; updatedAt: number };

/** loading: 아직 모름, guest: 로그인 안 함, ready: 목록을 받음, error: 목록을 받지 못함 */
export type SessionsState = { status: "loading" | "guest" | "ready" | "error"; sessions: Session[] };

type Listener = () => void;

const SETTINGS_KEY = "seldongi.settings.v1";
const DEFAULT_SETTINGS: Settings = { theme: "system", sidebarOpen: true };

let settings: Settings | null = null;
const settingsListeners = new Set<Listener>();

function writeStored(next: Settings) {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* 저장 공간이 없어도 화면은 계속 동작 */
  }
}

export function readSettings(): Settings {
  if (settings) return settings;
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  settings = DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    const stored = raw ? (JSON.parse(raw) as Partial<Settings> | null) : null;
    if (stored) {
      const { theme, sidebarOpen } = stored;
      settings = {
        theme: theme === "light" || theme === "dark" ? theme : "system",
        sidebarOpen: sidebarOpen !== false,
      };
      // v0.1이 같은 자리에 남긴 API 키와 모델을 지웁니다.
      if (Object.keys(stored).some((key) => !(key in DEFAULT_SETTINGS))) writeStored(settings);
    }
  } catch {
    /* 읽을 수 없으면 기본값을 씁니다 */
  }
  return settings;
}

export function updateSettings(patch: Partial<Settings>) {
  settings = { ...readSettings(), ...patch };
  writeStored(settings);
  settingsListeners.forEach((l) => l());
}

function subscribeSettings(listener: Listener) {
  settingsListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== SETTINGS_KEY) return;
    settings = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    settingsListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, readSettings, () => DEFAULT_SETTINGS);
}

const LOADING: SessionsState = { status: "loading", sessions: [] };
let sessionsState = LOADING;
let latestRequest = 0;
let pendingRequest = 0;
const sessionListeners = new Set<Listener>();

function setSessions(next: SessionsState) {
  sessionsState = next;
  sessionListeners.forEach((l) => l());
}

export function toSession(s: SessionSummary): Session {
  return { id: s.id, agent: s.agent, title: s.title, turnCount: s.turnCount, updatedAt: Date.parse(s.updatedAt) };
}

/** 로그인 직후, 질문을 보낸 뒤, 답변이 끝난 뒤에 부릅니다. 늦게 온 옛 응답은 버립니다. */
export async function refreshSessions() {
  const request = ++latestRequest;
  pendingRequest = request;
  const login = loginGeneration();
  try {
    const { sessions } = await api<SessionListResponse>("/api/sessions");
    if (request !== latestRequest) return;
    setSessions({ status: "ready", sessions: sessions.map(toSession).sort((a, b) => b.updatedAt - a.updatedAt) });
  } catch (err) {
    if (request !== latestRequest) return;
    if (err instanceof ApiError && err.status === 401) {
      // 기다리는 사이에 다시 로그인했으면 새 로그인으로 한 번 더 받습니다.
      if (login !== loginGeneration()) void refreshSessions();
      else clearSessions();
    }
    else if (sessionsState.status !== "ready") setSessions({ status: "error", sessions: [] });
  } finally {
    if (pendingRequest === request) pendingRequest = 0;
  }
}

/** 로그아웃했거나 로그인이 만료되면 앞 사용자의 목록을 화면에서 지웁니다. */
export function clearSessions() {
  latestRequest++;
  pendingRequest = 0;
  setSessions({ status: "guest", sessions: [] });
}

export async function deleteSession(id: string) {
  try {
    await api(`/api/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch (err) {
    // 다른 기기에서 이미 지운 세션이면 목록에서만 빼면 됩니다.
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
  setSessions({ ...sessionsState, sessions: sessionsState.sessions.filter((s) => s.id !== id) });
  await refreshSessions();
}

function subscribeSessions(listener: Listener) {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

/** 로그인 상태에 맞춰 목록을 받거나 비웁니다. 여러 화면에서 함께 써도 처음 한 번만 받습니다. */
export function useSessionsState(account: "loading" | "guest" | "user"): SessionsState {
  const state = useSyncExternalStore(subscribeSessions, () => sessionsState, () => LOADING);
  useEffect(() => {
    if (account === "guest" && sessionsState.status !== "guest") clearSessions();
    if (account === "user" && sessionsState.status !== "ready" && !pendingRequest) void refreshSessions();
  }, [account]);
  return state;
}
