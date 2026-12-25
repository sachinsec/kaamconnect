import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { saveInteraction } from "@/lib/recommendations/firestore-repository";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "customer") return NextResponse.json({ error: "Sign in with a customer account to review a completed booking." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const throttle = await consumeRateLimit(db, "review-create", user.uid, 10, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);

  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const bookingId = value.bookingId;
  const rating = value.rating;
  const comment = typeof value.comment === "string" ? value.comment.trim() : "";
  if (typeof bookingId !== "string" || !bookingId || bookingId.length > 128 || bookingId.includes("/")
    || typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5
    || comment.length > 1000) {
    return NextResponse.json({ error: "Provide a valid completed booking, a rating from 1 to 5, and a comment of at most 1,000 characters." }, { status: 400 });
  }

  const bookingRef = db.collection("bookings").doc(bookingId);
  const reviewRef = db.collection("reviews").doc(bookingId);
  let providerId = "";
  try {
    await db.runTransaction(async (transaction) => {
      const bookingSnapshot = await transaction.get(bookingRef);
      if (!bookingSnapshot.exists) throw new Error("BOOKING_NOT_FOUND");
      const booking = bookingSnapshot.data()!;
      if (booking.customerId !== user.uid) throw new Error("BOOKING_NOT_OWNED");
      if (booking.status !== "completed") throw new Error("BOOKING_NOT_COMPLETED");
      if (booking.reviewId || (await transaction.get(reviewRef)).exists) throw new Error("REVIEW_EXISTS");
      if (typeof booking.providerId !== "string" || !booking.providerId || booking.providerId.includes("/")) throw new Error("INVALID_PROVIDER");

      const providerRef = db.collection("providers").doc(booking.providerId);
      const providerSnapshot = await transaction.get(providerRef);
      if (!providerSnapshot.exists) throw new Error("PROVIDER_NOT_FOUND");
      const now = Timestamp.now();
      providerId = booking.providerId;
      transaction.create(reviewRef, {
        bookingId,
        customerId: user.uid,
        providerId,
        rating,
        comment,
        published: false,
        moderationStatus: "pending",
        createdAt: now,
      });
      transaction.update(bookingRef, { reviewId: bookingId, updatedAt: now });
      transaction.update(providerRef, { updatedAt: now });
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "BOOKING_NOT_FOUND" || code === "PROVIDER_NOT_FOUND") return NextResponse.json({ error: "Completed booking not found." }, { status: 404 });
    if (code === "BOOKING_NOT_OWNED") return NextResponse.json({ error: "You can only review your own booking." }, { status: 403 });
    if (code === "BOOKING_NOT_COMPLETED") return NextResponse.json({ error: "A review is available after the booking is completed." }, { status: 409 });
    if (code === "REVIEW_EXISTS") return NextResponse.json({ error: "This booking already has a review." }, { status: 409 });
    console.error("Review submission failed", code || "unknown");
    return NextResponse.json({ error: "Could not submit this review." }, { status: 500 });
  }

  try {
    if (rating >= 4) await saveInteraction({ userId: user.uid, providerId, type: "positive_review", categoryIds: [], bookingId, createdAt: Date.now() });
  } catch {
    console.warn("Review submitted but recommendation interaction tracking failed");
  }
  return NextResponse.json({ bookingId, submitted: true }, { status: 201 });
}
