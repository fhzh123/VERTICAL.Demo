import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { databaseFor } from "./db";
import { ApiError, apiErrorResponse, isUuid, privateCacheControl, sameOrigin } from "./http";

export function requestAuth(request: NextRequest) {
  const cookies = new Map(request.cookies.getAll().map(({ name, value }) => [name, value]));
  const updates = new Map<string, { value: string; options: CookieOptions }>();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" },
      cookies: {
        getAll: () => Array.from(cookies, ([name, value]) => ({ name, value })),
        setAll(changes) {
          for (const { name, value, options } of changes) {
            if (options.maxAge === 0) cookies.delete(name);
            else cookies.set(name, value);
            updates.set(name, { value, options });
          }
        },
      },
    },
  );

  return {
    client,
    async activeAccount() {
      const { data, error } = await client.auth.getClaims();
      const userId = data?.claims.sub;
      if (error?.status === 0 || (error?.status ?? 0) >= 500) throw new ApiError("AGENT_OFFLINE");
      if (error || !isUuid(userId)) return null;

      const db = databaseFor(userId);
      const user = await db.activeUser();
      return user ? { user, db } : null;
    },
    applyCookies(response: NextResponse) {
      if (updates.size) {
        response.headers.set("Cache-Control", privateCacheControl);
        response.headers.set("Expires", "0");
        response.headers.set("Pragma", "no-cache");
        for (const [name, { value, options }] of updates) response.cookies.set(name, value, options);
      }
      return response;
    },
  };
}

type RequestAuth = ReturnType<typeof requestAuth>;
type Account = NonNullable<Awaited<ReturnType<RequestAuth["activeAccount"]>>>;

export async function withAuth(
  request: NextRequest,
  handler: (auth: RequestAuth) => Promise<NextResponse>,
  { keepCookiesOnError = true } = {},
) {
  try {
    if (request.method !== "GET" && !sameOrigin(request)) throw new ApiError("INVALID_INPUT");
    const auth = requestAuth(request);
    try {
      return auth.applyCookies(await handler(auth));
    } catch (error) {
      // A failed login must not send cookies from an unapproved session.
      const response = apiErrorResponse(error);
      return keepCookiesOnError ? auth.applyCookies(response) : response;
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export function withAccount(
  request: NextRequest,
  handler: (account: Account, auth: RequestAuth) => Promise<NextResponse>,
) {
  return withAuth(request, async (auth) => {
    const account = await auth.activeAccount();
    if (!account) throw new ApiError("UNAUTHENTICATED");
    return handler(account, auth);
  });
}
