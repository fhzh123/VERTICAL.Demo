import type { AgentId } from "@/lib/agents";

export function MascotAvatar({ agentId, size = 24 }: { agentId?: AgentId; size?: number }) {
  return (
    <img
      className="mascot-avatar"
      src={`/mascot/${agentId ?? "seldongi"}-avatar.png`}
      alt=""
      width={size}
      height={size}
    />
  );
}
