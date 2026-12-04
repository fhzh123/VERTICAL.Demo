import type { Metadata, Viewport } from "next";
import "./globals.css";
import Shell from "@/components/shell";
import { listUpdates } from "@/lib/updates";

export const metadata: Metadata = {
  title: { default: "셀동이", template: "%s | 셀동이" },
  description: "셀렉트스타 사내 에이전트 셀동이의 시연과 진행 보고 페이지",
  icons: {
    icon: { url: "/mascot/seldongi-avatar.png", type: "image/png", sizes: "96x96" },
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f5f6" },
    { media: "(prefers-color-scheme: dark)", color: "#161b1f" },
  ],
};

export const revalidate = 60;

// 첫 페인트 전에 테마와 사이드바 상태를 맞춰서 깜빡임을 막습니다.
const bootScript = `(function(){try{var s=JSON.parse(localStorage.getItem('seldongi.settings.v1')||'{}');var t=s.theme||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';if(s.sidebarOpen===false)document.documentElement.dataset.sidebar='closed';}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const updates = await listUpdates();
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>
        <a className="skip" href="#content">
          본문으로 건너뛰기
        </a>
        <Shell updates={updates.map(({ slug, version, title, published_on }) => ({ slug, version, title, published_on }))}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
