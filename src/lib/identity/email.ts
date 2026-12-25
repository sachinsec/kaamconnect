import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function hashEmail(email: string): string {
  return hashIdentity(email);
}

export function hashIdentity(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function createEmailOtp(email: string, secret: string): { code: string; hash: string } {
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  return { code, hash: createHmac("sha256", secret).update(`${email}\0${code}`).digest("hex") };
}

export function hashRateLimitKey(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function matchesEmailOtp(email: string, code: string, hash: string, secret: string): boolean {
  const candidate = Buffer.from(createHmac("sha256", secret).update(`${email}\0${code}`).digest("hex"), "hex");
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
