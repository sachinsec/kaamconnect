import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { firebaseUnavailableResponse, getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { loadPublishedProvider, saveInteraction, saveRecommendationImpressions } from "@/lib/recommendations/firestore-repository";
import type { InteractionType, UserInteraction } from "@/lib/recommendations/types";
import { clientAddress, consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

const CLIENT_EVENTS = new Set<InteractionType>(["profile_view", "save"]);
const VALID_SECTIONS = new Set(["bestMatches", "projectRecommendations", "similarCustomersBooked", "nearbyAvailable"]);

export async function POST(request: Request) {
  const user = await getServerUser(request);
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const type = value.type;
  const providerId = value.providerId;
  if (type !== "recommendation_impressions" && (typeof type !== "string" || !CLIENT_EVENTS.has(type as InteractionType))) return NextResponse.json({ error: "Unsupported interaction type." }, { status: 400 });
  const db = getFirestoreAdmin();
  if (!db) return firebaseUnavailableResponse();
  const throttle = await consumeRateLimit(db, "interactions", user?.uid ?? clientAddress(request), 120, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);
  const cookieSession = request.headers.get("cookie")?.match(/(?:^|;\s*)kaamconnect_session=([a-zA-Z0-9-]{36})(?:;|$)/)?.[1];
  const sessionHash = cookieSession ? createHash("sha256").update(cookieSession).digest("hex") : null;
  const actorId = user?.uid ?? (sessionHash ? `anonymous:${sessionHash}` : null);
  if (!actorId) return NextResponse.json({ error: "Recommendation session is missing. Refresh the search and try again." }, { status: 401 });

  if (type === "recommendation_impressions") {
    if (typeof value.recommendationId !== "string" || value.recommendationId.length > 128 || value.recommendationId.includes("/") || !Array.isArray(value.items) || value.items.length > 32) return NextResponse.json({ error: "A valid recommendation ID and up to 32 impressions are required." }, { status: 400 });
    const recommendation = await db.collection("recommendations").doc(value.recommendationId).get();
    const record = recommendation.data();
    const belongsToUser = user && record?.userId === user.uid;
    const belongsToAnonymousSession = !user && sessionHash && record?.anonymousSessionHash === sessionHash;
    if (!recommendation.exists || (!belongsToUser && !belongsToAnonymousSession) || !Array.isArray(record?.providerIds)) return NextResponse.json({ error: "Recommendation impression is not valid for this session." }, { status: 403 });
    const now = Date.now();
    const events: UserInteraction[] = [];
    for (const candidate of value.items) {
      const item = candidate && typeof candidate === "object" ? candidate as Record<string, unknown> : {};
      if (typeof item.providerId !== "string" || item.providerId.length > 128 || !record.providerIds.includes(item.providerId) || typeof item.section !== "string" || !VALID_SECTIONS.has(item.section) || typeof item.position !== "number" || !Number.isInteger(item.position) || item.position < 0 || item.position > 100) return NextResponse.json({ error: "An impression item is invalid for this recommendation." }, { status: 400 });
      events.push({ userId: actorId, providerId: item.providerId, type: "recommendation_impression", recommendationId: value.recommendationId, section: item.section, position: item.position, createdAt: now });
    }
    await saveRecommendationImpressions(events);
    return NextResponse.json({ recorded: events.length });
  }

  if (typeof providerId !== "string" || providerId.length < 1 || providerId.length > 128 || providerId.includes("/")) return NextResponse.json({ error: "A valid providerId is required." }, { status: 400 });
  if (type === "save" && !user) return NextResponse.json({ error: "Sign in to save providers." }, { status: 401 });
  if (type === "save" && user?.role !== "customer") return NextResponse.json({ error: "Only customer accounts can save providers." }, { status: 403 });
  const provider = await loadPublishedProvider(providerId);
  if (!provider) return NextResponse.json({ error: "Provider is not available." }, { status: 404 });
  const event: UserInteraction = { userId: actorId, providerId, type: type as InteractionType, categoryIds: provider.serviceCategoryIds, createdAt: Date.now() };
  if (type === "save") {
    if (!user) return NextResponse.json({ error: "Sign in to save providers." }, { status: 401 });
    const action = value.action;
    if (action !== "save" && action !== "remove") return NextResponse.json({ error: "Save action must be save or remove." }, { status: 400 });
    const savedRef = db.collection("users").doc(user.uid).collection("savedProviders").doc(providerId);
    if (action === "save") {
      await savedRef.set({ providerId, createdAt: new Date() });
      await saveInteraction(event);
    } else {
      await savedRef.delete();
    }
    return NextResponse.json({ saved: action === "save" });
  }
  if (type === "recommendation_impression") {
    if (typeof value.recommendationId !== "string" || value.recommendationId.length > 128 || typeof value.section !== "string" || !VALID_SECTIONS.has(value.section) || typeof value.position !== "number" || !Number.isInteger(value.position) || value.position < 0 || value.position > 100) return NextResponse.json({ error: "A valid recommendation, section, and position are required." }, { status: 400 });
    const recommendation = await db.collection("recommendations").doc(value.recommendationId).get();
    const record = recommendation.data();
    const belongsToUser = user && record?.userId === user.uid;
    const belongsToAnonymousSession = !user && sessionHash && record?.anonymousSessionHash === sessionHash;
    if (!recommendation.exists || (!belongsToUser && !belongsToAnonymousSession) || !Array.isArray(record?.providerIds) || !record.providerIds.includes(providerId)) return NextResponse.json({ error: "Recommendation impression is not valid for this session." }, { status: 403 });
    event.recommendationId = value.recommendationId;
    event.section = value.section;
    event.position = value.position;
  }
  await saveInteraction(event);
  return NextResponse.json({ recorded: true }, { status: 201 });
}
