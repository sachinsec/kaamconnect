import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { Timestamp } from "firebase-admin/firestore";

type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function clientAddress(request: Request): string {
  const trustedAddress = request.headers.get("x-real-ip")?.trim();
  return trustedAddress && trustedAddress.length <= 128 ? trustedAddress : "unknown";
}

/** Firestore transaction-backed fixed-window counter, shared across serverless instances. */
export async function consumeRateLimit(
  db: Firestore,
  scope: string,
  subject: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  const id = hash(`${scope}:${subject}`);
  const ref = db.collection("apiRateLimits").doc(id);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const record = snapshot.data();
    const resetAt = record?.resetAt instanceof Timestamp ? record.resetAt.toMillis() : 0;
    const active = resetAt > now;
    const count = active && typeof record?.count === "number" ? record.count : 0;
    if (count >= limit) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
    const nextResetAt = active ? resetAt : now + windowMs;
    transaction.set(ref, { count: count + 1, resetAt: Timestamp.fromMillis(nextResetAt), expiresAt: Timestamp.fromMillis(nextResetAt + 24 * 60 * 60 * 1000) });
    return { allowed: true };
  });
}

export function rateLimitedResponse(retryAfterSeconds: number): Response {
  return Response.json(
    { error: "Too many requests. Please wait before trying again.", retryAfterSeconds },
    { status: 429, headers: { "retry-after": String(retryAfterSeconds), "cache-control": "no-store" } },
  );
}
