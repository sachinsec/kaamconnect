import { CATEGORY_BY_ID } from "./categories";
import type { ProviderScore, RecommendationProvider, SearchIntent } from "./types";

const STOP_WORDS = new Set(["the", "a", "an", "and", "or", "for", "to", "in", "of", "my", "need", "want", "please", "help", "with", "i", "me", "is", "it", "को", "का", "की", "है", "मुझे", "और", "एक", "में", "के", "से"]);

function tokens(value: string): string[] {
  return value.toLocaleLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu)?.filter((token) => token.length > 1 && !STOP_WORDS.has(token)) ?? [];
}

function textSimilarity(query: string, candidate: string): number {
  const queryTokens = new Set(tokens(query));
  const candidateTokens = new Set(tokens(candidate));
  if (!queryTokens.size || !candidateTokens.size) return 0;
  const overlap = [...queryTokens].filter((token) => candidateTokens.has(token)).length;
  return overlap / Math.sqrt(queryTokens.size * candidateTokens.size);
}

function categoryRelevance(provider: RecommendationProvider, intent: SearchIntent): number {
  const main = intent.mainCategory;
  const wanted = new Set([...(main ? [main] : []), ...intent.relatedCategories]);
  if (!wanted.size) return 0;
  let best = 0;
  const offeredCategoryIds = new Set([...provider.serviceCategoryIds, ...provider.services.map((service) => service.categoryId)]);
  for (const categoryId of offeredCategoryIds) {
    if (categoryId === main) best = Math.max(best, 1);
    else if (wanted.has(categoryId)) best = Math.max(best, 0.72);
    else if (main && CATEGORY_BY_ID.get(main)?.related.includes(categoryId)) best = Math.max(best, 0.48);
    else if (provider.services.some((service) => service.categoryId === categoryId && wanted.has(service.categoryId))) best = Math.max(best, 0.42);
  }
  return best;
}

function skillRelevance(provider: RecommendationProvider, intent: SearchIntent): number {
  const requested = [...intent.requiredSkills, ...(intent.mainCategory ? CATEGORY_BY_ID.get(intent.mainCategory)?.aliases ?? [] : [])].flatMap(tokens);
  const skills = [...provider.skills, ...provider.services.flatMap((service) => service.skills ?? [])].flatMap(tokens);
  if (!requested.length || !skills.length) return 0;
  const requestedSet = new Set(requested);
  const matched = new Set(skills.filter((skill) => requestedSet.has(skill)));
  return matched.size / Math.sqrt(requestedSet.size * new Set(skills).size);
}

function priceRelevance(provider: RecommendationProvider, intent: SearchIntent): number {
  if (intent.minPrice === undefined && intent.maxPrice === undefined) return 0.5;
  const ranges = provider.services.filter((service) => service.minPrice !== undefined || service.maxPrice !== undefined);
  if (!ranges.length) return 0;
  return Math.max(...ranges.map((range) => {
    const requestedMin = intent.minPrice ?? 0;
    const requestedMax = intent.maxPrice ?? Number.POSITIVE_INFINITY;
    const providerMin = range.minPrice ?? 0;
    const providerMax = range.maxPrice ?? providerMin;
    return providerMax >= requestedMin && providerMin <= requestedMax ? 1 : 0.15;
  }));
}

export function scoreContent(provider: RecommendationProvider, intent: SearchIntent): number {
  const category = categoryRelevance(provider, intent);
  const skills = skillRelevance(provider, intent);
  const serviceText = provider.services.map((service) => service.description ?? "").join(" ");
  const text = textSimilarity(intent.query, `${provider.businessName} ${provider.skills.join(" ")} ${serviceText}`);
  const experience = provider.experienceYears === undefined ? 0.35 : Math.min(provider.experienceYears / 10, 1);
  const price = priceRelevance(provider, intent);
  return clamp(category * 0.52 + skills * 0.21 + text * 0.16 + experience * 0.06 + price * 0.05);
}

export function contentReasons(provider: RecommendationProvider, intent: SearchIntent): string[] {
  const reasons: string[] = [];
  const offeredCategoryIds = new Set([...provider.serviceCategoryIds, ...provider.services.map((service) => service.categoryId)]);
  if (intent.mainCategory && offeredCategoryIds.has(intent.mainCategory)) {
    reasons.push(`Offers ${CATEGORY_BY_ID.get(intent.mainCategory)?.label ?? "the requested service"}`);
  } else if ([...offeredCategoryIds].some((id) => intent.relatedCategories.includes(id))) {
    const related = [...offeredCategoryIds].find((id) => intent.relatedCategories.includes(id));
    if (related) reasons.push(`Related service: ${CATEGORY_BY_ID.get(related)?.label ?? related}`);
  }
  const wanted = new Set([...intent.requiredSkills, ...(intent.mainCategory ? CATEGORY_BY_ID.get(intent.mainCategory)?.aliases ?? [] : [])].flatMap(tokens));
  const matchedSkill = [...provider.skills, ...provider.services.flatMap((service) => service.skills ?? [])].find((skill) => tokens(skill).some((token) => wanted.has(token)));
  if (matchedSkill) reasons.push(`Matching skill: ${matchedSkill}`);
  if (intent.projectType) reasons.push(`Relevant to your ${intent.projectType.replaceAll("_", " ")} project`);
  return reasons.slice(0, 3);
}

export function rankByContent(providers: RecommendationProvider[], intent: SearchIntent): ProviderScore[] {
  return providers.map((provider) => ({ provider, content: scoreContent(provider, intent), collaborative: 0, context: 0, trust: 0, final: scoreContent(provider, intent), reasons: contentReasons(provider, intent) }))
    .sort((a, b) => b.content - a.content || (a.provider.createdAt ?? 0) - (b.provider.createdAt ?? 0));
}

function clamp(value: number): number { return Math.max(0, Math.min(1, value)); }
