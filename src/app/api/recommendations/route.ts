import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { firebaseUnavailableResponse, getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { CATEGORY_BY_ID, getRelatedCategories, validCategoryIds } from "@/lib/recommendations/categories";
import { itemSimilarityScores } from "@/lib/recommendations/collaborative";
import { loadInteractions, loadPublishedProviders, saveRecommendation, writeSearchHistory } from "@/lib/recommendations/firestore-repository";
import { parseIntent } from "@/lib/recommendations/intent";
import { configuredWeights, groupedRecommendationIds, rankHybrid } from "@/lib/recommendations/hybrid";
import { clientAddress, consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  if (typeof value.query !== "string" || value.query.trim().length < 2 || value.query.length > 500) return NextResponse.json({ error: "Enter a search between 2 and 500 characters." }, { status: 400 });
  if (value.location !== undefined && value.location !== null && (typeof value.location !== "string" || value.location.length > 120)) return NextResponse.json({ error: "Location must be at most 120 characters." }, { status: 400 });
  const query = value.query.trim();
  const location = typeof value.location === "string" ? value.location.trim() || null : null;
  const user = await getServerUser(request);
  const db = getFirestoreAdmin();
  if (!db) return firebaseUnavailableResponse();
  const throttle = await consumeRateLimit(db, "recommendations", user?.uid ?? clientAddress(request), 60, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);
  const rawIntent = value.intent && typeof value.intent === "object" ? value.intent : {};
  const intent = parseIntent(rawIntent, query, location);
  const categories = validCategoryIds([intent.mainCategory, ...intent.relatedCategories]);
  const rawFilters = value.filters && typeof value.filters === "object" ? value.filters as Record<string, unknown> : {};
  const categoryFilter = rawFilters.categoryId === undefined || rawFilters.categoryId === "" ? null : validCategoryIds([rawFilters.categoryId])[0] ?? null;
  const maxBudget = rawFilters.maxBudget === undefined || rawFilters.maxBudget === "" ? null : rawFilters.maxBudget;
  const availableOnly = rawFilters.availableOnly === true;
  if ((rawFilters.categoryId !== undefined && rawFilters.categoryId !== "" && !categoryFilter) ||
      (maxBudget !== null && (typeof maxBudget !== "number" || !Number.isFinite(maxBudget) || maxBudget < 0 || maxBudget > 10_000_000)) ||
      (rawFilters.availableOnly !== undefined && typeof rawFilters.availableOnly !== "boolean")) {
    return NextResponse.json({ error: "One or more provider filters are invalid." }, { status: 400 });
  }
  intent.relatedCategories = [...new Set([...intent.relatedCategories, ...getRelatedCategories(intent.mainCategory ? [intent.mainCategory] : [], 8).map((category) => category.id)])].filter((id) => id !== intent.mainCategory).slice(0, 8);

  try {
    const providers = await loadPublishedProviders();
    if (!providers) return firebaseUnavailableResponse();
    const cookieSession = request.headers.get("cookie")?.match(/(?:^|;\s*)kaamconnect_session=([a-zA-Z0-9-]{36})(?:;|$)/)?.[1];
    const anonymousSessionId = cookieSession ?? randomUUID();
    const anonymousSessionHash = createHash("sha256").update(anonymousSessionId).digest("hex");
    const events = await loadInteractions(user?.uid ?? null);
    const allScores = rankHybrid(providers, intent, events, user?.uid ?? null, { weights: configuredWeights() });
    const locationNeedle = location?.toLocaleLowerCase() ?? "";
    const scores = allScores.filter((score) => {
      if (categoryFilter && !score.provider.serviceCategoryIds.includes(categoryFilter)) return false;
      if (locationNeedle) {
        const values = [score.provider.location.city, score.provider.location.district, score.provider.location.state, score.provider.location.pincode];
        if (!values.some((item) => item?.toLocaleLowerCase().includes(locationNeedle))) return false;
      }
      if (typeof maxBudget === "number") {
        const prices = score.provider.services.filter((service) => service.minPrice !== undefined || service.maxPrice !== undefined);
        if (!prices.some((service) => (service.minPrice ?? 0) <= maxBudget && (service.maxPrice ?? service.minPrice ?? 0) <= maxBudget)) return false;
      }
      if (availableOnly && (score.provider.availability.status !== "available" ||
          score.provider.availability.lastConfirmedAt === undefined ||
          score.provider.availability.lastConfirmedAt < Date.now() - 24 * 60 * 60 * 1000)) return false;
      return true;
    });
    const similarScores = itemSimilarityScores(providers.map((provider) => provider.id), events, intent);
    const groupIds = groupedRecommendationIds(scores, intent, similarScores);
    const allIds = [...new Set([...groupIds.bestMatches, ...groupIds.projectRecommendations, ...groupIds.similarCustomersBooked, ...groupIds.nearbyAvailable])];
    let recId: string | null = null;
    try { recId = await saveRecommendation(user?.uid ?? null, categories, allIds, user ? undefined : anonymousSessionHash); }
    catch { console.warn("Recommendation impression tracking is unavailable"); }
    if (user) {
      try { await writeSearchHistory(user.uid, query, categories, location); }
      catch { console.warn("Search history write is unavailable"); }
    }
    const providerById = new Map(scores.map((score) => [score.provider.id, score]));
    const idsAsResults = (ids: string[]) => ids.map((id) => providerById.get(id)).filter((score): score is NonNullable<typeof score> => Boolean(score)).map((score) => ({
      id: score.provider.id,
      businessName: score.provider.businessName,
      verified: score.provider.status === "verified",
      skills: score.provider.skills,
      serviceCategoryIds: score.provider.serviceCategoryIds,
      services: score.provider.services.map((service) => ({ categoryId: service.categoryId, subcategoryIds: service.subcategoryIds ?? [], skills: service.skills ?? [], description: service.description ?? "", ...(service.minPrice === undefined ? {} : { minPrice: service.minPrice }), ...(service.maxPrice === undefined ? {} : { maxPrice: service.maxPrice }) })),
      location: score.provider.location,
      availability: (() => {
        const lastConfirmedAt = score.provider.availability.lastConfirmedAt;
        const fresh = lastConfirmedAt !== undefined && lastConfirmedAt >= Date.now() - 24 * 60 * 60 * 1000;
        return { status: fresh ? score.provider.availability.status : score.provider.availability.status === "unavailable" ? "unavailable" : "unknown", ...(lastConfirmedAt === undefined ? {} : { lastConfirmedAt }) };
      })(),
      ...(score.provider.rating ? { rating: score.provider.rating } : {}),
      score: Number(score.final.toFixed(4)),
      whyRecommended: score.reasons,
    }));
    const response = NextResponse.json({
      algorithmVersion: "hybrid-v1",
      recommendationId: recId,
      intent,
      relatedCategories: intent.relatedCategories.map((id) => CATEGORY_BY_ID.get(id)).filter((category): category is NonNullable<typeof category> => Boolean(category)).map(({ id, label, hindiLabel }) => ({ id, label, hindiLabel })),
      sections: {
        bestMatches: idsAsResults(groupIds.bestMatches),
        projectRecommendations: idsAsResults(groupIds.projectRecommendations),
        similarCustomersBooked: idsAsResults(groupIds.similarCustomersBooked),
        nearbyAvailable: idsAsResults(groupIds.nearbyAvailable),
      },
      notice: providers.length === 0 ? "No verified provider listings are available for search yet." : undefined,
    });
    if (!cookieSession && !user) response.cookies.set("kaamconnect_session", anonymousSessionId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 });
    return response;
  } catch (error) {
    console.error("Recommendation search failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Could not load service recommendations right now." }, { status: 503 });
  }
}
