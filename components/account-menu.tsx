"use client";

import { useState } from "react";
import { useAuth } from "./auth-provider";

function GuestAvatar() {
  return (
    <span className="account-avatar" aria-hidden>
      <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor">
        <circle cx="12" cy="8" r="4.2" />
        <path d="M3.8 20.5c.6-4.3 4-6.9 8.2-6.9s7.6 2.6 8.2 6.9z" />
      </svg>
    </span>
  );
}

/** 사이드바 맨 아래의 계정 영역. 접힌 사이드바에서는 아바타만 남습니다. */
export default function AccountMenu({ onExpand }: { onExpand: () => void }) {
  const { status, user, openLogin, logout } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (status === "loading") return <div className="account" aria-hidden />;

  if (status === "guest") {
    return (
      <div className="account">
        <button
          type="button"
          className="account-mini"
          onClick={(e) => openLogin({ trigger: e.currentTarget })}
          aria-label="로그인"
          title="로그인"
        >
          <GuestAvatar />
        </button>
        <div className="account-full">
          <GuestAvatar />
          <span className="account-text">
            <span className="account-name">Guest</span>
          </span>
          <button type="button" className="btn sm" onClick={(e) => openLogin({ trigger: e.currentTarget })}>
            로그인
          </button>
        </div>
      </div>
    );
  }

  const name = user.displayName || user.email;
  const avatar = (
    <span className="account-avatar" data-user aria-hidden>
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  );

  const onLogout = async () => {
    if (leaving) return;
    setLeaving(true);
    setFailed(false);
    if (!(await logout())) {
      setLeaving(false);
      setFailed(true);
    }
  };

  return (
    <div className="account">
      <button type="button" className="account-mini" onClick={onExpand} aria-label={`${name} 계정 보기`} title={name}>
        {avatar}
      </button>
      <div className="account-full">
        {avatar}
        <span className="account-text">
          <span className="account-name" title={name}>
            {name}
          </span>
          <span className="account-email" title={user.email}>
            {user.email}
          </span>
        </span>
        <button type="button" className="account-logout" onClick={onLogout} aria-disabled={leaving}>
          로그아웃
        </button>
      </div>
      {failed && (
        <p className="account-error" role="alert">
          로그아웃하지 못했습니다. 다시 시도해 주세요.
        </p>
      )}
    </div>
  );
}
