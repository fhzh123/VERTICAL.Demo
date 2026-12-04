import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import { AGENTS, getAgent } from "@/lib/agents";
import Chat from "@/components/chat";

export function generateStaticParams() {
  return AGENTS.map((a) => ({ id: a.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: getAgent(id)?.name ?? "에이전트" };
}

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const agent = getAgent(id);
  if (!agent) notFound();
  return (
    <Suspense fallback={null}>
      <Chat agentId={agent.id} />
    </Suspense>
  );
}
