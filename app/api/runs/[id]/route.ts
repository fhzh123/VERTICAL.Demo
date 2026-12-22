import type { NextRequest } from "next/server";
import { withAccount } from "../../../../lib/server/auth";
import { ApiError, isUuid, json } from "../../../../lib/server/http";

export function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAccount(request, async ({ db }) => {
    const { id } = await params;
    if (!isUuid(id)) throw new ApiError("RUN_NOT_FOUND");
    return json(await db.runStatus(id));
  });
}
