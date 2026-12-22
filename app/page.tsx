import Link from "next/link";
import { AGENTS, type AgentId } from "@/lib/agents";
import { listUpdates } from "@/lib/updates";
import { IconArrowRight } from "@/components/icons";

const descriptions = {
  law: "계약서와 조항을 검토하고 판례를 정리합니다.",
  proposal: "RFP를 읽고 제안서의 목차와 초안을 잡습니다.",
  finance: "공시와 재무제표를 읽고 필요한 지표를 계산합니다.",
} satisfies Record<AgentId, string>;

export default async function Home() {
  const [latest] = await listUpdates();

  return (
    <div className="home">
      <header className="home-head">
        <div className="home-intro">
          <h1>어떤 일을 맡길까요?</h1>
          <p>에이전트를 골라 대화를 시작하세요.</p>
        </div>
        <img className="home-mascot" src="/mascot/hello.jpg" alt="" width={626} height={626} />
      </header>

      <nav className="cards" aria-label="에이전트 선택">
        {AGENTS.map((agent) => (
          <Link key={agent.id} href={`/agent/${agent.id}`} className="agent-card" data-agent={agent.id}>
            <span className="agent-art">
              <img src={`/mascot/${agent.id}.jpg`} alt="" width={626} height={554} />
            </span>
            <span className="agent-copy">
              <span className="agent-name">
                {agent.name}
                {agent.id === "finance" && <span className="agent-badge">준비 중</span>}
              </span>
              <span className="agent-role">{descriptions[agent.id]}</span>
            </span>
            <span className="agent-arrow">
              <IconArrowRight size={18} />
            </span>
          </Link>
        ))}
      </nav>

      {latest && (
        <Link className="home-note" href={`/updates/${latest.slug}`}>
          <span className="ver-tag">{latest.version}</span>
          <span className="home-note-title">{latest.title}</span>
          <span className="home-note-action">
            업데이트 보기
            <IconArrowRight size={15} />
          </span>
        </Link>
      )}
    </div>
  );
}
