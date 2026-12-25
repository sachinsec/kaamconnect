import type { InteractionType, RecommendationProvider, SearchIntent, UserInteraction } from "./types";

export const INTERACTION_WEIGHTS: Readonly<Record<InteractionType, number>> = {
  profile_view: 0.25,
  save: 1.5,
  enquiry: 1.1,
  booking_request: 1.25,
  booking_completed: 2.4,
  positive_review: 2.0,
  cancellation: -0.5,
  complaint: -1.5,
  recommendation_impression: 0,
};

function eventWeight(event: UserInteraction): number {
  let value = INTERACTION_WEIGHTS[event.type];
  if (event.type === "cancellation") {
    if (event.outcome === "provider_cancelled") value = -1.25;
    else if (event.outcome === "customer_cancelled") value = -0.2;
    else value = -0.5;
  }
  if (event.type === "complaint" && event.outcome === "resolved") value *= 0.35;
  if (event.type === "complaint" && event.outcome === "unresolved") value *= 1.4;
  return value;
}

function userItemMatrix(events: UserInteraction[]): Map<string, Map<string, number>> {
  const matrix = new Map<string, Map<string, number>>();
  for (const event of events) {
    const items = matrix.get(event.userId) ?? new Map<string, number>();
    items.set(event.providerId, Math.max(-3, Math.min(4, (items.get(event.providerId) ?? 0) + eventWeight(event))));
    matrix.set(event.userId, items);
  }
  return matrix;
}

function cosineSimilarity(left: Map<string, number>, right: Map<string, number>): number {
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (const [id, value] of left) {
    leftMagnitude += value * value;
    dot += value * (right.get(id) ?? 0);
  }
  for (const value of right.values()) rightMagnitude += value * value;
  if (!leftMagnitude || !rightMagnitude) return 0;
  return dot / Math.sqrt(leftMagnitude * rightMagnitude);
}

/** Item-based CF: propagate a user's weighted provider interactions through item cosine similarity. */
export function scoreCollaborative(
  candidateProviderIds: string[],
  userId: string | null,
  events: UserInteraction[],
  options: { maxEvents?: number } = {},
): Map<string, number> {
  const scores = new Map(candidateProviderIds.map((id) => [id, 0]));
  if (!userId || events.length < 2) return scores;
  const boundedEvents = events.slice(-Math.max(1, options.maxEvents ?? 5000));
  const matrix = userItemMatrix(boundedEvents);
  const target = matrix.get(userId);
  if (!target?.size) return scores;

  const raw = new Map<string, number>();
  for (const candidateId of candidateProviderIds) {
    const candidate = new Map<string, number>();
    for (const [otherUser, items] of matrix) {
      if (otherUser !== userId) {
        const signal = items.get(candidateId);
        if (signal) candidate.set(otherUser, signal);
      }
    }
    let prediction = 0;
    let similarityMass = 0;
    for (const [seedProviderId, seedScore] of target) {
      if (seedProviderId === candidateId) continue;
      const seed = new Map<string, number>();
      for (const [otherUser, items] of matrix) {
        if (otherUser !== userId) {
          const signal = items.get(seedProviderId);
          if (signal) seed.set(otherUser, signal);
        }
      }
      const similarity = Math.max(0, cosineSimilarity(seed, candidate));
      if (similarity > 0) {
        prediction += similarity * seedScore;
        similarityMass += similarity;
      }
    }
    raw.set(candidateId, similarityMass ? prediction / similarityMass : 0);
  }
  const maxPositive = Math.max(0, ...raw.values());
  if (!maxPositive) return scores;
  for (const [id, value] of raw) scores.set(id, Math.max(0, Math.min(1, value / maxPositive)));
  return scores;
}

export function itemSimilarityScores(
  candidateProviderIds: string[],
  events: UserInteraction[],
  intent?: SearchIntent,
): Map<string, number> {
  const relevantIds = intent ? new Set([intent.mainCategory, ...intent.relatedCategories].filter((id): id is string => Boolean(id))) : null;
  const scoped = relevantIds ? events.filter((event) => (event.categoryIds ?? []).some((id) => relevantIds.has(id))) : events;
  // Aggregate category-proximate real interactions as a population prior. This powers the
  // “similar customers also booked” lane without pretending an individual user history exists.
  const users = [...new Set(scoped.map((event) => event.userId))];
  if (users.length < 2) return new Map(candidateProviderIds.map((id) => [id, 0]));
  const aggregated = scoped;
  const scores = new Map(candidateProviderIds.map((id) => [id, 0]));
  const candidateSignals = new Map<string, Set<string>>();
  for (const id of candidateProviderIds) {
    candidateSignals.set(id, new Set(aggregated.filter((event) => event.providerId === id && event.type === "booking_completed").map((event) => event.userId)));
  }
  const targetSignals = new Map<string, Set<string>>();
  for (const event of aggregated) {
    if (event.type === "booking_completed") {
      const set = targetSignals.get(event.providerId) ?? new Set<string>(); set.add(event.userId); targetSignals.set(event.providerId, set);
    }
  }
  const raw = new Map<string, number>();
  for (const candidate of candidateProviderIds) {
    let score = 0;
    for (const [seed, seedUsers] of targetSignals) {
      if (seed === candidate) continue;
      const candidateUsers = candidateSignals.get(candidate) ?? new Set();
      const intersection = [...seedUsers].filter((id) => candidateUsers.has(id)).length;
      if (intersection) score += intersection / Math.sqrt(seedUsers.size * candidateUsers.size);
    }
    raw.set(candidate, score);
  }
  const maximum = Math.max(0, ...raw.values());
  if (maximum) for (const [id, value] of raw) scores.set(id, value / maximum);
  return scores;
}

export function collaborativeDataSufficiency(events: UserInteraction[]): number {
  const uniqueUsers = new Set(events.map((event) => event.userId)).size;
  const actionable = events.filter((event) => event.type === "save" || event.type === "booking_request" || event.type === "booking_completed" || event.type === "positive_review").length;
  return Math.max(0, Math.min(1, Math.min(uniqueUsers / 20, actionable / 50)));
}

export function isKnownProvider(provider: RecommendationProvider): boolean { return Boolean(provider.id && provider.businessName); }
