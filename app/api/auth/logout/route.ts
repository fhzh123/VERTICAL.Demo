import type { NextRequest } from "next/server";
import { withAuth } from "../../../../lib/server/auth";
import { empty } from "../../../../lib/server/http";

export function POST(request: NextRequest) {
  return withAuth(request, async (auth) => {
    await auth.client.auth.signOut({ scope: "local" });
    return empty();
  });
}
