import { NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { hashEmail, matchesEmailOtp, normalizeEmail } from "@/lib/identity/email";
import { emailOtpConfigurationError, missingEmailOtpConfiguration } from "@/lib/identity/email-otp-config";
import { clientAddress, consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const email = normalizeEmail(value.email);
  const code = typeof value.code === "string" ? value.code : "";
  if (!email || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter a valid email address and six-digit code." }, { status: 400 });
  }
  const secret = process.env.EMAIL_OTP_HASH_SECRET;
  const db = getFirestoreAdmin();
  const missingConfiguration = missingEmailOtpConfiguration({ firestoreAvailable: Boolean(db), deliveryRequired: false });
  if (missingConfiguration.length > 0 || !secret || !db) {
    return NextResponse.json({ error: emailOtpConfigurationError(missingConfiguration) }, { status: 503 });
  }

  const limit = await consumeRateLimit(db, "email-otp-verify-ip", clientAddress(request), 30, 60 * 60 * 1000);
  if (!limit.allowed) return rateLimitedResponse(limit.retryAfterSeconds);

  const challengeRef = db.collection("emailOtpChallenges").doc(hashEmail(email));
  const result = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(challengeRef);
    if (!snapshot.exists) return "missing" as const;
    const challenge = snapshot.data();
    const expiresAt = challenge?.expiresAt;
    if (!(expiresAt instanceof Timestamp) || expiresAt.toMillis() <= Date.now()) {
      transaction.delete(challengeRef);
      return "expired" as const;
    }
    if (challenge?.consumed === true) return "used" as const;
    if (challenge?.verified === true) return "verified" as const;

    const storedHash = typeof challenge?.codeHash === "string" ? challenge.codeHash : "";
    if (!matchesEmailOtp(email, code, storedHash, secret)) {
      const attempts = (typeof challenge?.attempts === "number" ? challenge.attempts : 0) + 1;
      if (attempts >= 5) transaction.delete(challengeRef);
      else transaction.update(challengeRef, { attempts });
      return attempts >= 5 ? "locked" as const : "invalid" as const;
    }

    transaction.update(challengeRef, {
      verified: true,
      verifiedAt: Timestamp.now(),
      codeHash: FieldValue.delete(),
    });
    return "verified" as const;
  });

  if (result === "verified") return NextResponse.json({ verified: true });
  if (result === "invalid") return NextResponse.json({ error: "That verification code is incorrect." }, { status: 400 });
  if (result === "locked") return NextResponse.json({ error: "Too many incorrect codes. Request a new verification email." }, { status: 429 });
  if (result === "expired") return NextResponse.json({ error: "That verification code has expired. Request a new one." }, { status: 410 });
  if (result === "used") return NextResponse.json({ error: "This verification has already been used." }, { status: 409 });
  return NextResponse.json({ error: "No active verification code was found. Request a new one." }, { status: 404 });
}
