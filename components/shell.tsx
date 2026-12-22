"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { readSettings, updateSettings, useSettings } from "@/lib/store";
import { formatDate } from "@/lib/updates";
import { IconChats, IconLog, IconPanel, IconPlus, IconSettings } from "./icons";
import { MascotAvatar } from "./mascot-avatar";
import SessionList from "./session-list";
import ThemeSync from "./theme-sync";

type UpdateLink = { slug: string; version: string; title: string; published_on: string };
type Tab = "sessions" | "updates";


function isMobile() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
}

export default function Shell({ updates, children }: { updates: UpdateLink[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const settings = useSettings();
  const [drawer, setDrawer] = useState(false);
  const [tab, setTab] = useState<Tab>(pathname.startsWith("/updates") ? "updates" : "sessions");

  useEffect(() => {
    if (pathname.startsWith("/updates")) setTab("updates");
    setDrawer(false);
  }, [pathname]);

  useEffect(() => {
    document.documentElement.dataset.drawer = drawer ? "open" : "closed";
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

  const expanded = settings.sidebarOpen;

  return (
    <div className="shell">
      <ThemeSync />
      <aside className="sidebar" aria-label="사이드바">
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
          <Link href="/" className="sb-row" title="새 대화">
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

        <div className="sb-tabs" role="tablist" aria-label="목록 종류">
          <button
            className="sb-tab"
            role="tab"
            id="tab-sessions"
            aria-controls="panel-list"
            aria-selected={tab === "sessions"}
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
            onClick={() => setTab("updates")}
          >
            업데이트
          </button>
        </div>

        <div className="sb-list" role="tabpanel" id="panel-list" aria-labelledby={tab === "sessions" ? "tab-sessions" : "tab-updates"}>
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
        </div>
      </aside>

      {drawer && <div className="scrim" onClick={() => setDrawer(false)} aria-hidden />}

      <main className="main" id="content">
        <div className="mobile-bar">
          <button className="icon-btn" onClick={toggle} aria-label="메뉴 열기" aria-expanded={drawer}>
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
