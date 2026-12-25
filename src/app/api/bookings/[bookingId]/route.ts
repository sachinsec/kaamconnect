import { NextResponse } from "next/server";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { saveInteraction } from "@/lib/recommendations/firestore-repository";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function PATCH(request: Request, context: RouteContext<"/api/bookings/[bookingId]">) {
  const user = await getServerUser(request);
  if (!user || user.role === "admin") return NextResponse.json({ error: "Sign in with a customer or provider account." }, { status: 403 });
  const { bookingId } = await context.params;
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const throttle = await consumeRateLimit(db, "booking-transition", user.uid, 30, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);
  let status: unknown;
  try {
    const body: unknown = await request.json();
    status = body && typeof body === "object" ? (body as Record<string, unknown>).status : undefined;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (status !== "accepted" && status !== "rejected" && status !== "cancelled" && status !== "completed") {
    return NextResponse.json({ error: "Unsupported booking status." }, { status: 400 });
  }
  const ref = db.collection("bookings").doc(bookingId);
  let bookingCustomerId = "";
  let bookingProviderId = "";
  try {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new Error("BOOKING_NOT_FOUND");
      const booking = snapshot.data()!;
      bookingCustomerId = booking.customerId;
      bookingProviderId = booking.providerId;
      let allowed = false;
      if (user.role === "provider" && booking.providerId === user.uid) {
        allowed = (booking.status === "pending" && (status === "accepted" || status === "rejected")) ||
          (booking.status === "accepted" && status === "completed");
      } else if (user.role === "customer" && booking.customerId === user.uid) {
        allowed = (booking.status === "pending" || booking.status === "accepted") && status === "cancelled";
      }
      if (!allowed) throw new Error("BOOKING_TRANSITION_NOT_ALLOWED");
      transaction.update(ref, { status, updatedAt: new Date() });
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "BOOKING_NOT_FOUND") return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (message === "BOOKING_TRANSITION_NOT_ALLOWED") return NextResponse.json({ error: "This booking status change is not allowed." }, { status: 403 });
    console.error("Booking status update failed", error);
    return NextResponse.json({ error: "Could not update booking." }, { status: 500 });
  }
  if (status === "completed" || status === "cancelled") {
    try {
      await saveInteraction({
        userId: bookingCustomerId,
        providerId: bookingProviderId,
        type: status === "completed" ? "booking_completed" : "cancellation",
        bookingId,
        ...(status === "cancelled" ? { outcome: "customer_cancelled" as const } : {}),
        createdAt: Date.now(),
      });
    } catch (error) {
      console.error("Booking updated but recommendation interaction tracking failed", error);
    }
  }
  return NextResponse.json({ status });
}
