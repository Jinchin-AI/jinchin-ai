// Signed session token kept in an httpOnly cookie: base64url(JSON).base64url(HMAC-SHA256).
// The proxy trusts it only for redirects; data access re-reads the user (auth.ts).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRole, type Role } from "../roles";

export const COOKIE = "jinchin_session";
export const MAX_AGE = 7 * 24 * 3600; // seconds

export type Claims = { u: string; c: string; r: Role; v: number; e: number };

let secret: Buffer | null = null;

/** JINCHIN_SESSION_SECRET, or a random one kept in .data/session-secret on this computer. */
function key(): Buffer {
  if (secret) return secret;
  const env = process.env.JINCHIN_SESSION_SECRET;
  if (env && env.length >= 32) return (secret = Buffer.from(env));
  // Vercel cannot keep a file, and a secret made per server would sign everyone out at random.
  if (process.env.VERCEL) throw new Error("JINCHIN_SESSION_SECRET (32+ characters) is not set.");
  const file = join(process.cwd(), ".data", "session-secret");
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
  }
  return (secret = Buffer.from(readFileSync(file, "utf8").trim()));
}

const mac = (body: string) => createHmac("sha256", key()).update(body).digest("base64url");

export function signToken(c: Omit<Claims, "e">, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...c, e: now + MAX_AGE * 1000 })).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function readToken(token: string | undefined, now = Date.now()): Claims | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof c.u !== "string" || typeof c.c !== "string" || !isRole(c.r) || typeof c.v !== "number") return null;
    if (typeof c.e !== "number" || c.e < now) return null;
    return c as Claims;
  } catch {
    return null;
  }
}

export const INVITE_DAYS = 7;

/**
 * A link that lets one person choose a password. It carries the session version, which the new password raises,
 * so the link works once. Signed over a different text than sessions: neither can be used as the other.
 */
export function signInvite(userId: string, version: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ i: userId, v: version, e: now + INVITE_DAYS * 86_400_000 })).toString("base64url");
  return `${body}.${mac(`invite:${body}`)}`;
}

export function readInvite(token: string | undefined, now = Date.now()): { userId: string; version: number } | null {
  const [body, sig] = (token ?? "").split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(`invite:${body}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { i: string; v: number; e: number };
  return c.e < now ? null : { userId: c.i, version: c.v };
}
