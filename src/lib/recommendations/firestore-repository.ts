import "server-only";
import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { createHash } from "node:crypto";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { validCategoryIds } from "./categories";
import type { InteractionType, ProviderService, RecommendationProvider, UserInteraction } from "./types";

function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" ? value as Record<string, unknown> : {}; }
function text(value: unknown, fallback = ""): string { return typeof value === "string" ? value : fallback; }
function number(value: unknown): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }
function price(value: unknown): number | undefined { const parsed = number(value); return parsed !== undefined && parsed >= 0 ? parsed : undefined; }
function strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
function timestamp(value: unknown): number | undefined {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return number(value);
}

function providerFromDocument(id: string, raw: DocumentData): RecommendationProvider | null {
  const status = raw.status;
  const availability = record(raw.availability);
  const location = record(raw.location);
  const rating = record(raw.rating);
  const services: ProviderService[] = Array.isArray(raw.services) ? raw.services.flatMap((candidate) => {
    const value = record(candidate);
    if (typeof value.categoryId !== "string" || !validCategoryIds([value.categoryId]).length) return [];
    return [{
      categoryId: value.categoryId,
      subcategoryIds: strings(value.subcategoryIds),
      skills: strings(value.skills),
      description: text(value.description),
      ...(price(value.minPrice) === undefined ? {} : { minPrice: price(value.minPrice) }),
      ...(price(value.maxPrice) === undefined ? {} : { maxPrice: price(value.maxPrice) }),
    }];
  }) : [];
  const businessName = text(raw.businessName).trim();
  if (!businessName) return null;
  const reportedAvailability = ["available", "busy", "unavailable"].includes(text(availability.status)) ? availability.status as RecommendationProvider["availability"]["status"] : "unknown";
  const lastConfirmedAt = timestamp(availability.lastConfirmedAt);
  const freshAvailability = lastConfirmedAt !== undefined && lastConfirmedAt >= Date.now() - 24 * 60 * 60 * 1000;
  const availableStatus = freshAvailability ? reportedAvailability : "unknown";
  const ratingAverage = number(rating.average);
  const ratingCount = number(rating.count);
  return {
    id,
    businessName,
    ownerId: text(raw.ownerId),
    ...(text(raw.phone) ? { contactPhone: text(raw.phone) } : {}),
    ...(text(raw.description) ? { description: text(raw.description) } : {}),
    ...(text(raw.profilePhotoUrl).startsWith("https://") ? { profilePhotoUrl: text(raw.profilePhotoUrl) } : {}),
    ...(Array.isArray(raw.portfolioImages) ? { portfolioImages: raw.portfolioImages.filter((url): url is string => typeof url === "string" && url.startsWith("https://")).slice(0, 8) } : {}),
    ...(Array.isArray(raw.workingDays) ? { workingDays: strings(raw.workingDays).slice(0, 7) } : {}),
    ...(text(raw.availableHours) ? { availableHours: text(raw.availableHours) } : {}),
    status: status === "verified" || status === "rejected" || status === "suspended" ? status : "pending",
    published: raw.published === true,
    skills: strings(raw.skills),
    serviceCategoryIds: validCategoryIds(strings(raw.serviceCategoryIds)),
    services,
    ...(number(raw.experienceYears) === undefined ? {} : { experienceYears: number(raw.experienceYears) }),
    location: { city: text(location.city) || undefined, district: text(location.district) || undefined, state: text(location.state) || undefined, pincode: text(location.pincode) || undefined, geohash: text(location.geohash) || undefined },
    serviceRadiusKm: number(raw.serviceRadiusKm),
    availability: { status: availableStatus, ...(lastConfirmedAt === undefined ? {} : { lastConfirmedAt }) },
    ...(ratingAverage === undefined || ratingAverage < 1 || ratingAverage > 5 || ratingCount === undefined || ratingCount < 1 ? {} : { rating: { average: ratingAverage, count: ratingCount } }),
    reviewCount: number(raw.reviewCount),
    createdAt: timestamp(raw.createdAt),
  };
}

export async function loadPublishedProviders(limit = 2500): Promise<RecommendationProvider[] | null> {
  const db = getFirestoreAdmin();
  if (!db) return null;
  const snapshot = await db.collection("providers").where("published", "==", true).where("status", "==", "verified").limit(Math.min(2500, Math.max(1, limit))).get();
  return snapshot.docs.map((document) => providerFromDocument(document.id, document.data())).filter((provider): provider is RecommendationProvider => provider !== null);
}

export async function loadPublishedProvider(providerId: string): Promise<RecommendationProvider | null> {
  const db = getFirestoreAdmin();
  if (!db) return null;
  const snapshot = await db.collection("providers").doc(providerId).get();
  if (!snapshot.exists) return null;
  const provider = providerFromDocument(snapshot.id, snapshot.data() ?? {});
  return provider?.published && provider.status === "verified" ? provider : null;
}

export async function loadInteractions(userId: string | null): Promise<UserInteraction[]> {
  const db = getFirestoreAdmin();
  if (!db) return [];
  const cutoff = Timestamp.fromMillis(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const snapshot = await db.collection("interactions").where("createdAt", ">=", cutoff).orderBy("createdAt", "desc").limit(5000).get();
  return snapshot.docs.flatMap((document) => {
    const raw = document.data();
    const type = raw.type as InteractionType;
    if (typeof raw.userId !== "string" || typeof raw.providerId !== "string" || typeof raw.createdAt?.toMillis !== "function") return [];
    if (!["profile_view", "save", "enquiry", "booking_request", "booking_completed", "positive_review", "cancellation", "complaint", "recommendation_impression"].includes(type)) return [];
    return [{ userId: raw.userId, providerId: raw.providerId, type, categoryIds: strings(raw.categoryIds), createdAt: raw.createdAt.toMillis(), outcome: raw.outcome, recommendationId: text(raw.recommendationId) || undefined, section: text(raw.section) || undefined, position: number(raw.position) }];
  }).filter((event) => !userId || event.userId !== userId || event.type !== "recommendation_impression");
}

export async function writeSearchHistory(userId: string, query: string, categoryIds: string[], location: string | null): Promise<void> {
  const db = getFirestoreAdmin();
  if (!db) return;
  await db.collection("searchHistory").add({ userId, query: query.slice(0, 500), categoryIds, location: location?.slice(0, 120) ?? null, createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + 90 * 24 * 60 * 60 * 1000) });
}

export async function saveRecommendation(userId: string | null, categoryIds: string[], providerIds: string[], anonymousSessionHash?: string): Promise<string | null> {
  const db = getFirestoreAdmin();
  if (!db) return null;
  const ref = await db.collection("recommendations").add({ userId, ...(anonymousSessionHash ? { anonymousSessionHash } : {}), categoryIds, providerIds: providerIds.slice(0, 32), algorithmVersion: "hybrid-v1", createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000) });
  return ref.id;
}

export function getRecommendationRef(id: string) {
  const db = getFirestoreAdmin();
  return db ? db.collection("recommendations").doc(id) : null;
}

export async function saveInteraction(event: UserInteraction): Promise<void> {
  const db = getFirestoreAdmin();
  if (!db) throw new Error("Firebase Admin is not configured");
  const { createdAt, ...rest } = event;
  if (event.type === "profile_view") {
    const day = Math.floor(createdAt / (24 * 60 * 60 * 1000));
    const id = `view_${createHash("sha256").update(`${event.userId}:${event.providerId}:${day}`).digest("hex")}`;
    await db.collection("interactions").doc(id).set({ ...rest, createdAt: Timestamp.fromMillis(createdAt), expiresAt: Timestamp.fromMillis(createdAt + 90 * 24 * 60 * 60 * 1000) });
    return;
  }
  await db.collection("interactions").add({ ...rest, createdAt: Timestamp.fromMillis(createdAt), expiresAt: Timestamp.fromMillis(createdAt + 90 * 24 * 60 * 60 * 1000) });
}

export async function saveRecommendationImpressions(events: UserInteraction[]): Promise<void> {
  const db = getFirestoreAdmin();
  if (!db) throw new Error("Firebase Admin is not configured");
  const batch = db.batch();
  for (const event of events) {
    const key = `${event.recommendationId}:${event.section}:${event.position}:${event.providerId}`;
    const id = `imp_${createHash("sha256").update(key).digest("hex")}`;
    const { createdAt, ...rest } = event;
    batch.set(db.collection("interactions").doc(id), { ...rest, createdAt: Timestamp.fromMillis(createdAt), expiresAt: Timestamp.fromMillis(createdAt + 90 * 24 * 60 * 60 * 1000) }, { merge: false });
  }
  await batch.commit();
}

