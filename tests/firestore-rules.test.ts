import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const runRulesTests = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

runRulesTests("Firestore security rules", () => {
  let environment: RulesTestEnvironment;

  beforeAll(async () => {
    const emulator = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    const [host, rawPort] = emulator.split(":");
    environment = await initializeTestEnvironment({
      projectId: process.env.GCLOUD_PROJECT ?? "demo-kaamconnect",
      firestore: {
        host,
        port: Number(rawPort),
        rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
      },
    });
  });

  beforeEach(async () => {
    await environment.clearFirestore();
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await Promise.all([
        setDoc(doc(db, "users/customer-1"), { role: "customer", displayName: "Customer" }),
        setDoc(doc(db, "users/provider-1"), { role: "provider", displayName: "Provider" }),
        setDoc(doc(db, "providers/provider-1"), { ownerId: "provider-1", status: "pending", published: false }),
        setDoc(doc(db, "providers/provider-verified"), { ownerId: "provider-2", status: "verified", published: true }),
        setDoc(doc(db, "bookings/booking-1"), { customerId: "customer-1", providerId: "provider-1" }),
        setDoc(doc(db, "favourites/customer-1_provider-verified"), { userId: "customer-1", providerId: "provider-verified" }),
        setDoc(doc(db, "usersByEmail/email-hash"), { uid: "customer-1" }),
        setDoc(doc(db, "usersByPhone/phone-hash"), { uid: "customer-1" }),
        setDoc(doc(db, "emailOtpChallenges/challenge-hash"), { verified: false }),
        setDoc(doc(db, "emailOtpRateLimits/email-hash"), { count: 1 }),
        setDoc(doc(db, "emailOtpIpRateLimits/ip-hash"), { count: 1 }),
      ]);
    });
  });

  afterAll(async () => {
    await environment?.cleanup();
  });

  it("allows users to read only their own profile and prevents self-assigned roles", async () => {
    const customer = environment.authenticatedContext("customer-1").firestore();
    const other = environment.authenticatedContext("provider-1").firestore();
    await assertSucceeds(getDoc(doc(customer, "users/customer-1")));
    await assertFails(getDoc(doc(other, "users/customer-1")));
    await assertFails(updateDoc(doc(customer, "users/customer-1"), { role: "admin" }));
    await assertFails(setDoc(doc(customer, "users/customer-1"), { role: "admin" }));
  });

  it("allows public reads only for approved listings and blocks provider self-verification", async () => {
    const anonymous = environment.unauthenticatedContext().firestore();
    const owner = environment.authenticatedContext("provider-1").firestore();
    const admin = environment.authenticatedContext("admin-1", { admin: true }).firestore();
    await assertFails(getDoc(doc(anonymous, "providers/provider-1")));
    await assertSucceeds(getDoc(doc(anonymous, "providers/provider-verified")));
    await assertSucceeds(getDoc(doc(owner, "providers/provider-1")));
    await assertSucceeds(getDoc(doc(admin, "providers/provider-1")));
    await assertSucceeds(getDoc(doc(admin, "users/provider-1")));
    await assertFails(updateDoc(doc(owner, "providers/provider-1"), { status: "verified", published: true }));
  });

  it("denies direct booking writes and restricts reads to participants", async () => {
    const customer = environment.authenticatedContext("customer-1").firestore();
    const provider = environment.authenticatedContext("provider-1").firestore();
    const other = environment.authenticatedContext("other-user").firestore();
    await assertSucceeds(getDoc(doc(customer, "bookings/booking-1")));
    await assertSucceeds(getDoc(doc(provider, "bookings/booking-1")));
    await assertFails(getDoc(doc(other, "bookings/booking-1")));
    await assertFails(setDoc(doc(customer, "bookings/new-booking"), { customerId: "customer-1" }));
    await assertFails(updateDoc(doc(provider, "bookings/booking-1"), { status: "accepted" }));
  });

  it("restricts favourites to their owner and server-mediated writes", async () => {
    const customer = environment.authenticatedContext("customer-1").firestore();
    const other = environment.authenticatedContext("provider-1").firestore();
    await assertSucceeds(getDoc(doc(customer, "favourites/customer-1_provider-verified")));
    await assertFails(getDoc(doc(other, "favourites/customer-1_provider-verified")));
    await assertFails(setDoc(doc(customer, "favourites/new-favourite"), { userId: "customer-1" }));
  });

  it("denies client access to identity indexes, OTP challenges, and OTP rate limits", async () => {
    const customer = environment.authenticatedContext("customer-1").firestore();
    const anonymous = environment.unauthenticatedContext().firestore();
    for (const path of [
      "usersByEmail/email-hash",
      "usersByPhone/phone-hash",
      "emailOtpChallenges/challenge-hash",
      "emailOtpRateLimits/email-hash",
      "emailOtpIpRateLimits/ip-hash",
    ]) {
      await assertFails(getDoc(doc(customer, path)));
      await assertFails(setDoc(doc(customer, path), { uid: "customer-1" }));
      await assertFails(getDoc(doc(anonymous, path)));
    }
  });
});
