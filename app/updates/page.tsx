import Link from "next/link";
import type { Metadata } from "next";
import { formatDate, listUpdates } from "@/lib/updates";

export const metadata: Metadata = { title: "업데이트" };
export const revalidate = 60;

export default async function UpdatesIndex() {
  const updates = await listUpdates();
  return (
    <div className="page">
      <h1 className="page-title">업데이트</h1>
      <p className="page-lead">셀동이에 기능이 붙을 때마다 한 건씩 기록합니다. 항목을 열면 바뀐 점과 시연 방법이 나옵니다.</p>
      <ul className="update-index">
        {updates.map((u) => (
          <li key={u.slug}>
            <Link href={`/updates/${u.slug}`}>
              <div className="d">
                <span className="ver-tag">{u.version}</span>
                <div style={{ marginTop: 6 }}>{formatDate(u.published_on)}</div>
              </div>
              <div>
                <div className="t">{u.title}</div>
                <div className="s">{u.summary}</div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
