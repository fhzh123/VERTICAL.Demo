"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { readSettings, updateSettings, useSettings } from "@/lib/store";
import { formatDate } from "@/lib/updates";
import AccountMenu from "./account-menu";
import AuthProvider, { useAuth } from "./auth-provider";
import { IconChats, IconLog, IconPanel, IconPlus, IconSettings } from "./icons";
import { MascotAvatar } from "./mascot-avatar";
import SessionList from "./session-list";
import ThemeSync from "./theme-sync";
import { useTrackNavigation } from "./under-construction";

type UpdateLink = { slug: string; version: string; title: string; published_on: string };
type Tab = (typeof TABS)[number];
type ShellProps = { updates: UpdateLink[]; children: React.ReactNode };

const TABS = ["sessions", "updates"] as const;
const other = (tab: Tab): Tab => (tab === "sessions" ? "updates" : "sessions");

const LOGIN_PATHS = ["/agent/law", "/agent/proposal"];

function isMobile() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
}

function isModifiedClick(e: React.MouseEvent) {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}

export default function Shell(props: ShellProps) {
  return (
    <AuthProvider>
      <ShellLayout {...props} />
    </AuthProvider>
  );
}

function ShellLayout({ updates, children }: ShellProps) {
  const pathname = usePathname();
  const settings = useSettings();
  const [drawer, setDrawer] = useState(false);
  const [tab, setTab] = useState<Tab>(pathname.startsWith("/updates") ? "updates" : "sessions");

  useEffect(() => {
    if (pathname.startsWith("/updates")) setTab("updates");
    setDrawer(false);
  }, [pathname]);

  const sidebarRef = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLButtonElement | null>(null);
  const drawerWasOpen = useRef(false);
  useEffect(() => {
    document.documentElement.dataset.drawer = drawer ? "open" : "closed";
    // 닫힌 메뉴에 포커스가 남지 않게 여는 버튼으로 돌려줍니다. 새 화면이 이미 포커스를 가져갔으면 그대로 둡니다.
    const active = document.activeElement;
    if (drawerWasOpen.current && !drawer && (active === document.body || sidebarRef.current?.contains(active))) {
      menuRef.current?.focus();
    }
    drawerWasOpen.current = drawer;
  }, [drawer]);

  useEffect(() => {
    if (readSettings().sidebarOpen) delete document.documentElement.dataset.sidebar;
    else document.documentElement.dataset.sidebar = "closed";
  }, [settings.sidebarOpen]);

  const toggle = () => {
    if (isMobile()) setDrawer((d) => !d);
    else updateSettings({ sidebarOpen: !readSettings().sidebarOpen });
  };

  const openTab = (t: Tab) => {
    setTab(t);
    if (!isMobile() && !settings.sidebarOpen) updateSettings({ sidebarOpen: true });
  };

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    const target = { ArrowLeft: other(tab), ArrowRight: other(tab), Home: TABS[0], End: TABS[1] }[e.key];
    if (!target) return;
    e.preventDefault();
    setTab(target);
    document.getElementById(`tab-${target}`)?.focus();
  };

  const expanded = settings.sidebarOpen;

  const { status, openLogin, closeLogin, goWithLogin } = useAuth();
  const needsLogin = LOGIN_PATHS.includes(pathname);
  useTrackNavigation();

  // 대화 화면에 주소로 바로 들어온 Guest에게는 로그인 창을 한 번 띄웁니다.
  const arrival = useRef({ pathname, checked: false });
  useEffect(() => {
    if (arrival.current.pathname !== pathname) {
      arrival.current = { pathname, checked: false };
      closeLogin();
    }
    if (status === "loading" || arrival.current.checked) return;
    arrival.current.checked = true;
    if (status === "guest" && needsLogin) openLogin();
  }, [pathname, status, needsLogin, openLogin, closeLogin]);

  // 카드, 업데이트 글의 "해보기", 세션처럼 대화 화면으로 가는 링크를 한곳에서 막습니다.
  const onClickCapture = (e: React.MouseEvent) => {
    if (status === "user") return;
    const target = e.target as Element;
    const link = target.closest("a");
    if (link) {
      if (isModifiedClick(e) || target.closest("button")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || !LOGIN_PATHS.includes(url.pathname)) return;
      e.preventDefault();
      e.stopPropagation();
      void goWithLogin(url.pathname + url.search, link);
      return;
    }
    // 포커스가 아니라 클릭으로 판단합니다. 창을 닫으면 입력창에 포커스가 돌아와 다시 열리기 때문입니다.
    if (status !== "guest" || !needsLogin) return;
    const field = target.closest<HTMLElement>("#content form textarea, #content form button");
    if (!field) return;
    if (field instanceof HTMLButtonElement) {
      e.preventDefault();
      e.stopPropagation();
    }
    openLogin({ trigger: field });
  };

  // 한글 입력기와 붙여넣기는 keydown 없이 들어오기도 해서 input으로 봅니다. 쓴 글자는 입력창에 남습니다.
  const onInputCapture = (e: React.FormEvent) => {
    if (status !== "guest" || !needsLogin || !(e.target instanceof HTMLTextAreaElement)) return;
    openLogin({ trigger: e.target });
  };

  // 예시 질문처럼 이미 채워진 글을 Enter로 보내는 경우입니다.
  const onKeyDownCapture = (e: React.KeyboardEvent) => {
    if (status !== "guest" || !needsLogin || !(e.target instanceof HTMLTextAreaElement)) return;
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    openLogin({ trigger: e.target });
  };

  return (
    <div className="shell" onClickCapture={onClickCapture} onInputCapture={onInputCapture} onKeyDownCapture={onKeyDownCapture}>
      <ThemeSync />
      <aside className="sidebar" aria-label="사이드바" ref={sidebarRef}>
        <div className="sb-top">
          <Link href="/" className="brand">
            <MascotAvatar size={26} />
            셀동이
          </Link>
          <button
            className="icon-btn"
            onClick={toggle}
            aria-label={expanded ? "사이드바 접기" : "사이드바 펼치기"}
            aria-expanded={expanded}
            title={expanded ? "사이드바 접기" : "사이드바 펼치기"}
          >
            <IconPanel />
          </button>
        </div>

        <div className="sb-actions">
          <Link
            href="/"
            className="sb-row"
            title="새 대화"
            onClick={(e) => {
              if (status === "user" || isModifiedClick(e)) return;
              e.preventDefault();
              void goWithLogin("/", e.currentTarget);
            }}
          >
            <IconPlus />
            <span>새 대화</span>
          </Link>
          <CollapsedOnly>
            <button className="sb-row" onClick={() => openTab("sessions")} title="세션" aria-label="세션 목록 열기">
              <IconChats />
            </button>
            <button className="sb-row" onClick={() => openTab("updates")} title="업데이트" aria-label="업데이트 목록 열기">
              <IconLog />
            </button>
          </CollapsedOnly>
        </div>

        <div className="sb-tabs" role="tablist" aria-label="목록 종류" onKeyDown={onTabKeyDown}>
          <button
            className="sb-tab"
            role="tab"
            id="tab-sessions"
            aria-controls="panel-list"
            aria-selected={tab === "sessions"}
            tabIndex={tab === "sessions" ? 0 : -1}
            onClick={() => setTab("sessions")}
          >
            세션
          </button>
          <button
            className="sb-tab"
            role="tab"
            id="tab-updates"
            aria-controls="panel-list"
            aria-selected={tab === "updates"}
            tabIndex={tab === "updates" ? 0 : -1}
            onClick={() => setTab("updates")}
          >
            업데이트
          </button>
        </div>

        {/* 같은 에이전트의 다른 세션은 경로가 그대로라, 링크를 누를 때 서랍을 닫습니다. */}
        <div
          className="sb-list"
          role="tabpanel"
          id="panel-list"
          aria-labelledby={tab === "sessions" ? "tab-sessions" : "tab-updates"}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) setDrawer(false);
          }}
        >
          {tab === "sessions" ? (
            <Suspense fallback={null}>
              <SessionList />
            </Suspense>
          ) : (
            <UpdateList updates={updates} pathname={pathname} />
          )}
        </div>

        <div className="sb-foot">
          <Link href="/settings" className="sb-row" aria-current={pathname === "/settings"} title="설정">
            <IconSettings />
            <span>설정</span>
          </Link>
          <AccountMenu onExpand={() => updateSettings({ sidebarOpen: true })} />
        </div>
      </aside>

      {drawer && <div className="scrim" onClick={() => setDrawer(false)} aria-hidden />}

      <main className="main" id="content" tabIndex={-1}>
        <div className="mobile-bar">
          <button ref={menuRef} className="icon-btn" onClick={toggle} aria-label="메뉴 열기" aria-expanded={drawer}>
            <IconPanel />
          </button>
          <Link href="/" className="brand">
            <MascotAvatar size={26} />
            셀동이
          </Link>
        </div>
        {children}
      </main>
    </div>
  );
}

function CollapsedOnly({ children }: { children: React.ReactNode }) {
  return <div className="collapsed-only">{children}</div>;
}

function UpdateList({ updates, pathname }: { updates: UpdateLink[]; pathname: string }) {
  if (updates.length === 0) return <p className="sb-empty">아직 등록된 업데이트가 없습니다.</p>;
  return (
    <>
      <div className="sb-group">전체 {updates.length}건</div>
      {updates.map((u) => (
        <Link
          key={u.slug}
          href={`/updates/${u.slug}`}
          className="sb-update"
          aria-current={pathname === `/updates/${u.slug}` ? "page" : undefined}
        >
          <div className="meta">
            <span className="ver">{u.version}</span>
            <span>{formatDate(u.published_on)}</span>
          </div>
          <div className="t">{u.title}</div>
        </Link>
      ))}
    </>
  );
}
