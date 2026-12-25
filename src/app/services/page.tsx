import { Suspense } from "react";
import { ServiceSearchResults } from "@/components/service-search-results";
import { SERVICE_CATEGORIES } from "@/lib/recommendations/categories";

export default function ServicesPage({ searchParams }: { searchParams: Promise<{ q?: string; location?: string; category?: string }> }) {
  return <Suspense fallback={<div className="services-loading">Preparing service search…</div>}><ServicesContent searchParams={searchParams} /></Suspense>;
}

async function ServicesContent({ searchParams }: { searchParams: Promise<{ q?: string; location?: string; category?: string }> }) {
  const params = await searchParams;
  const categoryQuery = params.category ? params.category.replaceAll("_", " ") : "";
  const category = params.category?.toLocaleLowerCase();
  const matchedCategory = SERVICE_CATEGORIES.find((item) => item.id === category || item.label.toLocaleLowerCase() === category || item.aliases.some((alias) => alias.toLocaleLowerCase() === category));
  return <ServiceSearchResults initialQuery={params.q ?? matchedCategory?.label ?? categoryQuery} initialLocation={params.location ?? ""} initialCategory={matchedCategory?.id ?? ""} />;
}
