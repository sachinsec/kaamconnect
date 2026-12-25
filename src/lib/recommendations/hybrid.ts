import { collaborativeDataSufficiency, scoreCollaborative } from "./collaborative";
import { contentReasons, scoreContent } from "./content-based";
import type { RecommendationProvider, RecommendationWeights, SearchIntent, UserInteraction } from "./types";

export const DEFAULT_WEIGHTS: RecommendationWeights = { content: 0.4, collaborative: 0.3, context: 0.2, trust: 0.1 };

export function configuredWeights(env: NodeJS.ProcessEnv = process.env): RecommendationWeights {
  const parse = (name: string, fallback: number) => {
    const value = Number(env[name]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return normalizeWeights({
    content: parse("RECOMMENDATION_WEIGHT_CONTENT", DEFAULT_WEIGHTS.content),
    collaborative: parse("RECOMMENDATION_WEIGHT_COLLABORATIVE", DEFAULT_WEIGHTS.collaborative),
    context: parse("RECOMMENDATION_WEIGHT_CONTEXT", DEFAULT_WEIGHTS.context),
    trust: parse("RECOMMENDATION_WEIGHT_TRUST", DEFAULT_WEIGHTS.trust),
  });
}

export function normalizeWeights(weights: RecommendationWeights): RecommendationWeights {
  const total = weights.content + weights.collaborative + weights.context + weights.trust;
  if (total <= 0) return DEFAULT_WEIGHTS;
  return { content: weights.content / total, collaborative: weights.collaborative / total, context: weights.context / total, trust: weights.trust / total };
}

function normalizedQuery(value: string | null | undefined): string { return (value ?? "").trim().toLocaleLowerCase(); }

export function scoreContext(provider: RecommendationProvider, intent: SearchIntent, now = Date.now()): number {
  const locationQuery = normalizedQuery(intent.location);
  let locationScore = 0.5;
  if (locationQuery) {
    const pin = normalizedQuery(provider.location.pincode);
    const district = normalizedQuery(provider.location.district);
    const city = normalizedQuery(provider.location.city);
    const state = normalizedQuery(provider.location.state);
    if (pin && (pin === locationQuery || locationQuery.includes(pin))) locationScore = 1;
    else if (district && (district.includes(locationQuery) || locationQuery.includes(district))) locationScore = 0.82;
    else if (city && (city.includes(locationQuery) || locationQuery.includes(city))) locationScore = 0.68;
    else if (state && (state.includes(locationQuery) || locationQuery.includes(state))) locationScore = 0.38;
    else locationScore = 0.08;
  }
  let availabilityScore = 0.35;
  if (provider.availability.status === "available") {
    const age = provider.availability.lastConfirmedAt === undefined ? Number.POSITIVE_INFINITY : now - provider.availability.lastConfirmedAt;
    availabilityScore = age <= 24 * 60 * 60 * 1000 ? 1 : age <= 7 * 24 * 60 * 60 * 1000 ? 0.62 : 0.32;
  } else if (provider.availability.status === "busy") availabilityScore = 0.18;
  return (locationScore + availabilityScore) / 2;
}

export function scoreTrust(provider: RecommendationProvider): number {
  const verifiedBase = provider.status === "verified" ? 0.68 : 0;
  const count = Math.max(0, provider.rating?.count ?? provider.reviewCount ?? 0);
  if (!count || !provider.rating || !Number.isFinite(provider.rating.average)) return verifiedBase;
  const quality = Math.max(0, Math.min(1, (provider.rating.average - 1) / 4));
  const confidence = count / (count + 12);
  return Math.min(1, verifiedBase + quality * confidence * 0.32);
}

export function rankHybrid(
  providers: RecommendationProvider[],
  intent: SearchIntent,
  events: UserInteraction[],
  userId: string | null,
  options: { weights?: RecommendationWeights; now?: number } = {},
) {
  const configured = normalizeWeights(options.weights ?? DEFAULT_WEIGHTS);
  const sufficiency = userId ? collaborativeDataSufficiency(events) : 0;
  const effective = normalizeWeights({
    ...configured,
    content: configured.content + configured.collaborative * (1 - sufficiency),
    collaborative: configured.collaborative * sufficiency,
  });
  const collaborative = scoreCollaborative(providers.map((provider) => provider.id), userId, events);
  return providers
    .filter((provider) => provider.published && provider.status === "verified" && provider.availability.status !== "unavailable")
    .map((provider) => {
      const content = scoreContent(provider, intent);
      const collaboration = collaborative.get(provider.id) ?? 0;
      const context = scoreContext(provider, intent, options.now);
      const trust = scoreTrust(provider);
      const hasStrongSignal = events.some((event) => event.providerId === provider.id && ["save", "enquiry", "booking_request", "booking_completed", "positive_review"].includes(event.type));
      const recentProvider = provider.createdAt !== undefined && provider.createdAt >= (options.now ?? Date.now()) - 30 * 24 * 60 * 60 * 1000;
      const explorationBoost = !hasStrongSignal ? 0.06 : recentProvider ? 0.025 : 0;
      const reasons = contentReasons(provider, intent);
      if (provider.location.city && intent.location && normalizedQuery(provider.location.city).includes(normalizedQuery(intent.location))) reasons.push(`Located in ${provider.location.city}`);
      if (provider.availability.status === "available" && (provider.availability.lastConfirmedAt ?? 0) >= (options.now ?? Date.now()) - 24 * 60 * 60 * 1000) reasons.push("Availability recently confirmed");
      if (collaboration >= 0.7 && sufficiency >= 0.2) reasons.push("Similar customers engaged with this provider");
      if (provider.status === "verified") reasons.push("Provider verified");
      if (explorationBoost > 0) reasons.push("Included for service fit and balanced discovery");
      return { provider, content, collaborative: collaboration, context, trust, final: Math.min(1, content * effective.content + collaboration * effective.collaborative + context * effective.context + trust * effective.trust + explorationBoost), reasons: reasons.slice(0, 4) };
    })
    .filter((item) => item.content >= 0.08)
    .sort((a, b) => b.final - a.final || b.content - a.content || (a.provider.createdAt ?? 0) - (b.provider.createdAt ?? 0));
}

export function groupedRecommendationIds(scores: ReturnType<typeof rankHybrid>, intent: SearchIntent, eventScores: Map<string, number>) {
  const relevant = new Set([intent.mainCategory, ...intent.relatedCategories].filter((id): id is string => Boolean(id)));
  return {
    bestMatches: scores.slice(0, 8).map((item) => item.provider.id),
    projectRecommendations: scores.filter((item) => [...item.provider.serviceCategoryIds, ...item.provider.services.map((service) => service.categoryId)].some((id) => relevant.has(id))).slice(0, 8).map((item) => item.provider.id),
    similarCustomersBooked: [...scores].filter((item) => (eventScores.get(item.provider.id) ?? 0) > 0).sort((a, b) => (eventScores.get(b.provider.id) ?? 0) - (eventScores.get(a.provider.id) ?? 0)).slice(0, 8).map((item) => item.provider.id),
    nearbyAvailable: intent.location?.trim() ? scores.filter((item) => item.provider.availability.status === "available" && item.context >= 0.6).slice(0, 8).map((item) => item.provider.id) : [],
  };
}
