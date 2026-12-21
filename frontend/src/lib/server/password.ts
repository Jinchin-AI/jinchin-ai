// Password hashing with scrypt (node:crypto). Stored as "scrypt$N$r$p$salt$hash", base64url.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const LEN = 64;

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((ok, fail) =>
    scrypt(password.normalize("NFKC"), salt, LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? fail(err) : ok(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64url");
  const got = await derive(password, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Readable but hard to guess, for new accounts and resets: 4 groups of 4 letters and digits. */
export function newPassword(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = randomBytes(16);
  const s = [...b].map((x) => abc[x % abc.length]).join("");
  return s.match(/.{4}/g)!.join("-");
}

export const MIN_PASSWORD = 8;
