import type { NextRequest } from "next/server";
import type { MeResponse } from "../../../lib/api-types";
import { withAuth } from "../../../lib/server/auth";
import { json } from "../../../lib/server/http";

export function GET(request: NextRequest) {
  return withAuth(request, async (auth) => {
    const account = await auth.activeAccount();
    if (!account) return json<MeResponse>({ user: null });
    return json<MeResponse>({
      user: account.user,
      usage: { sessions: await account.db.sessionCount(), maxSessions: 10 },
    });
  });
}
