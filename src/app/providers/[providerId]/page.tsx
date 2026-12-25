import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, MapPin, ShieldCheck, Star } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ProfileViewTracker } from "@/components/profile-view-tracker";
import { ProviderActions } from "@/components/provider-actions";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { loadPublishedProvider } from "@/lib/recommendations/firestore-repository";
import { CATEGORY_BY_ID } from "@/lib/recommendations/categories";

export default function ProviderProfilePage({ params }: { params: Promise<{ providerId: string }> }) {
  return <Suspense fallback={<main className="services-page"><SiteHeader /><div className="profile-loading">Loading verified provider details…</div><SiteFooter /></main>}><ProviderProfile params={params} /></Suspense>;
}

async function ProviderProfile({ params }: { params: Promise<{ providerId: string }> }) {
  const { providerId } = await params;
  const provider = await loadPublishedProvider(providerId);
  if (!provider) {
    if (!getFirestoreAdmin()) return <main className="services-page"><SiteHeader /><div className="profile-unavailable"><ShieldCheck size={24} /><h1>Provider profiles aren’t connected yet.</h1><p>Configure Firebase server credentials to load real verified provider details.</p><Link href="/services">Back to service search <ArrowLeft size={15} /></Link></div><SiteFooter /></main>;
    notFound();
  }
  const city = [provider.location.city, provider.location.district, provider.location.state].filter(Boolean).join(", ");
  const availabilityFresh = provider.availability.status === "available" && provider.availability.lastConfirmedAt !== undefined;
  return <main className="services-page"><SiteHeader /><ProfileViewTracker providerId={provider.id} /><div className="provider-profile-page"><Link href="/services" className="profile-back"><ArrowLeft size={15} /> Back to search</Link><section className="provider-profile-card"><div className="profile-title-row">{provider.profilePhotoUrl ? <span className="profile-avatar profile-avatar-photo" role="img" aria-label={`${provider.businessName} profile photo`} style={{ backgroundImage: `url("${provider.profilePhotoUrl}")` }} /> : <span className="profile-avatar">{provider.businessName.trim().charAt(0).toLocaleUpperCase()}</span>}<div><span className="verified-pill"><CheckCircle2 size={13} /> Verified provider</span><h1>{provider.businessName}</h1>{city && <p className="profile-location"><MapPin size={15} />{city}</p>}</div></div>{provider.description && <div className="profile-block"><h2>About</h2><p>{provider.description}</p></div>}{provider.skills.length > 0 && <div className="profile-block"><h2>Skills</h2><div className="profile-chips">{provider.skills.map((skill) => <span key={skill}>{skill}</span>)}</div></div>}{provider.experienceYears !== undefined && <div className="profile-block"><h2>Experience</h2><p>{provider.experienceYears} {provider.experienceYears === 1 ? "year" : "years"}</p></div>}{provider.workingDays && provider.workingDays.length > 0 && <div className="profile-block"><h2>Working days & hours</h2><p>{provider.workingDays.join(", ")}{provider.availableHours ? ` · ${provider.availableHours}` : ""}</p><p>Service radius: {provider.serviceRadiusKm ?? "Not listed"} km</p></div>}<div className="profile-block"><h2>Services & pricing</h2>{provider.services.length ? <div className="profile-services">{provider.services.map((service, index) => <article key={`${service.categoryId}-${index}`}><h3>{CATEGORY_BY_ID.get(service.categoryId)?.label ?? service.categoryId}</h3>{service.description && <p>{service.description}</p>}{service.minPrice !== undefined || service.maxPrice !== undefined ? <span className="profile-price">{service.minPrice !== undefined && service.maxPrice !== undefined ? `₹${service.minPrice}–₹${service.maxPrice}` : service.minPrice !== undefined ? `From ₹${service.minPrice}` : `Up to ₹${service.maxPrice}`}</span> : <span className="profile-price-unknown">Price not listed</span>}</article>)}</div> : <p>No service details have been added yet.</p>}</div>{provider.portfolioImages && provider.portfolioImages.length > 0 && <div className="profile-block"><h2>Portfolio</h2><div className="portfolio-grid">{provider.portfolioImages.map((url, index) => <div key={`${url}-${index}`} role="img" aria-label={`Portfolio image ${index + 1}`} style={{ backgroundImage: `url("${url}")` }} />)}</div></div>}<div className="profile-trust-row">{provider.rating && provider.rating.count > 0 && <span className="rating-fact"><Star size={15} fill="currentColor" />{provider.rating.average.toFixed(1)} <small>from {provider.rating.count} reviews</small></span>}{availabilityFresh && <span className="available-fact"><i /> Available (confirmed recently)</span>}{provider.availability.status !== "available" && provider.availability.status !== "unknown" && <span className="availability-other">{provider.availability.status === "busy" ? "Currently busy" : "Not available"}</span>}</div><ProviderActions providerId={provider.id} serviceIds={provider.serviceCategoryIds.map((id) => `${provider.id}_${id}`)} categoryIds={provider.serviceCategoryIds} phone={provider.contactPhone} /></section></div><SiteFooter /></main>;
}
