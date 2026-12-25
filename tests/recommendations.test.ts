import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, getRelatedCategories, validCategoryIds } from "../src/lib/recommendations/categories";
import { scoreContent } from "../src/lib/recommendations/content-based";
import { collaborativeDataSufficiency, scoreCollaborative } from "../src/lib/recommendations/collaborative";
import { rankHybrid, scoreContext, scoreTrust } from "../src/lib/recommendations/hybrid";
import { parseIntent } from "../src/lib/recommendations/intent";
import type { RecommendationProvider, SearchIntent, UserInteraction } from "../src/lib/recommendations/types";

const intent: SearchIntent = { query: "I need a mason for building my house", mainCategory: "mason", projectType: "house_construction", requiredSkills: ["masonry"], relatedCategories: ["construction_labour", "construction_helper", "plumber", "electrician", "painter"], location: "Rampur", language: "en" };

function provider(overrides: Partial<RecommendationProvider> = {}): RecommendationProvider {
  return {
    id: "provider-1", businessName: "Local Mason Works", ownerId: "owner-1", status: "verified", published: true,
    skills: ["masonry", "brickwork"], serviceCategoryIds: ["mason"], services: [{ categoryId: "mason", skills: ["masonry"], description: "Brick and house construction", minPrice: 400 }],
    experienceYears: 8, location: { city: "Rampur", pincode: "244901" }, availability: { status: "available", lastConfirmedAt: 1_700_000_000_000 },
    rating: { average: 4.5, count: 20 }, createdAt: 1_700_000_000_000, ...overrides,
  };
}

describe("category graph and intent validation", () => {
  it("relates house masonry to the stated construction trades", () => {
    const related = getRelatedCategories(["mason"]).map(({ id }) => id);
    expect(related).toEqual(expect.arrayContaining(["construction_labour", "construction_helper", "plumber", "electrician", "painter"]));
  });

  it("keeps Gemini categories constrained to the configured catalog", () => {
    const parsed = parseIntent({ mainCategory: "invented_service", relatedCategories: ["mason", "not-real"], requiredSkills: ["masonry"] }, "Need a house builder", null);
    expect(parsed.mainCategory).toBe("mason");
    expect(parsed.relatedCategories).not.toContain("not-real");
    expect(validCategoryIds(["mason", "invented_service"])).toEqual(["mason"]);
    expect(CATEGORY_BY_ID.has(parsed.mainCategory!)).toBe(true);
  });
});

describe("content-based scoring", () => {
  it("scores directly matching listed skills and categories above unrelated providers", () => {
    const matching = provider();
    const unrelated = provider({ id: "provider-2", serviceCategoryIds: ["gardening"], skills: ["plant care"], services: [{ categoryId: "gardening", description: "Garden maintenance" }] });
    expect(scoreContent(matching, intent)).toBeGreaterThan(scoreContent(unrelated, intent));
  });

  it("uses service price only when a customer supplied a range", () => {
    const withBudget = { ...intent, minPrice: 350, maxPrice: 500 };
    expect(scoreContent(provider(), withBudget)).toBeGreaterThan(scoreContent(provider({ services: [{ categoryId: "mason" }] }), withBudget));
  });
});

describe("collaborative signals", () => {
  const events: UserInteraction[] = [
    { userId: "target", providerId: "seed", type: "booking_completed", createdAt: 1 },
    { userId: "peer", providerId: "seed", type: "booking_completed", createdAt: 2 },
    { userId: "peer", providerId: "candidate", type: "booking_completed", createdAt: 3 },
  ];

  it("propagates a completed-booking item similarity to the candidate", () => {
    const score = scoreCollaborative(["seed", "candidate"], "target", events);
    expect(score.get("candidate")).toBe(1);
    expect(score.get("seed")).toBe(0);
  });

  it("uses no collaborative score without a user history and reports low evidence confidence", () => {
    expect(scoreCollaborative(["candidate"], null, events).get("candidate")).toBe(0);
    expect(collaborativeDataSufficiency(events)).toBeLessThan(0.2);
  });
});

describe("hybrid ranking, trust, and availability", () => {
  it("excludes unpublished and unverified providers", () => {
    const ranked = rankHybrid([provider(), provider({ id: "pending", status: "pending" }), provider({ id: "hidden", published: false })], intent, [], null);
    expect(ranked.map((item) => item.provider.id)).toEqual(["provider-1"]);
  });

  it("increases context for a matching area with recently confirmed availability", () => {
    const now = 1_800_000_000_000;
    const matching = provider({ location: { city: "Rampur" }, availability: { status: "available", lastConfirmedAt: now } });
    const unknown = provider({ id: "unknown", location: { city: "Rampur" }, availability: { status: "unknown" } });
    expect(scoreContext(matching, intent, now)).toBeGreaterThan(scoreContext(unknown, intent, now));
  });

  it("does not create a review score for providers without genuine rating data", () => {
    expect(scoreTrust(provider({ rating: undefined, reviewCount: undefined }))).toBe(0.68);
    expect(scoreTrust(provider({ rating: { average: 4.5, count: 20 } }))).toBeGreaterThan(0.68);
  });

  it("keeps a relevant new provider visible despite sparse interaction history", () => {
    const now = 1_800_000_000_000;
    const established = provider({ id: "established", createdAt: now - 400 * 24 * 60 * 60 * 1000 });
    const newProvider = provider({ id: "new", createdAt: now - 4 * 24 * 60 * 60 * 1000 });
    const events: UserInteraction[] = [{ userId: "customer", providerId: "established", type: "booking_completed", createdAt: now - 1000 }];
    const ranked = rankHybrid([established, newProvider], intent, events, null, { now });
    expect(ranked.find((item) => item.provider.id === "new")?.final).toBeGreaterThan(ranked.find((item) => item.provider.id === "established")?.final ?? 0);
  });
});
