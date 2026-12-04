import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAgent } from "@/lib/agents";
import { formatDate, getUpdate, listUpdates, type UpdateBlock } from "@/lib/updates";
import { IconArrowRight } from "@/components/icons";
import { MascotAvatar } from "@/components/mascot-avatar";

export const revalidate = 60;

export async function generateStaticParams() {
  return (await listUpdates()).map((u) => ({ slug: u.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const u = await getUpdate(slug);
  return { title: u ? `${u.version} ${u.title}` : "업데이트", description: u?.summary };
}

export default async function UpdatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const all = await listUpdates();
  const i = all.findIndex((u) => u.slug === slug);
  if (i < 0) notFound();
  const u = all[i];
  const newer = all[i - 1];
  const older = all[i + 1];

  return (
    <article className="page report">
      <div className="report-meta">
        <span className="ver-tag">{u.version}</span>
        <time dateTime={u.published_on}>{formatDate(u.published_on)}</time>
      </div>
      <h1>{u.title}</h1>
      <p className="summary">{u.summary}</p>

      {u.body.map((b, k) => (
        <Block key={k} block={b} />
      ))}

      {(older || newer) && (
        <nav className="report-foot" aria-label="다른 업데이트">
          {older && (
            <Link href={`/updates/${older.slug}`}>
              <span>이전 업데이트</span>
              {older.version} {older.title}
            </Link>
          )}
          {newer && (
            <Link href={`/updates/${newer.slug}`} className="next">
              <span>다음 업데이트</span>
              {newer.version} {newer.title}
            </Link>
          )}
        </nav>
      )}
    </article>
  );
}

function Block({ block }: { block: UpdateBlock }) {
  switch (block.type) {
    case "h":
      return <h2>{block.text}</h2>;
    case "p":
      return <p>{block.text}</p>;
    case "list":
      return (
        <ul>
          {block.items.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      );
    case "change":
      return (
        <div className="change">
          <div className="before">
            <div className="lbl">이전</div>
            {block.before}
          </div>
          <div className="arrow" aria-hidden>
            <IconArrowRight size={18} />
          </div>
          <div className="after">
            <div className="lbl">이번부터</div>
            {block.after}
          </div>
        </div>
      );
    case "try": {
      const agent = getAgent(block.agent);
      if (!agent) return null;
      return (
        <Link href={`/agent/${agent.id}?q=${encodeURIComponent(block.prompt)}`} className="try" data-agent={agent.id}>
          <MascotAvatar agentId={agent.id} size={44} />
          <span className="q">
            <span className="l">{block.label ?? `${agent.name}로 해보기`}</span>
            <span className="p" style={{ display: "block" }}>
              {block.prompt}
            </span>
          </span>
          <span className="arrow-c" aria-hidden>
            <IconArrowRight size={18} />
          </span>
        </Link>
      );
    }
    default:
      return null;
  }
}
