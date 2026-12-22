import type { NextRequest } from "next/server";
import { withAccount } from "../../../../../lib/server/auth";
import { ApiError, empty, isUuid } from "../../../../../lib/server/http";

export function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAccount(request, async ({ db }) => {
    const { id } = await params;
    if (!isUuid(id)) throw new ApiError("RUN_NOT_FOUND");
    await db.cancelRun(id);
    return empty();
  });
}
