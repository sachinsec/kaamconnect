import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { createEmailOtp, hashEmail, hashRateLimitKey, normalizeEmail } from "@/lib/identity/email";
import { emailOtpConfigurationError, missingEmailOtpConfiguration } from "@/lib/identity/email-otp-config";
import { clientAddress } from "@/lib/security/rate-limit";

const HOUR_MS = 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const EMAIL_LIMIT = 5;
const IP_LIMIT = 20;

function activeWindow(snapshot: FirebaseFirestore.DocumentSnapshot, now: number) {
  const data = snapshot.data();
  const startedAt = data?.windowStartedAt;
  const count = data?.count;
  if (startedAt instanceof Timestamp && now - startedAt.toMillis() < HOUR_MS) {
    return { startedAt, count: typeof count === "number" ? count : 0 };
  }
  return { startedAt: Timestamp.fromMillis(now), count: 0 };
}

export async function POST(request: Request) {
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const email = normalizeEmail(value.email);
  if (!email) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });

  const secret = process.env.EMAIL_OTP_HASH_SECRET;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const db = getFirestoreAdmin();
  const missingConfiguration = missingEmailOtpConfiguration({ firestoreAvailable: Boolean(db), deliveryRequired: true });
  if (missingConfiguration.length > 0 || !secret || !apiKey?.trim() || !from?.trim() || !db) {
    return NextResponse.json({ error: emailOtpConfigurationError(missingConfiguration) }, { status: 503 });
  }

  const now = Date.now();
  const emailKey = hashEmail(email);
  const emailRef = db.collection("emailOtpRateLimits").doc(emailKey);
  const ip = clientAddress(request);
  const ipRef = db.collection("emailOtpIpRateLimits").doc(hashRateLimitKey(`ip:${ip}`, secret));
  const challengeRef = db.collection("emailOtpChallenges").doc(emailKey);
  const otp = createEmailOtp(email, secret);
  const reservation = await db.runTransaction(async (transaction) => {
    const [challengeSnapshot, emailLimitSnapshot, ipLimitSnapshot] = await Promise.all([
      transaction.get(challengeRef),
      transaction.get(emailRef),
      transaction.get(ipRef),
    ]);
    const previousSentAt = challengeSnapshot.data()?.sentAt;
    if (previousSentAt instanceof Timestamp && now - previousSentAt.toMillis() < RESEND_COOLDOWN_MS) {
      return { allowed: false as const, retryAfter: Math.ceil((RESEND_COOLDOWN_MS - (now - previousSentAt.toMillis())) / 1000) };
    }

    const emailWindow = activeWindow(emailLimitSnapshot, now);
    const ipWindow = activeWindow(ipLimitSnapshot, now);
    if (emailWindow.count >= EMAIL_LIMIT || ipWindow.count >= IP_LIMIT) {
      return { allowed: false as const, retryAfter: 3600 };
    }

    transaction.set(emailRef, { windowStartedAt: emailWindow.startedAt, count: emailWindow.count + 1 });
    transaction.set(ipRef, { windowStartedAt: ipWindow.startedAt, count: ipWindow.count + 1 });
    transaction.set(challengeRef, {
      codeHash: otp.hash,
      attempts: 0,
      verified: false,
      consumed: false,
      sentAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + 5 * 60 * 1000),
    });
    return { allowed: true as const };
  });

  if (!reservation.allowed) {
    return NextResponse.json(
      { error: "Please wait before requesting another verification code.", retryAfterSeconds: reservation.retryAfter },
      { status: 429 },
    );
  }

  let delivered = false;
  try {
    const delivery = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "Your KaamConnect verification code",
        text: `Your KaamConnect verification code is ${otp.code}. It expires in five minutes. If you did not request this, ignore this email.`,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    delivered = delivery.ok;
  } catch {
    console.error("Email OTP delivery request failed.");
  }
  if (!delivered) {
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(challengeRef);
      if (current.data()?.codeHash === otp.hash) transaction.delete(challengeRef);
    });
    return NextResponse.json({ error: "Could not send the verification email. Please try again later." }, { status: 502 });
  }

  return NextResponse.json({ sent: true, expiresInSeconds: 300, resendAfterSeconds: 60 });
}
