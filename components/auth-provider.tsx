"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ApiErrorResponse, ApiUser, LoginRequest, LoginResponse, MeResponse } from "@/lib/api-types";
import { onLoginExpired, startLoginGeneration } from "@/lib/login-session";
import LoginDialog from "./login-dialog";

type Usage = { sessions: number; maxSessions: number };

type AuthState =
  | { status: "loading"; user: null; usage: null }
  | { status: "guest"; user: null; usage: null }
  | { status: "user"; user: ApiUser; usage: Usage | null };

type OpenLoginOptions = {
  /** 로그인에 성공하면 옮겨 갈 사이트 안 주소. 없으면 지금 화면에 머뭅니다. */
  next?: string;
  /** 창을 닫은 뒤 포커스를 돌려받을 요소. 없으면 지금 포커스된 요소. */
  trigger?: HTMLElement | null;
};

type Auth = AuthState & {
  openLogin: (options?: OpenLoginOptions) => void;
  closeLogin: () => void;
  /** 로그인한 사용자는 바로 이동하고, Guest는 로그인한 뒤 이동합니다. */
  goWithLogin: (next: string, trigger?: HTMLElement | null) => Promise<void>;
  /** 사용자와 사용량을 다시 가져옵니다. */
  refresh: () => Promise<AuthState>;
  /** 성공하면 첫 화면을 새로 엽니다. 실패하면 false. */
  logout: () => Promise<boolean>;
};

const LOADING: AuthState = { status: "loading", user: null, usage: null };
const GUEST: AuthState = { status: "guest", user: null, usage: null };

const LOGIN_FAILED = "이메일 또는 비밀번호가 맞지 않습니다.";
const LOGIN_TOO_MANY = "로그인 시도가 많습니다. 잠시 뒤 다시 시도해 주세요.";
const LOGIN_UNAVAILABLE = "지금은 로그인할 수 없습니다. 잠시 뒤 다시 시도해 주세요.";

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth는 AuthProvider 안에서만 쓸 수 있습니다.");
  return auth;
}

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<AuthState>(LOADING);
  const [loginOpen, setLoginOpen] = useState(false);

  const stateRef = useRef<AuthState>(LOADING);
  // 로그인보다 먼저 보낸 /api/me 응답이 늦게 와서 상태를 덮어쓰지 않게 합니다.
  const versionRef = useRef(0);
  const firstLoadRef = useRef<Promise<AuthState> | null>(null);
  const requestRef = useRef<{ next?: string } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const expiredEmailRef = useRef<string | null>(null);

  const apply = useCallback((next: AuthState) => {
    if (next.status === "user" && stateRef.current.status === "guest") startLoginGeneration();
    stateRef.current = next;
    setState(next);
  }, []);

  const refresh = useCallback(async () => {
    const version = ++versionRef.current;
    let next: AuthState | null = null;
    try {
      const res = await fetch("/api/me", { cache: "no-store" });
      if (res.ok) {
        const me = (await res.json()) as MeResponse;
        next = me.user ? { status: "user", user: me.user, usage: me.usage } : GUEST;
      }
    } catch {
      /* 연결이 끊긴 동안에는 알고 있던 상태를 유지 */
    }
    if (version === versionRef.current) {
      // 다른 탭에서 로그아웃하거나 계정을 바꾼 경우에도 앞사람의 대화를 남기지 않습니다.
      const previous = stateRef.current.user?.email;
      if (previous && next?.user && next.user.email !== previous) {
        window.location.assign("/");
        return stateRef.current;
      }
      if (previous && next?.status === "guest") expiredEmailRef.current = previous;
      if (next) apply(next);
      else if (stateRef.current.status === "loading") apply(GUEST);
    }
    return stateRef.current;
  }, [apply]);

  useEffect(() => {
    firstLoadRef.current ??= refresh();
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [refresh]);

  const openLogin = useCallback(({ next, trigger }: OpenLoginOptions = {}) => {
    // 이미 열려 있으면 처음 누른 버튼을 기억해 둡니다.
    if (!requestRef.current) triggerRef.current = trigger ?? (document.activeElement as HTMLElement | null);
    requestRef.current = { next };
    setLoginOpen(true);
  }, []);

  const closeLogin = useCallback(() => {
    requestRef.current = null;
    setLoginOpen(false);
  }, []);

  useEffect(() => {
    if (loginOpen || !triggerRef.current) return;
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger.isConnected && trigger !== document.body) trigger.focus();
    else document.getElementById("content")?.focus();
  }, [loginOpen]);

  const goWithLogin = useCallback(
    async (next: string, trigger?: HTMLElement | null) => {
      let current = stateRef.current;
      if (current.status === "loading" && firstLoadRef.current) current = await firstLoadRef.current;
      if (current.status === "user") router.push(next);
      else openLogin({ next, trigger });
    },
    [openLogin, router],
  );

  // 401이 오면 화면을 그대로 둔 채 로그인 창만 띄웁니다. 같은 만료에서 401이 여러 번 와도 처음 한 번만 처리해서
  // 이미 열린 로그인 요청을 바꾸거나, 사용자가 닫은 창을 다시 열지 않습니다.
  useEffect(
    () =>
      onLoginExpired(() => {
        if (stateRef.current.status === "guest") return;
        versionRef.current++;
        if (stateRef.current.user) expiredEmailRef.current = stateRef.current.user.email;
        apply(GUEST);
        if (!requestRef.current) openLogin();
      }),
    [apply, openLogin],
  );

  const login = useCallback(
    async (credentials: LoginRequest): Promise<string | null> => {
      const request = requestRef.current;
      let user: ApiUser;
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(credentials),
        });
        if (!res.ok) {
          const code = ((await res.json().catch(() => null)) as ApiErrorResponse | null)?.error?.code;
          if (res.status === 429 || code === "TOO_MANY_ATTEMPTS") return LOGIN_TOO_MANY;
          if (code === "UNAUTHENTICATED" || code === "INVALID_INPUT") return LOGIN_FAILED;
          return LOGIN_UNAVAILABLE;
        }
        user = ((await res.json()) as LoginResponse).user;
      } catch {
        return LOGIN_UNAVAILABLE;
      }

      const expiredEmail = expiredEmailRef.current;
      expiredEmailRef.current = null;
      if (expiredEmail && expiredEmail !== user.email) {
        // 만료된 사람과 다른 계정이면 앞사람의 대화가 남지 않게 화면을 새로 엽니다.
        window.location.assign("/");
        return null;
      }

      versionRef.current++;
      apply({ status: "user", user, usage: null });
      void refresh();
      // 기다리는 사이에 창을 닫았으면 로그인만 하고 이동하지 않습니다.
      if (request && requestRef.current === request) {
        closeLogin();
        if (request.next) router.push(request.next);
      }
      return null;
    },
    [apply, closeLogin, refresh, router],
  );

  const logout = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok && res.status !== 401) return false;
    } catch {
      return false;
    }
    // 메모리에 남은 대화까지 지우려고 화면을 새로 엽니다.
    window.location.assign("/");
    return true;
  }, []);

  const auth = useMemo<Auth>(
    () => ({ ...state, openLogin, closeLogin, goWithLogin, refresh, logout }),
    [state, openLogin, closeLogin, goWithLogin, refresh, logout],
  );

  return (
    <AuthContext.Provider value={auth}>
      {children}
      {loginOpen && <LoginDialog onLogin={login} onClose={closeLogin} />}
    </AuthContext.Provider>
  );
}
