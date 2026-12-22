import "server-only";
import { isIP } from "node:net";
import { ApiError } from "./http";

const windowMs = 15 * 60_000;
const maxTrackedClients = 10_000;
const attempts = new Map<string, { count: number; expires: number }>();

export function recordLoginAttempt(request: Request, email: string) {
  const now = Date.now();
  // Vercel overwrites this header with the client IP. Ignore it on other hosts.
  const ip = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const limits: [string, number][] = [[`email:${email}`, 5]];
  if (ip && isIP(ip)) limits.push([`ip:${ip}`, 25]);

  if (attempts.size + limits.length > maxTrackedClients) {
    for (const [key, entry] of attempts) {
      if (entry.expires <= now) attempts.delete(key);
    }
    if (attempts.size + limits.length > maxTrackedClients) throw new ApiError("TOO_MANY_ATTEMPTS");
  }

  for (const [key, limit] of limits) {
    const entry = attempts.get(key);
    if (entry && entry.expires > now && entry.count >= limit) throw new ApiError("TOO_MANY_ATTEMPTS");
  }
  for (const [key] of limits) {
    const entry = attempts.get(key);
    if (entry && entry.expires > now) entry.count += 1;
    else attempts.set(key, { count: 1, expires: now + windowMs });
  }
}

export function clearLoginFailures(email: string) {
  attempts.delete(`email:${email}`);
}
