"use client";

import { useSyncExternalStore } from "react";
import type { AgentId, ModelId } from "./agents";
import { DEFAULT_MODEL } from "./agents";
import type { ChatAttachment } from "./attachments";
import { deleteAttachments } from "./attachment-store";

export type ChatMessage = { role: "user" | "assistant"; content: string; error?: boolean; attachments?: ChatAttachment[] };

export type Session = {
  id: string;
  agent: AgentId;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
};

export type Theme = "light" | "dark" | "system";

export type Settings = {
  apiKey: string;
  model: ModelId;
  theme: Theme;
  sidebarOpen: boolean;
};

const SESSIONS_KEY = "seldongi.sessions.v1";
const SETTINGS_KEY = "seldongi.settings.v1";

const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  model: DEFAULT_MODEL,
  theme: "system",
  sidebarOpen: true,
};

type Listener = () => void;

function createStore<T>(key: string, fallback: T, merge?: (raw: unknown) => T) {
  let cache: T | null = null;
  const listeners = new Set<Listener>();

  const read = (): T => {
    if (cache !== null) return cache;
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem(key);
      cache = raw ? (merge ? merge(JSON.parse(raw)) : (JSON.parse(raw) as T)) : fallback;
    } catch {
      cache = fallback;
    }
    return cache;
  };

  const write = (next: T) => {
    cache = next;
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* 저장 공간이 없어도 화면은 계속 동작 */
    }
    listeners.forEach((l) => l());
  };

  const subscribe = (l: Listener) => {
    listeners.add(l);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) {
        cache = null;
        l();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(l);
      window.removeEventListener("storage", onStorage);
    };
  };

  return { read, write, subscribe, fallback };
}

const settingsStore = createStore<Settings>(SETTINGS_KEY, DEFAULT_SETTINGS, (raw) => ({
  ...DEFAULT_SETTINGS,
  ...(raw as Partial<Settings>),
}));

const sessionsStore = createStore<Session[]>(SESSIONS_KEY, []);

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.read, () => DEFAULT_SETTINGS);
}

export function updateSettings(patch: Partial<Settings>) {
  settingsStore.write({ ...settingsStore.read(), ...patch });
}

export function readSettings() {
  return settingsStore.read();
}

const EMPTY: Session[] = [];

export function useSessions(): Session[] {
  return useSyncExternalStore(sessionsStore.subscribe, sessionsStore.read, () => EMPTY);
}

export function getSession(id: string) {
  return sessionsStore.read().find((s) => s.id === id);
}

export function saveSession(session: Session) {
  const rest = sessionsStore.read().filter((s) => s.id !== session.id);
  sessionsStore.write([session, ...rest].sort((a, b) => b.updatedAt - a.updatedAt));
}

export function deleteSession(id: string) {
  sessionsStore.write(sessionsStore.read().filter((s) => s.id !== id));
  void deleteAttachments(id).catch(() => undefined);
}

export function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
}
