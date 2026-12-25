import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser, isValidDate } from "@/lib/firebase/server-auth";
import { CATEGORY_BY_ID } from "@/lib/recommendations/categories";
import type { BookingRecord } from "@/lib/marketplace/types";
import { saveInteraction } from "@/lib/recommendations/firestore-repository";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function GET(request: Request) {
  const user = await getServerUser(request);
  if (!user) return NextResponse.json({ error: "Sign in to view bookings." }, { status: 401 });
  if (user.role === "admin") return NextResponse.json({ error: "Bookings are not available in this view." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const field = user.role === "customer" ? "customerId" : "providerId";
  const snapshot = await db.collection("bookings").where(field, "==", user.uid).limit(100).get();
  const bookings = snapshot.docs.sort((a, b) => {
    const aTime = a.data().createdAt instanceof Timestamp ? (a.data().createdAt as Timestamp).toMillis() : 0;
    const bTime = b.data().createdAt instanceof Timestamp ? (b.data().createdAt as Timestamp).toMillis() : 0;
    return bTime - aTime;
  }).map((document) => ({ id: document.id, ...document.data() }));
  return NextResponse.json({ bookings });
}

export async function POST(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "customer") return NextResponse.json({ error: "Sign in with a customer account to request a booking." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const throttle = await consumeRateLimit(db, "booking-create", user.uid, 10, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const providerId = typeof value.providerId === "string" ? value.providerId : "";
  const serviceId = typeof value.serviceId === "string" ? value.serviceId : "";
  const description = typeof value.description === "string" ? value.description.trim() : "";
  const requestedDate = value.requestedDate;
  const requestedTime = typeof value.requestedTime === "string" ? value.requestedTime : "";
  const address = typeof value.address === "string" ? value.address.trim() : "";
  const budget = value.budget;
  if (
    !providerId || providerId.length > 128 || providerId.includes("/") || !serviceId || serviceId.length > 256 || serviceId.includes("/") ||
    description.length < 10 || description.length > 1000 || !isValidDate(requestedDate) ||
    requestedDate < new Date().toISOString().slice(0, 10) || !/^\d{2}:\d{2}$/.test(requestedTime) ||
    Number(requestedTime.slice(0, 2)) > 23 || Number(requestedTime.slice(3)) > 59 ||
    address.length < 5 || address.length > 500 || typeof budget !== "number" ||
    !Number.isFinite(budget) || budget < 0 || budget > 10_000_000
  ) return NextResponse.json({ error: "Enter a service, valid future date and time, address, description, and budget." }, { status: 400 });

  const [provider, service] = await Promise.all([
    db.collection("providers").doc(providerId).get(),
    db.collection("services").doc(serviceId).get(),
  ]);
  const providerData = provider.data();
  if (!provider.exists || providerData?.status !== "verified" || providerData.published !== true ||
      !service.exists || service.data()?.providerId !== providerId || service.data()?.active !== true ||
      typeof service.data()?.categoryId !== "string" || !CATEGORY_BY_ID.has(service.data()!.categoryId)) {
    return NextResponse.json({ error: "This service is not currently available for booking." }, { status: 404 });
  }
  const booking: Omit<BookingRecord, "id"> = {
    customerId: user.uid,
    providerId,
    serviceId,
    serviceCategoryId: service.data()!.categoryId,
    description,
    requestedDate,
    requestedTime,
    address,
    budget,
    status: "pending",
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
  const ref = await db.collection("bookings").add(booking);
  try {
    await saveInteraction({
      userId: user.uid,
      providerId,
      type: "booking_request",
      categoryIds: [service.data()!.categoryId],
      bookingId: ref.id,
      createdAt: Date.now(),
    });
  } catch (error) {
    console.error("Booking request saved but recommendation interaction tracking failed", error);
  }
  return NextResponse.json({ bookingId: ref.id, status: booking.status }, { status: 201 });
}
