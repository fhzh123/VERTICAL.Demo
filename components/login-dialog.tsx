"use client";

import { useEffect, useRef, useState } from "react";
import type { LoginRequest } from "@/lib/api-types";
import { IconX } from "./icons";

type Props = {
  /** 성공하면 null, 실패하면 보여줄 문구를 돌려줍니다. */
  onLogin: (credentials: LoginRequest) => Promise<string | null>;
  onClose: () => void;
};

// 화면 키보드가 올라와 이보다 낮아지면 그림을 접어 폼 자리를 남깁니다.
const COMPACT_HEIGHT = 560;

export default function LoginDialog({ onLogin, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    emailRef.current?.focus();

    // iOS는 키보드가 올라와도 dvh가 줄지 않아 실제로 보이는 영역을 직접 잽니다.
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      dialog.style.setProperty("--view-h", `${viewport.height}px`);
      dialog.style.setProperty("--view-top", `${viewport.offsetTop}px`);
      dialog.dataset.compact = String(viewport.height < COMPACT_HEIGHT);
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);

  const trapFocus = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.key !== "Tab") return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button, input"));
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    const failure = await onLogin({ email: email.trim(), password });
    setPending(false);
    if (failure) {
      setError(failure);
      passwordRef.current?.focus();
      passwordRef.current?.select();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="login"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-title"
      aria-describedby="login-lead"
      onKeyDown={trapFocus}
      onClose={onClose}
    >
      <div className="login-art">
        <img src="/mascot/hello.jpg" alt="" width={626} height={626} />
      </div>
      <form className="login-form" onSubmit={submit}>
        <h2 id="login-title">셀동이에게 일을 맡겨 보세요</h2>
        <p id="login-lead" className="login-lead">
          회사 계정으로 로그인하면 대화를 시작할 수 있어요.
        </p>
        <label htmlFor="login-email">회사 이메일</label>
        <input
          ref={emailRef}
          id="login-email"
          className="input"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="login-password">비밀번호</label>
        <input
          ref={passwordRef}
          id="login-password"
          className="input"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className="login-error" role="alert">
          {error}
        </p>
        <button type="submit" className="btn login-submit" aria-disabled={pending}>
          {pending ? "로그인하는 중" : "로그인"}
        </button>
        <p className="login-help">계정이 필요하면 AI연구1팀에 신청해 주세요.</p>
      </form>
      <button type="button" className="icon-btn login-close" onClick={onClose} aria-label="로그인 창 닫기">
        <IconX size={20} />
      </button>
    </dialog>
  );
}
