import type { NextRequest } from "next/server";
import type { LoginResponse } from "../../../../lib/api-types";
import { withAuth } from "../../../../lib/server/auth";
import { clearLoginPair, recordLoginAttempt } from "../../../../lib/server/db";
import { ApiError, json, readJson } from "../../../../lib/server/http";
import { loginAttemptKeys } from "../../../../lib/server/login-limit";

function loginFailed() {
  return new ApiError("UNAUTHENTICATED", "이메일 또는 비밀번호가 맞지 않습니다.");
}

export function POST(request: NextRequest) {
  return withAuth(request, async (auth) => {
    const { email: rawEmail, password } = await readJson(request);
    if (typeof rawEmail !== "string" || typeof password !== "string") throw new ApiError("INVALID_INPUT");
    const email = rawEmail.trim().toLowerCase();
    if (!email || email.length > 254 || !password || password.length > 1024) {
      throw new ApiError("INVALID_INPUT");
    }

    const keys = loginAttemptKeys(request, email);
    await recordLoginAttempt(keys);
    const { data, error } = await auth.client.auth.signInWithPassword({ email, password });
    if (error?.status === 429) throw new ApiError("TOO_MANY_ATTEMPTS");
    if (error?.status === 0 || (error?.status ?? 0) >= 500) throw new ApiError("AGENT_OFFLINE");
    if (error || !data.user) throw loginFailed();

    const account = await auth.activeAccount();
    if (!account || account.db.userId !== data.user.id) {
      await auth.client.auth.signOut({ scope: "local" });
      throw loginFailed();
    }

    if (keys.p_pair_key !== null) await clearLoginPair(keys.p_pair_key);
    return json<LoginResponse>({ user: account.user });
  }, { keepCookiesOnError: false });
}
