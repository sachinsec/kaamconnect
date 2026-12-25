import { randomUUID } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdminApp, getFirestoreAdmin } from "../../src/lib/firebase/admin";
import { hashEmail } from "../../src/lib/identity/email";

export type TestIdentity = {
  uid: string;
  token: string;
  email: string;
  password: string;
  phone: string;
};

export async function createPhoneIdentity(label: string): Promise<TestIdentity> {
  const app = getFirebaseAdminApp();
  if (!app) throw new Error("Firebase Admin emulator configuration is unavailable.");
  const uid = `test-${label}-${randomUUID().replace(/-/g, "")}`;
  const email = `${label}-${randomUUID()}@example.test`;
  const password = "LocalTestPassword123!";
  const digits = randomUUID().replace(/\D/g, "").slice(0, 10).padEnd(10, "0");
  const phone = `+91${6 + Number(digits[0]) % 4}${digits.slice(1)}`;
  const auth = getAuth(app);
  const user = await auth.createUser({ uid, phoneNumber: phone });
  const customToken = await auth.createCustomToken(user.uid);
  const response = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const payload = await response.json() as { idToken?: string; error?: { message?: string } };
  if (!response.ok || !payload.idToken) throw new Error(payload.error?.message ?? "Firebase Auth emulator phone identity sign-in failed.");
  return { uid, token: payload.idToken, email, password, phone };
}

export async function signInTestIdentity(identity: TestIdentity): Promise<TestIdentity> {
  const response = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: identity.email, password: identity.password, returnSecureToken: true }),
  });
  const payload = await response.json() as { idToken?: string; error?: { message?: string } };
  if (!response.ok || !payload.idToken) throw new Error(payload.error?.message ?? "Firebase Auth emulator sign-in failed.");
  return { ...identity, token: payload.idToken };
}

export async function seedVerifiedEmail(email: string): Promise<void> {
  const db = getFirestoreAdmin();
  if (!db) throw new Error("Firebase Firestore emulator configuration is unavailable.");
  await db.collection("emailOtpChallenges").doc(hashEmail(email.trim().toLowerCase())).set({
    verified: true,
    consumed: false,
    expiresAt: Timestamp.fromMillis(Date.now() + 5 * 60 * 1000),
  });
}

export function testLocation() {
  return {
    state: "Uttar Pradesh",
    district: "Example District",
    city: "Example Village",
    pincode: "244901",
  };
}

export function configureRegistrationTestEnvironment(): void {
  process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-kaamconnect";
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "demo-kaamconnect.appspot.com";
}
