import { CATEGORY_BY_ID, getRelatedCategories, inferCategoryIds, validCategoryIds } from "./categories";
import type { SearchIntent } from "./types";

function asText(value: unknown, maxLength = 180): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : null;
}

function asStringArray(value: unknown, max = 10): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 80)).filter(Boolean).slice(0, max) : [];
}

function categoryIdFromLabel(label: string): string | null {
  const normalized = label.toLocaleLowerCase().trim();
  for (const category of CATEGORY_BY_ID.values()) {
    if (category.id === normalized || category.label.toLocaleLowerCase() === normalized || category.aliases.some((alias) => alias.toLocaleLowerCase() === normalized)) return category.id;
  }
  return null;
}

export function parseIntent(raw: unknown, query: string, location: string | null): SearchIntent {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const suggested = [value.mainCategory, ...asStringArray(value.relatedCategories, 8)].map((entry) => typeof entry === "string" ? categoryIdFromLabel(entry) : null).filter((entry): entry is string => Boolean(entry));
  const detected = inferCategoryIds(query);
  const recognized = validCategoryIds([...suggested, ...detected]);
  const mainCategory = (typeof value.mainCategory === "string" ? categoryIdFromLabel(value.mainCategory) : null) ?? detected[0] ?? recognized[0] ?? null;
  const declaredRelated = asStringArray(value.relatedCategories, 8).map(categoryIdFromLabel).filter((entry): entry is string => Boolean(entry));
  const relatedCategories = validCategoryIds([...declaredRelated, ...getRelatedCategories(mainCategory ? [mainCategory] : [], 8).map((category) => category.id)]).filter((id) => id !== mainCategory).slice(0, 8);
  const minPrice = typeof value.minPrice === "number" && value.minPrice >= 0 ? value.minPrice : undefined;
  const maxPrice = typeof value.maxPrice === "number" && value.maxPrice >= 0 ? value.maxPrice : undefined;
  const language = value.language === "hi" || /[\u0900-\u097f]/u.test(query) ? "hi" : value.language === "en" || /[a-z]/i.test(query) ? "en" : "unknown";
  return {
    query: query.trim().slice(0, 500),
    mainCategory,
    projectType: asText(value.projectType, 100),
    requiredSkills: asStringArray(value.requiredSkills, 12),
    relatedCategories,
    location,
    ...(minPrice === undefined ? {} : { minPrice }),
    ...(maxPrice === undefined ? {} : { maxPrice }),
    language,
  };
}

export function deterministicIntent(query: string, location: string | null): SearchIntent {
  const detected = inferCategoryIds(query);
  const mainCategory = detected[0] ?? null;
  return parseIntent({ mainCategory, requiredSkills: mainCategory ? CATEGORY_BY_ID.get(mainCategory)?.aliases.slice(0, 5) : [], language: /[\u0900-\u097f]/u.test(query) ? "hi" : "en" }, query, location);
}
