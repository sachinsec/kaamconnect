import { randomUUID } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getFirebaseAdminApp, getFirestoreAdmin, verifyBearerToken } from "@/lib/firebase/admin";
import { hashEmail, hashIdentity, normalizeEmail } from "@/lib/identity/email";
import { normalizeIndianPhone } from "@/lib/identity/phone";
import { resolveServiceLocation } from "@/lib/location/selection";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function errorCode(error: unknown): string {
  return isRecord(error) && typeof error.code === "string" ? error.code : "";
}

export async function POST(request: Request) {
  const app = getFirebaseAdminApp();
  const db = getFirestoreAdmin();
  if (!app || !db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const identity = await verifyBearerToken(request);
  if (!identity) return NextResponse.json({ error: "Verify your mobile number before creating an account." }, { status: 401 });
  const registrationLimit = await consumeRateLimit(db, "account-registration", identity.uid, 5, 60 * 60 * 1000);
  if (!registrationLimit.allowed) return rateLimitedResponse(registrationLimit.retryAfterSeconds);

  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = isRecord(body) ? body : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const displayName = typeof value.displayName === "string" ? value.displayName.trim() : "";
  const email = normalizeEmail(value.email);
  const phone = normalizeIndianPhone(value.phone);
  const password = typeof value.password === "string" ? value.password : "";
  const role = value.role;
  if (displayName.length < 2 || displayName.length > 100 || !email || !phone
    || password.length < 8 || password.length > 128 || (role !== "customer" && role !== "provider")) {
    return NextResponse.json({ error: "Check your name, email, Indian mobile number, account type, and password." }, { status: 400 });
  }

  const location = resolveServiceLocation(value.location);
  if (!location) {
    return NextResponse.json({ error: "Enter a valid city or village, district, state, and optional six-digit PIN code." }, { status: 400 });
  }

  const auth = getAuth(app);
  let firebaseUser;
  try {
    firebaseUser = await auth.getUser(identity.uid);
  } catch {
    return NextResponse.json({ error: "Your Firebase account could not be verified." }, { status: 401 });
  }
  if (firebaseUser.disabled || !firebaseUser.phoneNumber || normalizeIndianPhone(firebaseUser.phoneNumber) !== phone) {
    return NextResponse.json({ error: "Verify the same Indian mobile number you entered before continuing." }, { status: 403 });
  }
  if (firebaseUser.email && normalizeEmail(firebaseUser.email) !== email) {
    return NextResponse.json({ error: "This verified mobile account is already linked to a different email." }, { status: 409 });
  }

  try {
    const emailAccount = await auth.getUserByEmail(email);
    if (emailAccount.uid !== identity.uid) {
      return NextResponse.json({ error: "An account already exists for this email or mobile number." }, { status: 409 });
    }
  } catch (error) {
    if (errorCode(error) !== "auth/user-not-found") {
      console.error("Could not check Firebase email uniqueness", errorCode(error) || "unknown");
      return NextResponse.json({ error: "Could not verify account uniqueness. Please try again." }, { status: 503 });
    }
  }

  const emailKey = hashEmail(email);
  const phoneKey = hashIdentity(phone);
  const userRef = db.collection("users").doc(identity.uid);
  const providerRef = db.collection("providers").doc(identity.uid);
  const emailIndexRef = db.collection("usersByEmail").doc(emailKey);
  const phoneIndexRef = db.collection("usersByPhone").doc(phoneKey);
  const challengeRef = db.collection("emailOtpChallenges").doc(emailKey);
  const attemptId = randomUUID();
  const now = Timestamp.now();
  const transactionResult = await db.runTransaction(async (transaction) => {
    const [userSnapshot, providerSnapshot, emailSnapshot, phoneSnapshot, challengeSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(providerRef),
      transaction.get(emailIndexRef),
      transaction.get(phoneIndexRef),
      transaction.get(challengeRef),
    ]);

    if (userSnapshot.exists) {
      const current = userSnapshot.data();
      const matches = current?.email === email && current?.phone === phone && current?.role === role
        && current?.emailVerified === true && current?.phoneVerified === true;
      if (!matches) return "conflict" as const;
      return firebaseUser.email === email && firebaseUser.emailVerified ? "existing" as const : "resume" as const;
    }
    if (providerSnapshot.exists) return "conflict" as const;
    if ((emailSnapshot.exists && emailSnapshot.data()?.uid !== identity.uid)
      || (phoneSnapshot.exists && phoneSnapshot.data()?.uid !== identity.uid)) return "conflict" as const;

    const challenge = challengeSnapshot.data();
    if (!challenge || challenge.verified !== true || challenge.consumed === true
      || !(challenge.expiresAt instanceof Timestamp) || challenge.expiresAt.toMillis() <= Date.now()) {
      return "email-unverified" as const;
    }

    transaction.set(emailIndexRef, { uid: identity.uid, createdAt: now, registrationAttemptId: attemptId });
    transaction.set(phoneIndexRef, { uid: identity.uid, createdAt: now, registrationAttemptId: attemptId });
    transaction.create(userRef, {
      displayName,
      email,
      emailVerified: true,
      phone,
      phoneVerified: true,
      role,
      location,
      createdAt: now,
      updatedAt: now,
      registrationAttemptId: attemptId,
    });
    transaction.update(challengeRef, { consumed: true, consumedAt: now, registrationAttemptId: attemptId });
    if (role === "provider") {
      transaction.set(providerRef, {
        ownerId: identity.uid,
        status: "pending",
        published: false,
        onboardingComplete: false,
        location: {
          city: location.city,
          district: location.district,
          state: location.state,
          pincode: location.pincode,
        },
        createdAt: now,
        updatedAt: now,
        registrationAttemptId: attemptId,
      });
    }
    return "created" as const;
  });

  if (transactionResult === "conflict") {
    return NextResponse.json({ error: "An account already exists for this email or mobile number." }, { status: 409 });
  }
  if (transactionResult === "email-unverified") {
    return NextResponse.json({ error: "Verify your email address before creating an account." }, { status: 403 });
  }
  if (transactionResult === "existing") {
    return NextResponse.json({ user: { uid: identity.uid, role, displayName, email, phone } }, { status: 200 });
  }

  try {
    await auth.updateUser(identity.uid, {
      displayName,
      email,
      emailVerified: true,
      password,
    });
  } catch (error) {
    await db.runTransaction(async (transaction) => {
      const [userSnapshot, providerSnapshot, emailSnapshot, phoneSnapshot, challengeSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(providerRef),
        transaction.get(emailIndexRef),
        transaction.get(phoneIndexRef),
        transaction.get(challengeRef),
      ]);
      if (userSnapshot.data()?.registrationAttemptId !== attemptId) return;
      transaction.delete(userRef);
      if (providerSnapshot.data()?.registrationAttemptId === attemptId) transaction.delete(providerRef);
      if (emailSnapshot.data()?.registrationAttemptId === attemptId) transaction.delete(emailIndexRef);
      if (phoneSnapshot.data()?.registrationAttemptId === attemptId) transaction.delete(phoneIndexRef);
      if (challengeSnapshot.data()?.registrationAttemptId === attemptId) {
        transaction.update(challengeRef, { consumed: false, consumedAt: FieldValue.delete(), registrationAttemptId: FieldValue.delete() });
      }
    });
    const code = errorCode(error);
    if (code === "auth/email-already-exists" || code === "auth/email-already-in-use") {
      return NextResponse.json({ error: "An account already exists for this email or mobile number." }, { status: 409 });
    }
    if (code === "auth/invalid-password") return NextResponse.json({ error: "Use a password with at least eight characters." }, { status: 400 });
    console.error("Could not finalize Firebase account registration", code || "unknown");
    return NextResponse.json({ error: "Could not create your account. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ user: { uid: identity.uid, role, displayName, email, phone } }, { status: 201 });
}
