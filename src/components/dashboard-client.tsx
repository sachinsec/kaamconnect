"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { ArrowRight, BriefcaseBusiness, CalendarDays, Clock3, Heart, LogOut, MapPin, Search, ShieldCheck } from "lucide-react";
import { getFirebaseAuth, hasFirebaseClientConfig } from "@/lib/firebase/client";
import { CATEGORY_BY_ID, SERVICE_CATEGORIES } from "@/lib/recommendations/categories";
import type { BookingRecord } from "@/lib/marketplace/types";

type Booking = Pick<BookingRecord, "id" | "providerId" | "customerId" | "serviceId" | "serviceCategoryId" | "description" | "requestedDate" | "requestedTime" | "address" | "budget" | "status"> & { reviewId?: string };
type DashboardData = {
  user: { uid: string; role: "customer" | "provider" | "admin"; displayName: string; phone: string };
  provider?: Record<string, unknown> | null;
  bookings?: Booking[];
  recentSearches?: Array<{ query: string; location: string | null }>;
  favourites?: Array<{ id: string; businessName: string }>;
};
type RecommendedProvider = { id: string; businessName: string; serviceCategoryIds: string[] };

async function api(path: string, method = "GET", body?: unknown) {
  const user = getFirebaseAuth()?.currentUser;
  if (!user) throw new Error("Please sign in again.");
  const response = await fetch(path, {
    method,
    headers: { authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json() as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "Could not load your account data.");
  return payload;
}

function BookingList({ bookings, role, refresh, setError }: { bookings: Booking[]; role: "customer" | "provider"; refresh: () => void; setError: (message: string) => void }) {
  async function changeStatus(id: string, status: string) {
    try { await api(`/api/bookings/${encodeURIComponent(id)}`, "PATCH", { status }); refresh(); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not update booking."); }
  }
  return <div className="dashboard-list">
    {bookings.length === 0 ? <p className="dashboard-empty">{role === "customer" ? "No bookings yet. Search for a local service to get started." : "No customer requests yet."}</p> : bookings.map((booking) => <article className="dashboard-booking" key={booking.id}>
      <div className="booking-icon"><CalendarDays size={18} /></div>
      <div className="booking-info"><b>{CATEGORY_BY_ID.get(booking.serviceCategoryId ?? "")?.label ?? booking.serviceId}</b><span>{booking.description}</span><small><CalendarDays size={13} /> {booking.requestedDate} · <Clock3 size={13} /> {booking.requestedTime}</small></div>
      <span className={`booking-status status-${booking.status}`}>{booking.status}</span>
      {role === "customer" && (booking.status === "pending" || booking.status === "accepted") && <button className="text-button" type="button" onClick={() => void changeStatus(booking.id, "cancelled")}>Cancel</button>}
      {role === "provider" && booking.status === "pending" && <div className="booking-controls"><button type="button" onClick={() => void changeStatus(booking.id, "accepted")}>Accept</button><button type="button" onClick={() => void changeStatus(booking.id, "rejected")}>Reject</button></div>}
      {role === "provider" && booking.status === "accepted" && <button className="text-button" type="button" onClick={() => void changeStatus(booking.id, "completed")}>Mark complete</button>}
      {role === "customer" && booking.status === "completed" && !booking.reviewId && <ReviewForm bookingId={booking.id} refresh={refresh} setError={setError} />}
      {role === "customer" && booking.reviewId && <small className="review-submitted">Review submitted for moderation</small>}
    </article>)}
  </div>;
}

function ReviewForm({ bookingId, refresh, setError }: { bookingId: string; refresh: () => void; setError: (message: string) => void }) {
  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/reviews", "POST", { bookingId, rating: Number(rating), comment });
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not submit your review.");
    } finally { setBusy(false); }
  }
  return <form className="booking-review-form" onSubmit={(event) => void submit(event)}>
    <label>Rate this service<select value={rating} onChange={(event) => setRating(event.target.value)}><option value="5">5 — Excellent</option><option value="4">4 — Good</option><option value="3">3 — Okay</option><option value="2">2 — Poor</option><option value="1">1 — Very poor</option></select></label>
    <label>Review (optional)<textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1000} rows={2} /></label>
    <button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit review"}</button>
  </form>;
}

export function DashboardClient() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(hasFirebaseClientConfig());
  const [availability, setAvailability] = useState("available");
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [recommendations, setRecommendations] = useState<RecommendedProvider[]>([]);
  const [recommendationError, setRecommendationError] = useState("");

  const loadRecommendations = useCallback(async (user: User, query: string, location: string | null) => {
    if (query.trim().length < 2) return;
    try {
      const authorization = `Bearer ${await user.getIdToken()}`;
      const intentResponse = await fetch("/api/search/intent", {
        method: "POST",
        headers: { "content-type": "application/json", authorization },
        body: JSON.stringify({ query, location }),
      });
      const intentPayload = await intentResponse.json() as { intent?: unknown; error?: string };
      if (!intentResponse.ok || !intentPayload.intent) throw new Error(intentPayload.error ?? "Could not load recommendations.");
      const response = await fetch("/api/recommendations", {
        method: "POST",
        headers: { "content-type": "application/json", authorization },
        body: JSON.stringify({ query, location, intent: intentPayload.intent }),
      });
      const payload = await response.json() as { sections?: { bestMatches?: RecommendedProvider[] }; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load recommendations.");
      setRecommendations(payload.sections?.bestMatches ?? []);
      setRecommendationError("");
    } catch (loadError) {
      setRecommendationError(loadError instanceof Error ? loadError.message : "Could not load recommendations.");
    }
  }, []);

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) { router.replace("/login"); return; }
      void api("/api/dashboard").then((response) => {
        if (active) {
          const payload = response as unknown as DashboardData;
          setData(payload);
          setProfileName(payload.user.displayName);
          setProfilePhone(payload.user.phone);
          const current = payload.provider && typeof payload.provider === "object" ? (payload.provider as Record<string, unknown>).availability : null;
          if (current && typeof current === "object" && ["available", "busy", "unavailable"].includes(String((current as Record<string, unknown>).status))) setAvailability(String((current as Record<string, unknown>).status));
          setError("");
          if (payload.user.role === "customer" && payload.recentSearches?.[0]) {
            void loadRecommendations(user, payload.recentSearches[0].query, payload.recentSearches[0].location);
          }
        }
      }).catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your dashboard."); })
        .finally(() => { if (active) setLoading(false); });
    });
    return () => { active = false; unsubscribe(); };
  }, [loadRecommendations, router]);

  async function reload() {
    try { setData(await api("/api/dashboard") as DashboardData); setError(""); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Could not refresh dashboard."); }
  }

  async function changeAvailability(value: string) {
    const previous = availability;
    setAvailability(value);
    try { await api("/api/providers/availability", "PATCH", { status: value }); }
    catch (saveError) { setAvailability(previous); setError(saveError instanceof Error ? saveError.message : "Could not update availability."); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const response = await api("/api/auth/profile", "PATCH", { displayName: profileName }) as { user?: DashboardData["user"] };
      if (data && response.user) setData({ ...data, user: response.user });
      setError("");
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not update your profile."); }
  }

  async function logout() {
    const auth = getFirebaseAuth();
    if (auth) await signOut(auth);
    router.replace("/");
  }

  if (!hasFirebaseClientConfig()) return <main className="dashboard-page"><div className="dashboard-content"><div className="form-message" role="alert">Firebase Authentication is not configured.</div></div></main>;
  if (loading) return <main className="dashboard-page"><div className="dashboard-loading">Loading your dashboard…</div></main>;
  if (!data) return <main className="dashboard-page"><div className="dashboard-content"><div className="form-message" role="alert">{error || "Your account profile could not be loaded."}</div><Link href="/register" className="button button-primary">Create your account</Link></div></main>;
  if (data.user.role === "admin") { router.replace("/admin"); return <main className="dashboard-page"><div className="dashboard-loading">Opening administrator dashboard…</div></main>; }

  const isCustomer = data.user.role === "customer";
  const provider = data.provider ?? null;
  const categories = Array.isArray(provider?.serviceCategoryIds) ? (provider.serviceCategoryIds as string[]) : [];
  const completionFields = ["businessName", "phone", "email", "description", "experienceYears", "location", "workingDays", "availableHours", "profilePhotoUrl", "portfolioImages"];
  const completed = completionFields.filter((field) => {
    const value = provider?.[field];
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== "";
  }).length;
  const completion = Math.round(completed / completionFields.length * 100);

  return <main className="dashboard-page">
    <header className="dashboard-top"><Link href="/" className="brand"><span className="brand-symbol"><span /></span><span className="brand-word">kaam<span>connect</span><b>AI</b></span></Link><button className="text-button" type="button" onClick={() => void logout()}><LogOut size={15} /> Log out</button></header>
    <div className="dashboard-content">
      {error && <div className="form-message" role="alert">{error}</div>}
      <section className="dashboard-welcome"><div><span className="account-eyebrow">{isCustomer ? "CUSTOMER DASHBOARD" : "PROVIDER DASHBOARD"}</span><h1>Welcome, {data.user.displayName || "there"}</h1><p>{isCustomer ? "Manage your service requests and saved local professionals." : "Keep your service profile current and manage customer requests."}</p></div><Link className="button button-primary" href={isCustomer ? "/services" : "/provider/onboarding"}>{isCustomer ? "Find a service" : "Edit provider profile"}<ArrowRight size={15} /></Link></section>
      {isCustomer ? <>
        <div className="dashboard-grid">
          <section className="dashboard-panel"><div className="panel-title"><Search size={17} /><h2>Recent searches</h2></div>{data.recentSearches?.length ? data.recentSearches.map((item, index) => <Link className="dashboard-link-row" href={`/services?q=${encodeURIComponent(item.query)}${item.location ? `&location=${encodeURIComponent(item.location)}` : ""}`} key={`${item.query}-${index}`}><span>{item.query}</span><ArrowRight size={14} /></Link>) : <p className="dashboard-empty">Your recent service searches will show up here.</p>}</section>
          <section className="dashboard-panel"><div className="panel-title"><Heart size={17} /><h2>Favourite providers</h2></div>{data.favourites?.length ? data.favourites.map((item) => <Link className="dashboard-link-row" href={`/providers/${encodeURIComponent(item.id)}`} key={item.id}><span>{item.businessName}</span><ArrowRight size={14} /></Link>) : <p className="dashboard-empty">Save a provider profile to keep it handy.</p>}</section>
        </div>
        <section className="dashboard-panel"><div className="panel-title"><BriefcaseBusiness size={17} /><h2>Recommended services</h2></div>{recommendationError && <p className="dashboard-empty" role="alert">{recommendationError}</p>}{recommendations.length ? recommendations.map((provider) => <Link className="dashboard-link-row" href={`/providers/${encodeURIComponent(provider.id)}`} key={provider.id}><span>{provider.businessName} · {provider.serviceCategoryIds.map((id) => CATEGORY_BY_ID.get(id)?.label ?? id).join(", ")}</span><ArrowRight size={14} /></Link>) : !recommendationError && <p className="dashboard-empty">{data.recentSearches?.length ? "No verified providers match your recent search yet." : "Search for a service to get provider recommendations here."}</p>}</section>
        <section className="dashboard-panel"><div className="panel-title"><CalendarDays size={17} /><h2>Booking history & upcoming</h2></div><BookingList bookings={data.bookings ?? []} role="customer" refresh={() => void reload()} setError={setError} /></section>
        <section className="dashboard-panel"><div className="panel-title"><BriefcaseBusiness size={17} /><h2>Browse service categories</h2></div><div className="category-chip-list">{SERVICE_CATEGORIES.map((category) => <Link href={`/services?category=${encodeURIComponent(category.id)}`} key={category.id}>{category.label}</Link>)}</div></section>
      </> : <>
        {provider ? <div className="dashboard-grid">
          <section className="dashboard-panel"><div className="panel-title"><ShieldCheck size={17} /><h2>Profile completion</h2></div><div className="completion-track"><i style={{ width: `${completion}%` }} /></div><p className="dashboard-empty">{completion}% complete · {provider.status === "verified" ? "Profile verified" : `Verification ${String(provider.status ?? "pending")}`}</p>{provider.status !== "verified" && <p className="dashboard-empty">Your profile is only listed after administrator approval.</p>}</section>
          <section className="dashboard-panel"><div className="panel-title"><MapPin size={17} /><h2>Availability</h2></div><label className="inline-select">Current status<select value={availability} onChange={(event) => void changeAvailability(event.target.value)}><option value="available">Available</option><option value="busy">Busy</option><option value="unavailable">Unavailable</option></select></label><p className="dashboard-empty">Availability is displayed as confirmed for 24 hours.</p></section>
        </div> : <section className="dashboard-panel onboarding-prompt"><h2>Finish your provider profile</h2><p>Share your services, service area, pricing, schedule, and portfolio for review.</p><Link className="button button-primary" href="/provider/onboarding">Start onboarding <ArrowRight size={15} /></Link></section>}
        <section className="dashboard-panel"><div className="panel-title"><CalendarDays size={17} /><h2>Booking requests</h2></div><BookingList bookings={data.bookings ?? []} role="provider" refresh={() => void reload()} setError={setError} /></section>
        {provider && <section className="dashboard-panel"><div className="panel-title"><BriefcaseBusiness size={17} /><h2>{provider.status === "verified" ? "Active services" : "Submitted services"}</h2></div>{categories.length ? <div className="category-chip-list">{categories.map((id) => <span key={id}>{CATEGORY_BY_ID.get(id)?.label ?? id}</span>)}</div> : <p className="dashboard-empty">No service categories have been selected.</p>}</section>}
      </>}
      <section className="dashboard-panel"><div className="panel-title"><MapPin size={17} /><h2>Account profile</h2></div><form className="role-admin-form profile-edit-form" onSubmit={(event) => void saveProfile(event)}><label>Full name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} required minLength={2} maxLength={100} /></label><label>Verified phone<input type="tel" value={profilePhone} readOnly aria-describedby="verified-phone-note" /><small id="verified-phone-note">Phone changes require verification.</small></label><button className="button button-primary" type="submit">Save profile</button></form></section>
    </div>
  </main>;
}
