import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

function clientNetwork(request: Request) {
  // Only the hosting platform's client address header is trusted.
  if (process.env.VERCEL !== "1") return null;
  const ip = request.headers.get("x-vercel-forwarded-for")?.trim();
  if (!ip) return null;
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6 || ip.includes("%")) return null;

  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const [left, right] = canonical.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const words = right === undefined ? head : [
    ...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail,
  ];
  if (words.slice(0, 5).every((word) => word === "0") && words[5] === "ffff") {
    const high = Number.parseInt(words[6], 16);
    const low = Number.parseInt(words[7], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return words.slice(0, 4).join(":");
}

export function loginAttemptKeys(request: Request, email: string) {
  const network = clientNetwork(request);
  const secret = process.env.SUPABASE_SECRET_KEY!;
  const digest = (scope: string, ...values: string[]) =>
    createHmac("sha256", secret).update(JSON.stringify([scope, ...values])).digest("hex");

  return {
    p_email_key: digest("email", email),
    p_ip_key: network === null ? null : digest("ip", network),
    p_pair_key: network === null ? null : digest("pair", email, network),
  };
}
