import type { NextRequest } from "next/server";
import { withAccount } from "../../../../lib/server/auth";
import { ApiError, empty, isUuid, json } from "../../../../lib/server/http";

type Context = { params: Promise<{ id: string }> };

export function GET(request: NextRequest, { params }: Context) {
  return withAccount(request, async ({ db }) => {
    const { id } = await params;
    if (!isUuid(id)) throw new ApiError("SESSION_NOT_FOUND");
    return json(await db.sessionDetail(id));
  });
}

export function DELETE(request: NextRequest, { params }: Context) {
  return withAccount(request, async ({ db }) => {
    const { id } = await params;
    if (!isUuid(id)) throw new ApiError("SESSION_NOT_FOUND");
    await db.deleteSession(id);
    return empty();
  });
}
