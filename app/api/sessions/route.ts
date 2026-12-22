import type { NextRequest } from "next/server";
import type { SessionListResponse } from "../../../lib/api-types";
import { withAccount } from "../../../lib/server/auth";
import { json } from "../../../lib/server/http";

export function GET(request: NextRequest) {
  return withAccount(request, async ({ db }) =>
    json<SessionListResponse>({ sessions: await db.listSessions() }),
  );
}
