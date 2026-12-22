"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

let firstPath: string | null = null;
let movedInApp = false;

/** 사이트 안에서 화면을 옮긴 적이 있는지 기록합니다. Shell에서 한 번만 부릅니다. */
export function useTrackNavigation() {
  const pathname = usePathname();
  useEffect(() => {
    firstPath ??= pathname;
    if (pathname !== firstPath) movedInApp = true;
  }, [pathname]);
}

// history.length는 다른 사이트에서 온 기록까지 세므로 쓰지 않습니다.
function hasPreviousPage() {
  const { navigation } = window as { navigation?: { canGoBack: boolean } };
  return navigation ? navigation.canGoBack : movedInApp;
}

export default function UnderConstruction() {
  const router = useRouter();
  return (
    <section className="wip" aria-labelledby="wip-title">
      <div className="wip-sign">
        <img src="/mascot/finance.jpg" alt="" width={626} height={554} />
      </div>
      <h1 id="wip-title">공사중</h1>
      <p>금융 에이전트를 만들고 있어요. 준비되면 업데이트에서 알려드릴게요.</p>
      <button type="button" className="btn" onClick={() => (hasPreviousPage() ? router.back() : router.push("/"))}>
        뒤로 가기
      </button>
    </section>
  );
}
