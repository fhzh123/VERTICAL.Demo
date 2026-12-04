import Link from "next/link";
import { AGENTS } from "@/lib/agents";
import { listUpdates } from "@/lib/updates";
import { IconArrowRight } from "@/components/icons";

export default async function Home() {
  const [latest] = await listUpdates();
  return (
    <div className="home">
      <header className="home-head">
        <h1>어떤 일을 맡길까요?</h1>
        <p>셀동이는 업무 분야마다 따로 준비된 에이전트로 일합니다. 하나를 골라 대화를 시작하세요.</p>
      </header>

      <nav className="cards" aria-label="에이전트 선택">
        {AGENTS.map((a) => (
          <Link key={a.id} href={`/agent/${a.id}`} className="agent-card" data-agent={a.id}>
            <span className="name">{a.name}</span>
            <span className="role">{a.role}</span>
            <span className="go">
              대화 시작
              <IconArrowRight size={16} />
            </span>
            <span className="glyph" aria-hidden>
              {a.mark}
            </span>
          </Link>
        ))}
      </nav>

      {latest && (
        <p className="home-note">
          <span className="ver-tag">{latest.version}</span>
          <span>{latest.title}</span>
          <Link href={`/updates/${latest.slug}`}>바뀐 내용 보기</Link>
        </p>
      )}
    </div>
  );
}
