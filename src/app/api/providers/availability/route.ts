import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function PATCH(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "provider") return NextResponse.json({ error: "A provider account is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const throttle = await consumeRateLimit(db, "provider-availability", user.uid, 30, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);
  let value: unknown;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? (body as Record<string, unknown>).status : undefined;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (value !== "available" && value !== "busy" && value !== "unavailable") {
    return NextResponse.json({ error: "Choose available, busy, or unavailable." }, { status: 400 });
  }
  const ref = db.collection("providers").doc(user.uid);
  const provider = await ref.get();
  if (!provider.exists || provider.data()?.ownerId !== user.uid) return NextResponse.json({ error: "Complete provider onboarding first." }, { status: 404 });
  await ref.update({ availability: { status: value, lastConfirmedAt: Timestamp.now() }, updatedAt: Timestamp.now() });
  return NextResponse.json({ status: value });
}
