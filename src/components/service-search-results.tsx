"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ChevronRight, MapPin, Search, Sparkles, Star, Wrench } from "lucide-react";
import { CATEGORY_BY_ID, SERVICE_CATEGORIES, getRelatedCategories } from "@/lib/recommendations/categories";
import type { SearchIntent } from "@/lib/recommendations/types";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

type ProviderCardData = {
  id: string;
  businessName: string;
  verified: boolean;
  skills: string[];
  serviceCategoryIds: string[];
  services: Array<{ categoryId: string; description: string; minPrice?: number; maxPrice?: number }>;
  location: { city?: string; district?: string; state?: string; pincode?: string };
  availability: { status: "available" | "busy" | "unavailable" | "unknown"; lastConfirmedAt?: number };
  rating?: { average: number; count: number };
  score: number;
  whyRecommended: string[];
};
type Results = { recommendationId: string | null; intent: SearchIntent; relatedCategories: Array<{ id: string; label: string; hindiLabel: string }>; sections: { bestMatches: ProviderCardData[]; projectRecommendations: ProviderCardData[]; similarCustomersBooked: ProviderCardData[]; nearbyAvailable: ProviderCardData[] }; notice?: string };

function ProviderCard({ provider }: { provider: ProviderCardData }) {
  const categoryName = provider.serviceCategoryIds.map((id) => CATEGORY_BY_ID.get(id)?.label).filter(Boolean).slice(0, 2).join(" · ");
  const displayedPrice = provider.services.find((service) => service.minPrice !== undefined || service.maxPrice !== undefined);
  const locationName = [provider.location.city, provider.location.district, provider.location.state].filter(Boolean).slice(0, 2).join(", ");
  return <article className="provider-result-card">
    <div className="provider-card-top"><span className="provider-avatar"><Wrench size={21} /></span><div className="provider-title"><h3>{provider.businessName}</h3><p>{categoryName || provider.skills.slice(0, 2).join(" · ") || "Local services"}</p></div>{provider.verified && <span className="verified-pill"><CheckCircle2 size={13} /> Verified</span>}</div>
    <div className="provider-facts">{locationName && <span><MapPin size={14} />{locationName}</span>}{displayedPrice && <span className="price-fact">{displayedPrice.minPrice !== undefined && displayedPrice.maxPrice !== undefined && displayedPrice.minPrice !== displayedPrice.maxPrice ? `₹${displayedPrice.minPrice}–₹${displayedPrice.maxPrice}` : displayedPrice.minPrice !== undefined ? `From ₹${displayedPrice.minPrice}` : `Up to ₹${displayedPrice.maxPrice}`}</span>}{provider.availability.status === "available" && provider.availability.lastConfirmedAt !== undefined && <span className="available-fact"><i /> Availability confirmed</span>}{provider.rating && provider.rating.count > 0 && <span className="rating-fact"><Star size={13} fill="currentColor" />{provider.rating.average.toFixed(1)} <small>({provider.rating.count})</small></span>}</div>
    {provider.whyRecommended.length > 0 && <p className="recommendation-reason"><Sparkles size={13} />{provider.whyRecommended[0]}</p>}
    <Link className="provider-card-link" href={`/providers/${encodeURIComponent(provider.id)}`}>View service details <ArrowRight size={15} /></Link>
  </article>;
}

function ProviderSection({ title, subtitle, providers, empty }: { title: string; subtitle: string; providers: ProviderCardData[]; empty: string }) {
  return <section className="results-section"><div className="results-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{providers.length > 0 && <span className="result-count">{providers.length} {providers.length === 1 ? "match" : "matches"}</span>}</div>{providers.length ? <div className="provider-results-grid">{providers.map((provider) => <ProviderCard key={provider.id} provider={provider} />)}</div> : <div className="results-empty"><span><Search size={16} /></span>{empty}</div>}</section>;
}

export function ServiceSearchResults({ initialQuery, initialLocation, initialCategory = "" }: { initialQuery: string; initialLocation: string; initialCategory?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [location, setLocation] = useState(initialLocation);
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [maxBudget, setMaxBudget] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [related, setRelated] = useState<Array<{ id: string; label: string; hindiLabel: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trackedRecommendation = useRef<string | null>(null);

  const search = useCallback(async (searchQuery = query, searchLocation = location) => {
    const effectiveQuery = searchQuery.trim() || (categoryId ? CATEGORY_BY_ID.get(categoryId)?.label ?? "" : "");
    if (effectiveQuery.length < 2) { setError("Describe what you need help with (at least 2 characters), or select a service category."); return; }
    setLoading(true); setError(null); setResults(null); trackedRecommendation.current = null;
    try {
      const intentResponse = await fetch("/api/search/intent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: effectiveQuery, location: searchLocation.trim() || null }) });
      const intentPayload = await intentResponse.json() as { intent?: SearchIntent; error?: string };
      if (!intentResponse.ok || !intentPayload.intent) throw new Error(intentPayload.error ?? "Could not understand this search.");
      const categories = getRelatedCategories(intentPayload.intent.mainCategory ? [intentPayload.intent.mainCategory] : [], 8).map(({ id, label, hindiLabel }) => ({ id, label, hindiLabel }));
      setRelated(categories);
      const response = await fetch("/api/recommendations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: effectiveQuery, location: searchLocation.trim() || null, intent: intentPayload.intent, filters: { categoryId, maxBudget: maxBudget ? Number(maxBudget) : null, availableOnly } }) });
      const payload = await response.json() as Results & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load service listings.");
      setResults(payload);
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Could not load service recommendations right now.");
    } finally { setLoading(false); }
  }, [query, location, categoryId, maxBudget, availableOnly]);

  const initialSearchDone = useRef(false);
  useEffect(() => { if (initialQuery.trim() && !initialSearchDone.current) { initialSearchDone.current = true; void search(initialQuery, initialLocation); } }, [initialQuery, initialLocation, search]);

  useEffect(() => {
    const recommendationId = results?.recommendationId;
    if (!recommendationId || trackedRecommendation.current === recommendationId) return;
    trackedRecommendation.current = recommendationId;
    const groups = results.sections;
    const items = (["bestMatches", "projectRecommendations", "similarCustomersBooked", "nearbyAvailable"] as const).flatMap((section) => groups[section].map((provider, position) => ({ providerId: provider.id, section, position })));
    if (items.length) void fetch("/api/interactions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "recommendation_impressions", recommendationId, items }), keepalive: true }).catch(() => undefined);
  }, [results]);

  function onSubmit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void search(); }
  const activeRelated = results?.relatedCategories ?? related;

  return <main className="services-page"><SiteHeader /><section className="results-hero"><div className="results-hero-inner"><span className="results-kicker"><Sparkles size={14} /> PERSONALIZED LOCAL SERVICE SEARCH</span><h1>Find the right help<br /><span>for what’s going on.</span></h1><p>Describe your project in your own words. We’ll help you find relevant local services.</p><form className="results-search-form" onSubmit={onSubmit}><label className="results-query"><Sparkles size={18} /><span className="sr-only">Describe the service you need</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. I need a mason for building my house" /></label><label className="results-location"><MapPin size={17} /><span className="sr-only">Area or PIN code</span><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Area or PIN code" /></label><button type="submit" className="button button-primary" disabled={loading}>{loading ? "Searching…" : "Find services"}<ArrowRight size={16} /></button></form><span className="results-language-note">हिंदी या English — जिस भाषा में चाहें लिखें</span></div></section>
    <div className="results-content">{loading && <div className="search-loading" role="status"><span className="loading-spinner" />Understanding your project and checking real provider listings…</div>}{error && <div className="search-error" role="alert"><b>We couldn’t load recommendations.</b><span>{error}</span><button onClick={() => void search()} type="button">Try again <ArrowRight size={14} /></button></div>}{results && <div className="results-summary"><span className="summary-icon"><Sparkles size={16} /></span><div><b>We understood your request</b><span>{results.intent.projectType?.replaceAll("_", " ") || (results.intent.mainCategory ? CATEGORY_BY_ID.get(results.intent.mainCategory)?.label : "Local service")} {results.intent.location ? `· ${results.intent.location}` : ""}</span></div>{results.notice && <small>{results.notice}</small>}</div>}
      <section className="marketplace-filters" aria-label="Filter providers"><label>Category<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">All categories</option>{SERVICE_CATEGORIES.map((category) => <option value={category.id} key={category.id}>{category.label}</option>)}</select></label><label>Maximum budget (₹)<input type="number" min="0" max="10000000" value={maxBudget} onChange={(event) => setMaxBudget(event.target.value)} placeholder="Any budget" /></label><label className="availability-filter"><input type="checkbox" checked={availableOnly} onChange={(event) => setAvailableOnly(event.target.checked)} /> Recently confirmed available</label><button className="button button-secondary" type="button" disabled={loading} onClick={() => void search()}>Apply filters</button></section>
      {activeRelated.length > 0 && <section className="related-categories"><div className="results-heading"><div><h2>Related Services You May Need</h2><p>Some projects benefit from more than one kind of professional.</p></div></div><div className="related-category-list">{activeRelated.map((category) => <button type="button" key={category.id} onClick={() => { const name = CATEGORY_BY_ID.get(category.id)?.label ?? category.label; setQuery(`${name} for ${query}`); void search(`${name} for ${query}`, location); }}><span>{category.label}</span><small>{category.hindiLabel}</small><ChevronRight size={15} /></button>)}</div></section>}
      {results && <><ProviderSection title="Best Matches" subtitle="Ranked by service relevance, location, availability, and trust." providers={results.sections.bestMatches} empty="No verified provider matches are available for this search yet." /><ProviderSection title="Recommended for Your Project" subtitle="Providers whose listed services match this project or related trades." providers={results.sections.projectRecommendations} empty="No related provider listings are available yet." /><ProviderSection title="Similar Customers Also Booked" subtitle="Based only on completed bookings from real customer activity." providers={results.sections.similarCustomersBooked} empty="There isn’t enough completed booking activity to make this recommendation yet." /><ProviderSection title="Nearby Available Providers" subtitle="Availability shown only when a provider has confirmed it recently." providers={results.sections.nearbyAvailable} empty={results.intent.location ? "No recently confirmed available providers match this area yet." : "Add an area or PIN code to see nearby available providers."} /></>}
      {!results && !loading && !error && <div className="results-initial"><span><Search size={21} /></span><h2>Start with what you need.</h2><p>We’ll look for verified provider listings and related services. We only display information present in the marketplace data.</p></div>}
    </div><SiteFooter /></main>;
}
