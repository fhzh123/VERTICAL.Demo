import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { uploadMetadata } from "../../../lib/server/attachments";
import { withAccount } from "../../../lib/server/auth";
import { chatAgent, json, readJson } from "../../../lib/server/http";

export function POST(request: NextRequest) {
  return withAccount(request, async ({ db }) => {
    const body = await readJson(request);
    const { extension } = uploadMetadata(chatAgent(body.agent), body);
    return json(await db.signUpload(`${db.userId}/${randomUUID()}.${extension}`));
  });
}
