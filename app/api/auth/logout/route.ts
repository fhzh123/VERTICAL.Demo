import type { NextRequest } from "next/server";
import { withAccount } from "../../../../lib/server/auth";
import { empty } from "../../../../lib/server/http";

export function POST(request: NextRequest) {
  return withAccount(request, async (_account, auth) => {
    await auth.client.auth.signOut({ scope: "local" });
    return empty();
  });
}
