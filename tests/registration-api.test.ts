import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { GET as getProfile } from "../src/app/api/auth/profile/route";
import { POST as register } from "../src/app/api/auth/register/route";
import { POST as requestEmailOtp } from "../src/app/api/auth/email-otp/request/route";
import { POST as verifyEmailOtp } from "../src/app/api/auth/email-otp/verify/route";
import { POST as searchIntent } from "../src/app/api/search/intent/route";
import { getFirebaseAdminApp, getFirestoreAdmin } from "../src/lib/firebase/admin";
import { createEmailOtp, hashEmail, normalizeEmail } from "../src/lib/identity/email";
import {
  configureRegistrationTestEnvironment,
  createPhoneIdentity,
  seedVerifiedEmail,
  signInTestIdentity,
  testLocation,
} from "./helpers/identity";

const runApiTests = process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST ? describe : describe.skip;
const otpSecret = "registration-api-test-secret-with-at-least-32-characters";

function request(handler: (request: Request) => Promise<Response>, body: unknown, headers: Record<string, string> = {}) {
  return handler(new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }));
}

function registrationBody(identity: Awaited<ReturnType<typeof createPhoneIdentity>>, overrides: Record<string, unknown> = {}) {
  return {
    role: "customer",
    displayName: "Registration Test",
    email: identity.email,
    phone: identity.phone,
    password: identity.password,
    location: testLocation(),
    ...overrides,
  };
}

runApiTests("secure registration API", () => {
  beforeAll(() => {
    configureRegistrationTestEnvironment();
    process.env.EMAIL_OTP_HASH_SECRET = otpSecret;
    process.env.RESEND_API_KEY = "test-resend-key";
    process.env.EMAIL_FROM = "KaamConnect Test <verified@example.test>";
    process.env.GEMINI_API_KEY = "test-gemini-key";
  });

  it("names missing OTP server settings without leaking configured secrets", async () => {
    const keys = ["EMAIL_OTP_HASH_SECRET", "RESEND_API_KEY", "EMAIL_FROM"] as const;
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      for (const key of keys) delete process.env[key];
      const response = await request(requestEmailOtp, { email: `missing-config-${randomUUID()}@example.test` });
      const payload = await response.json() as { error: string };
      expect(response.status).toBe(503);
      expect(payload.error).toContain("EMAIL_OTP_HASH_SECRET");
      expect(payload.error).toContain("RESEND_API_KEY");
      expect(payload.error).toContain("EMAIL_FROM");
      expect(payload.error).not.toContain("test-resend-key");
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });

  it("creates canonical customer data and prevents reuse of an email or phone identity", async () => {
    const db = getFirestoreAdmin();
    if (!db) throw new Error("Firebase Firestore emulator configuration is unavailable.");
    const customer = await createPhoneIdentity("registration-customer");
    await seedVerifiedEmail(customer.email);

    const created = await request(register, registrationBody(customer), {
      authorization: `Bearer ${customer.token}`,
    });
    expect(created.status, await created.clone().text()).toBe(201);
    const signedInCustomer = await signInTestIdentity(customer);
    const existingVerifiedProfile = await getProfile(new Request("http://localhost/api/auth/profile", {
      headers: { authorization: `Bearer ${signedInCustomer.token}` },
    }));
    expect(existingVerifiedProfile.status).toBe(200);
    const profile = (await db.collection("users").doc(customer.uid).get()).data();
    expect(profile).toMatchObject({
      role: "customer",
      email: customer.email.toLowerCase(),
      phone: customer.phone,
      emailVerified: true,
      phoneVerified: true,
      location: { state: "Uttar Pradesh", district: "Example District", city: "Example Village", pincode: "244901" },
    });
    expect((await db.collection("usersByEmail").doc(hashEmail(customer.email)).get()).data()?.uid).toBe(customer.uid);

    const otherIdentity = await createPhoneIdentity("registration-duplicate");
    const duplicateEmail = await request(register, registrationBody(otherIdentity, { email: customer.email }), {
      authorization: `Bearer ${otherIdentity.token}`,
    });
    expect(duplicateEmail.status).toBe(409);

    await seedVerifiedEmail(otherIdentity.email);
    const duplicatePhone = await request(register, registrationBody(signedInCustomer, { email: otherIdentity.email }), {
      authorization: `Bearer ${signedInCustomer.token}`,
    });
    expect(duplicatePhone.status).toBe(409);

    const adminRole = await request(register, registrationBody(otherIdentity, { role: "admin" }), {
      authorization: `Bearer ${otherIdentity.token}`,
    });
    expect(adminRole.status).toBe(400);

    const app = getFirebaseAdminApp();
    if (!app) throw new Error("Firebase Admin emulator configuration is unavailable.");
    const auth = getAuth(app);
    const changedEmail = `changed-${randomUUID()}@example.test`;
    await auth.updateUser(customer.uid, { email: changedEmail, emailVerified: false });
    const changedEmailIdentity = await signInTestIdentity({ ...customer, email: changedEmail });
    const emailChange = await getProfile(new Request("http://localhost/api/auth/profile", {
      headers: { authorization: `Bearer ${changedEmailIdentity.token}` },
    }));
    expect(emailChange.status).toBe(401);

    await auth.updateUser(customer.uid, { email: customer.email, emailVerified: true });
    const changedPhone = `+919${randomUUID().replace(/\D/g, "").slice(0, 9)}`;
    await auth.updateUser(customer.uid, { phoneNumber: changedPhone });
    const changedPhoneIdentity = await signInTestIdentity(customer);
    const phoneChange = await getProfile(new Request("http://localhost/api/auth/profile", {
      headers: { authorization: `Bearer ${changedPhoneIdentity.token}` },
    }));
    expect(phoneChange.status).toBe(401);
  });

  it("stores only a hash, verifies the email OTP, and enforces the resend cooldown", async () => {
    const db = getFirestoreAdmin();
    if (!db) throw new Error("Firebase Firestore emulator configuration is unavailable.");
    const email = `otp-${randomUUID()}@example.test`;
    const emailKey = hashEmail(email);
    const originalFetch = globalThis.fetch;
    let deliveredCode = "";
    const resend = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { text: string };
      deliveredCode = payload.text.match(/\b(\d{6})\b/)?.[1] ?? "";
      return new Response(JSON.stringify({ id: "test-email-id" }), { status: 200 });
    });
    vi.stubGlobal("fetch", resend);

    try {
      const requested = await request(requestEmailOtp, { email: email.toUpperCase() }, { "x-real-ip": randomUUID() });
      expect(requested.status).toBe(200);
      expect(await requested.clone().text()).not.toContain(deliveredCode);
      expect(deliveredCode).toMatch(/^\d{6}$/);

      const challenge = (await db.collection("emailOtpChallenges").doc(emailKey).get()).data();
      expect(challenge?.codeHash).toMatch(/^[a-f0-9]{64}$/);
      expect(challenge).not.toHaveProperty("code");

      const wrongCode = deliveredCode === "000000" ? "000001" : "000000";
      expect((await request(verifyEmailOtp, { email, code: wrongCode })).status).toBe(400);
      expect((await request(verifyEmailOtp, { email, code: deliveredCode })).status).toBe(200);
      expect((await db.collection("emailOtpChallenges").doc(emailKey).get()).data()).toMatchObject({
        verified: true,
        consumed: false,
      });
      expect((await db.collection("emailOtpChallenges").doc(emailKey).get()).data()).not.toHaveProperty("codeHash");

      const cooldown = await request(requestEmailOtp, { email }, { "x-real-ip": randomUUID() });
      expect(cooldown.status).toBe(429);
      expect(resend).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("invalidates expired codes and locks a challenge after five incorrect attempts", async () => {
    const db = getFirestoreAdmin();
    if (!db) throw new Error("Firebase emulator configuration is unavailable.");

    const expiredEmail = normalizeEmail(`expired-${randomUUID()}@example.test`);
    if (!expiredEmail) throw new Error("Test email could not be normalized.");
    const expiredCode = createEmailOtp(expiredEmail, otpSecret);
    const expiredRef = db.collection("emailOtpChallenges").doc(hashEmail(expiredEmail));
    await expiredRef.set({
      codeHash: expiredCode.hash,
      attempts: 0,
      verified: false,
      consumed: false,
      expiresAt: Timestamp.fromMillis(Date.now() - 1),
    });
    expect((await request(verifyEmailOtp, { email: expiredEmail, code: expiredCode.code })).status).toBe(410);
    expect((await expiredRef.get()).exists).toBe(false);

    const lockedEmail = normalizeEmail(`locked-${randomUUID()}@example.test`);
    if (!lockedEmail) throw new Error("Test email could not be normalized.");
    const lockedCode = createEmailOtp(lockedEmail, otpSecret);
    const lockedRef = db.collection("emailOtpChallenges").doc(hashEmail(lockedEmail));
    await lockedRef.set({
      codeHash: lockedCode.hash,
      attempts: 0,
      verified: false,
      consumed: false,
      expiresAt: Timestamp.fromMillis(Date.now() + 5 * 60 * 1000),
    });
    const wrongCode = lockedCode.code === "111111" ? "111112" : "111111";
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect((await request(verifyEmailOtp, { email: lockedEmail, code: wrongCode })).status).toBe(400);
    }
    expect((await request(verifyEmailOtp, { email: lockedEmail, code: wrongCode })).status).toBe(429);
    expect((await lockedRef.get()).exists).toBe(false);
    expect((await request(verifyEmailOtp, { email: lockedEmail, code: lockedCode.code })).status).toBe(404);
  });

  it("uses Gemini only for registered users and sends its API key in a server-side header", async () => {
    const identity = await createPhoneIdentity("gemini-registered");
    const pendingIdentity = await createPhoneIdentity("gemini-pending");
    await seedVerifiedEmail(identity.email);
    const registered = await request(register, registrationBody(identity), {
      authorization: `Bearer ${identity.token}`,
    });
    expect(registered.status).toBe(201);
    const registeredIdentity = await signInTestIdentity(identity);
    const originalFetch = globalThis.fetch;
    const gemini = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ mainCategory: "plumber", projectType: "leak repair", language: "en" }) }] } }],
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", gemini);

    try {
      const pendingResponse = await request(searchIntent, { query: "plumbing leak" }, {
        authorization: `Bearer ${pendingIdentity.token}`,
      });
      expect((await pendingResponse.json()).source).toBe("keyword");
      expect(gemini).not.toHaveBeenCalled();

      const response = await request(searchIntent, { query: "plumbing leak" }, {
        authorization: `Bearer ${registeredIdentity.token}`,
      });
      expect(response.status).toBe(200);
      expect((await response.json()).source).toBe("gemini");
      expect(gemini).toHaveBeenCalledTimes(1);
      const [url, init] = gemini.mock.calls[0];
      expect(String(url)).not.toContain("test-gemini-key");
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("test-gemini-key");
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });
});
