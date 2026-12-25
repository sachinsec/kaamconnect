import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";

export async function GET(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Authorized administrator access is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const snapshot = await db.collection("reviews").where("moderationStatus", "==", "pending").limit(100).get();
  return NextResponse.json({ reviews: snapshot.docs.map((document) => ({ id: document.id, ...document.data() })) });
}

export async function PATCH(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Authorized administrator access is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof value.reviewId !== "string" || !value.reviewId || value.reviewId.length > 128 || value.reviewId.includes("/") || typeof value.published !== "boolean") {
    return NextResponse.json({ error: "A valid reviewId and published decision are required." }, { status: 400 });
  }
  const ref = db.collection("reviews").doc(value.reviewId);
  try {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new Error("REVIEW_NOT_FOUND");
      const review = snapshot.data()!;
      const providerId = review.providerId;
      const rating = review.rating;
      if (typeof providerId !== "string" || typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error("INVALID_REVIEW");
      if (review.moderationStatus !== "pending" && review.published === value.published) return;
      const providerRef = db.collection("providers").doc(providerId);
      const providerSnapshot = await transaction.get(providerRef);
      if (!providerSnapshot.exists) throw new Error("PROVIDER_NOT_FOUND");
      const provider = providerSnapshot.data()!;
      const current = provider.rating && typeof provider.rating === "object" ? provider.rating as Record<string, unknown> : {};
      const count = typeof current.count === "number" && Number.isInteger(current.count) && current.count > 0 ? current.count : 0;
      const average = typeof current.average === "number" && Number.isFinite(current.average) && count > 0 ? current.average : 0;
      const nextCount = Math.max(0, count + (value.published ? 1 : -1));
      const nextTotal = Math.max(0, average * count + (value.published ? rating : -rating));
      transaction.update(ref, { published: value.published, moderationStatus: value.published ? "approved" : "rejected", moderatedBy: user.uid, moderatedAt: Timestamp.now() });
      transaction.set(providerRef, { rating: { average: nextCount ? Number((nextTotal / nextCount).toFixed(2)) : 0, count: nextCount }, reviewCount: nextCount, updatedAt: Timestamp.now() }, { merge: true });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "REVIEW_NOT_FOUND") return NextResponse.json({ error: "Review not found." }, { status: 404 });
    console.error("Review moderation failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Could not moderate this review." }, { status: 500 });
  }
  return NextResponse.json({ reviewId: value.reviewId, published: value.published });
}
