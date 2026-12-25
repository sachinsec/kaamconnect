import { NextResponse } from "next/server";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";

export async function GET(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Authorized administrator access is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const snapshot = await db.collection("providers").where("status", "==", "pending").limit(100).get();
  return NextResponse.json({ providers: snapshot.docs.filter((document) => document.data().onboardingComplete === true).map((document) => {
    const data = { ...document.data() };
    delete data.ownerId;
    return { id: document.id, ...data };
  }) });
}

export async function PATCH(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Authorized administrator access is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const providerId = value.providerId;
  const decision = value.decision;
  if (typeof providerId !== "string" || !providerId || providerId.length > 128 || providerId.includes("/") || (decision !== "approve" && decision !== "reject")) {
    return NextResponse.json({ error: "A valid providerId and approve/reject decision are required." }, { status: 400 });
  }
  const ref = db.collection("providers").doc(providerId);
  const status = decision === "approve" ? "verified" : "rejected";
  try {
    await db.runTransaction(async (transaction) => {
      const provider = await transaction.get(ref);
      if (!provider.exists || provider.data()?.status !== "pending" || provider.data()?.onboardingComplete !== true) throw new Error("PROVIDER_NOT_PENDING");
      const services = await transaction.get(db.collection("services").where("providerId", "==", providerId));
      transaction.update(ref, { status, published: decision === "approve", reviewedBy: user.uid, reviewedAt: new Date(), updatedAt: new Date() });
      services.docs.forEach((service) => transaction.update(service.ref, { active: decision === "approve", updatedAt: new Date() }));
    });
  } catch (error) {
    if (error instanceof Error && error.message === "PROVIDER_NOT_PENDING") return NextResponse.json({ error: "Pending provider profile not found." }, { status: 404 });
    console.error("Provider review failed", error);
    return NextResponse.json({ error: "Could not review provider application." }, { status: 500 });
  }
  return NextResponse.json({ providerId, status });
}
