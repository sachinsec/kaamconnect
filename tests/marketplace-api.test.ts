import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth as getClientAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectStorageEmulator, getDownloadURL, getStorage as getClientStorage, ref, uploadBytes } from "firebase/storage";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestoreAdmin } from "../src/lib/firebase/admin";
import { POST as registerProfile } from "../src/app/api/auth/register/route";
import { POST as submitProviderProfile } from "../src/app/api/providers/onboarding/route";
import { POST as createBooking } from "../src/app/api/bookings/route";
import { PATCH as updateBooking } from "../src/app/api/bookings/[bookingId]/route";
import { GET as getAdminProviderQueue, PATCH as reviewProvider } from "../src/app/api/admin/providers/route";
import { PATCH as changeUserRole } from "../src/app/api/admin/users/route";
import { GET as getAdminReviews, PATCH as moderateReview } from "../src/app/api/admin/reviews/route";
import { POST as submitReview } from "../src/app/api/reviews/route";
import { POST as saveFavourite } from "../src/app/api/favourites/route";
import { configureRegistrationTestEnvironment, createPhoneIdentity, seedVerifiedEmail, signInTestIdentity, testLocation, type TestIdentity } from "./helpers/identity";
import { consumeRateLimit } from "../src/lib/security/rate-limit";

const runApiTests = process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST ? describe : describe.skip;

function registrationBody(identity: TestIdentity, role: "customer" | "provider" | "admin", displayName: string) {
  return {
    role,
    displayName,
    email: identity.email,
    phone: identity.phone,
    password: identity.password,
    location: testLocation(),
  };
}

async function request(handler: (request: Request, context?: never) => Promise<Response>, identity: TestIdentity, body: unknown) {
  return handler(new Request("http://localhost/api/test", {
    method: "POST",
    headers: { authorization: `Bearer ${identity.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

async function patchBooking(identity: TestIdentity, bookingId: string, status: string) {
  return updateBooking(new Request(`http://localhost/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${identity.token}`, "content-type": "application/json" },
    body: JSON.stringify({ status }),
  }), { params: Promise.resolve({ bookingId }) });
}

async function signedInAgain(identity: TestIdentity): Promise<TestIdentity> {
  const response = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: identity.email, password: identity.password, returnSecureToken: true }),
  });
  const payload = await response.json() as { idToken?: string; error?: { message?: string } };
  if (!response.ok || !payload.idToken) throw new Error(payload.error?.message ?? "Firebase Auth emulator sign-in failed.");
  return { ...identity, token: payload.idToken };
}

async function uploadProviderPhoto(identity: TestIdentity, contentType = "image/jpeg"): Promise<string> {
  const app = initializeApp({
    apiKey: "demo-api-key",
    authDomain: "localhost",
    projectId: "demo-kaamconnect",
    storageBucket: "demo-kaamconnect.appspot.com",
    appId: `1:1234567890:web:${identity.uid}`,
  }, `marketplace-test-${identity.uid}`);
  try {
    const auth = getClientAuth(app);
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    await signInWithEmailAndPassword(auth, identity.email, identity.password);
    const storage = getClientStorage(app);
    connectStorageEmulator(storage, "127.0.0.1", 9199);
    const photoRef = ref(storage, `provider-assets/${identity.uid}/profile.jpg`);
    await uploadBytes(photoRef, new Uint8Array([255, 216, 255, 217]), { contentType });
    return await getDownloadURL(photoRef);
  } finally {
    await deleteApp(app);
  }
}

runApiTests("Firebase-backed marketplace workflows", () => {
  beforeAll(() => {
    configureRegistrationTestEnvironment();
  });

  it("shares an atomic rate-limit window across calls and resets after expiry", async () => {
    const db = getFirestoreAdmin();
    if (!db) throw new Error("Firebase Firestore emulator configuration is unavailable.");
    const now = Date.now();
    const scope = `rate-limit-test-${randomUUID()}`;
    expect(await consumeRateLimit(db, scope, "subject", 2, 1000, now)).toEqual({ allowed: true });
    expect(await consumeRateLimit(db, scope, "subject", 2, 1000, now + 100)).toEqual({ allowed: true });
    expect(await consumeRateLimit(db, scope, "subject", 2, 1000, now + 200)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(await consumeRateLimit(db, scope, "subject", 2, 1000, now + 1001)).toEqual({ allowed: true });
  });

  it("registers both roles, protects role assignment, reviews providers, and enforces booking transitions", async () => {
    const db = getFirestoreAdmin();
    if (!db) throw new Error("Firebase Admin emulator configuration is unavailable.");
    const customer = await createPhoneIdentity("customer");
    await seedVerifiedEmail(customer.email);
    const customerProfile = await request(registerProfile, customer, registrationBody(customer, "customer", "Local Customer"));
    expect(customerProfile.status).toBe(201);
    customer.token = (await signInTestIdentity(customer)).token;
    await expect(uploadProviderPhoto(customer)).rejects.toThrow();
    const customerAccount = await db.collection("users").doc(customer.uid).get();
    expect(customerAccount.data()?.role).toBe("customer");
    const adminEscalation = await request(registerProfile, customer, registrationBody(customer, "admin", "Local Customer"));
    expect(adminEscalation.status).toBe(400);
    const roleSwitch = await request(registerProfile, customer, registrationBody(customer, "provider", "Local Customer"));
    expect(roleSwitch.status).toBe(409);

    const provider = await createPhoneIdentity("provider");
    await seedVerifiedEmail(provider.email);
    const providerProfile = await request(registerProfile, provider, registrationBody(provider, "provider", "Local Provider"));
    expect(providerProfile.status).toBe(201);
    provider.token = (await signInTestIdentity(provider)).token;
    await expect(uploadProviderPhoto(provider, "image/svg+xml")).rejects.toThrow();
    const photo = await uploadProviderPhoto(provider);
    const onboarding = await request(submitProviderProfile, provider, {
      businessName: "Local Electrical Services", phone: provider.phone, email: provider.email,
      serviceCategoryIds: ["electrician"], skills: ["wiring", "fan repair"],
      description: "Local electrical repair and installation for homes and small businesses.",
      experienceYears: 5, location: testLocation(),
      serviceRadiusKm: 20, minPrice: 300, maxPrice: 1200, workingDays: ["Monday", "Tuesday"],
      availableHours: "9 AM to 5 PM", profilePhotoUrl: photo, portfolioImages: [],
    });
    expect(onboarding.status, JSON.stringify(await onboarding.clone().json())).toBe(200);
    expect((await db.collection("providers").doc(provider.uid).get()).data()?.status).toBe("pending");
    expect((await db.collection("services").doc(`${provider.uid}_electrician`).get()).data()?.active).toBe(false);
    const bookingRequest = {
      providerId: provider.uid, serviceId: `${provider.uid}_electrician`,
      description: "Please repair the electrical wiring in my kitchen.",
      requestedDate: "2099-12-31", requestedTime: "10:30", address: "12 Main Road, Rampur", budget: 900,
    };
    expect((await request(createBooking, customer, bookingRequest)).status).toBe(404);

    const unauthorizedReview = await reviewProvider(new Request("http://localhost/api/admin/providers", {
      method: "PATCH",
      headers: { authorization: `Bearer ${provider.token}`, "content-type": "application/json" },
      body: JSON.stringify({ providerId: provider.uid, decision: "approve" }),
    }));
    expect(unauthorizedReview.status).toBe(403);

    const administrator = await createPhoneIdentity("admin");
    await seedVerifiedEmail(administrator.email);
    expect((await request(registerProfile, administrator, registrationBody(administrator, "customer", "Local Admin"))).status).toBe(201);
    const auth = getAdminAuth();
    await auth.setCustomUserClaims(administrator.uid, { admin: true });
    await db.collection("users").doc(administrator.uid).set({ role: "admin" }, { merge: true });
    const adminSession = await signedInAgain(administrator);
    const newAdministrator = await createPhoneIdentity("new-admin");
    await seedVerifiedEmail(newAdministrator.email);
    expect((await request(registerProfile, newAdministrator, registrationBody(newAdministrator, "customer", "New Admin"))).status).toBe(201);
    const grantRole = await changeUserRole(new Request("http://localhost/api/admin/users", {
      method: "PATCH",
      headers: { authorization: `Bearer ${adminSession.token}`, "content-type": "application/json" },
      body: JSON.stringify({ uid: newAdministrator.uid, role: "admin" }),
    }));
    expect(grantRole.status).toBe(200);
    expect((await auth.getUser(newAdministrator.uid)).customClaims?.admin).toBe(true);

    const approval = await reviewProvider(new Request("http://localhost/api/admin/providers", {
      method: "PATCH",
      headers: { authorization: `Bearer ${adminSession.token}`, "content-type": "application/json" },
      body: JSON.stringify({ providerId: provider.uid, decision: "approve" }),
    }));
    expect(approval.status).toBe(200);
    const newAdminSession = await signedInAgain(newAdministrator);
    const adminQueue = await getAdminProviderQueue(new Request("http://localhost/api/admin/providers", {
      headers: { authorization: `Bearer ${newAdminSession.token}` },
    }));
    expect(adminQueue.status).toBe(200);
    expect((await db.collection("providers").doc(provider.uid).get()).data()?.status).toBe("verified");
    expect((await db.collection("services").doc(`${provider.uid}_electrician`).get()).data()?.active).toBe(true);

    const favouriteResponse = await request(saveFavourite, customer, { providerId: provider.uid });
    expect(favouriteResponse.status).toBe(201);
    expect((await db.collection("favourites").doc(`${customer.uid}_${provider.uid}`).get()).exists).toBe(true);
    const bookingResponse = await request(createBooking, customer, bookingRequest);
    expect(bookingResponse.status).toBe(201);
    const booking = await bookingResponse.json() as { bookingId: string; status: string };
    expect(booking.status).toBe("pending");
    expect((await patchBooking(customer, booking.bookingId, "accepted")).status).toBe(403);
    expect((await patchBooking(provider, booking.bookingId, "accepted")).status).toBe(200);
    expect((await patchBooking(provider, booking.bookingId, "completed")).status).toBe(200);
    expect((await patchBooking(customer, booking.bookingId, "cancelled")).status).toBe(403);
    expect((await db.collection("bookings").doc(booking.bookingId).get()).data()?.status).toBe("completed");
    const submittedReview = await request(submitReview, customer, { bookingId: booking.bookingId, rating: 5, comment: "Professional and punctual service." });
    expect(submittedReview.status).toBe(201);
    expect((await request(submitReview, customer, { bookingId: booking.bookingId, rating: 4, comment: "Duplicate" })).status).toBe(409);
    const reviewQueue = await getAdminReviews(new Request("http://localhost/api/admin/reviews", {
      headers: { authorization: `Bearer ${adminSession.token}` },
    }));
    expect(reviewQueue.status).toBe(200);
    const review = (await reviewQueue.json() as { reviews: Array<{ id: string }> }).reviews.find((item) => item.id === booking.bookingId);
    expect(review).toBeDefined();
    expect((await moderateReview(new Request("http://localhost/api/admin/reviews", {
      method: "PATCH", headers: { authorization: `Bearer ${adminSession.token}`, "content-type": "application/json" },
      body: JSON.stringify({ reviewId: booking.bookingId, published: true }),
    }))).status).toBe(200);
    expect((await db.collection("providers").doc(provider.uid).get()).data()?.rating).toEqual({ average: 5, count: 1 });

    const pendingCancellation = await request(createBooking, customer, bookingRequest);
    const cancellable = await pendingCancellation.json() as { bookingId: string };
    expect((await patchBooking(customer, cancellable.bookingId, "cancelled")).status).toBe(200);
    expect((await db.collection("bookings").doc(cancellable.bookingId).get()).data()?.status).toBe("cancelled");
  }, 30_000);
});
