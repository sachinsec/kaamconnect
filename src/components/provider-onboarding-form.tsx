"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowLeft, ArrowRight, UploadCloud } from "lucide-react";
import { getFirebaseAuth, getFirebaseStorage, hasFirebaseClientConfig } from "@/lib/firebase/client";
import { SERVICE_CATEGORIES } from "@/lib/recommendations/categories";
import { LocationSelector, locationSelectionFromSaved } from "@/components/location/LocationSelector";
import type { IndianLocationDraft } from "@/types/location";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Draft = {
  businessName: string; phone: string; email: string; serviceCategoryIds: string[]; skills: string;
  description: string; experienceYears: string; administrativeLocation: IndianLocationDraft;
  serviceRadiusKm: string; minPrice: string; maxPrice: string;
  workingDays: string[]; availableHours: string; profilePhotoUrl: string; portfolioImages: string[];
};
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const emptyDraft: Draft = {
  businessName: "", phone: "", email: "", serviceCategoryIds: [], skills: "", description: "",
  experienceYears: "", administrativeLocation: { city: "", district: "", state: "", pincode: "" }, serviceRadiusKm: "10",
  minPrice: "", maxPrice: "", workingDays: [], availableHours: "", profilePhotoUrl: "", portfolioImages: [],
};

async function send(path: string, method: string, body?: unknown) {
  const user = getFirebaseAuth()?.currentUser;
  if (!user) throw new Error("Sign in with your provider account first.");
  const response = await fetch(path, {
    method,
    headers: { authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json() as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "The request could not be completed.");
  return payload;
}

export function ProviderOnboardingForm() {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [portfolio, setPortfolio] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(hasFirebaseClientConfig());

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    let active = true;
    async function load() {
      try {
        const account = await send("/api/auth/profile", "GET") as { user?: { role: string; phone: string; email: string } };
        const accountUser = account.user;
        if (!accountUser || accountUser.role !== "provider") {
          router.replace("/dashboard");
          return;
        }
        const payload = await send("/api/providers/onboarding", "GET") as { provider?: Record<string, unknown> | null };
        const provider = payload.provider;
        if (!active || !provider) return;
        const location = provider.location && typeof provider.location === "object" ? provider.location as Record<string, unknown> : {};
        const days = Array.isArray(provider.workingDays) ? provider.workingDays.filter((day): day is string => typeof day === "string") : [];
        setDraft((current) => ({
          ...current,
          businessName: String(provider.businessName ?? ""), phone: accountUser.phone,
          email: accountUser.email, serviceCategoryIds: Array.isArray(provider.serviceCategoryIds) ? provider.serviceCategoryIds.filter((id): id is string => typeof id === "string") : [],
          skills: Array.isArray(provider.skills) ? provider.skills.join(", ") : "", description: String(provider.description ?? ""),
          experienceYears: String(provider.experienceYears ?? ""),
          administrativeLocation: locationSelectionFromSaved(location),
          serviceRadiusKm: String(provider.serviceRadiusKm ?? "10"),
          minPrice: String((provider.services as Array<Record<string, unknown>> | undefined)?.[0]?.minPrice ?? ""),
          maxPrice: String((provider.services as Array<Record<string, unknown>> | undefined)?.[0]?.maxPrice ?? ""),
          workingDays: days, availableHours: String(provider.availableHours ?? ""),
          profilePhotoUrl: String(provider.profilePhotoUrl ?? ""),
          portfolioImages: Array.isArray(provider.portfolioImages) ? provider.portfolioImages.filter((url): url is string => typeof url === "string") : [],
        }));
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your saved profile.");
      } finally {
        if (active) setLoaded(true);
      }
    }
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) { router.replace("/login?role=provider"); return; }
      void load();
    });
    return () => { active = false; unsubscribe(); };
  }, [router]);

  function update(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) {
    const { name, value } = event.currentTarget;
    setDraft((current) => ({ ...current, [name]: value }));
  }

  function toggleCategory(id: string) {
    setDraft((current) => ({ ...current, serviceCategoryIds: current.serviceCategoryIds.includes(id) ? current.serviceCategoryIds.filter((value) => value !== id) : [...current.serviceCategoryIds, id] }));
  }

  function toggleDay(day: string) {
    setDraft((current) => ({ ...current, workingDays: current.workingDays.includes(day) ? current.workingDays.filter((value) => value !== day) : [...current.workingDays, day] }));
  }

  async function upload(file: File, path: string): Promise<string> {
    if (!allowedImageTypes.has(file.type) || file.size > 5 * 1024 * 1024) {
      throw new Error("Use a JPEG, PNG, WebP, or GIF image no larger than 5 MB.");
    }
    const storage = getFirebaseStorage();
    const user = getFirebaseAuth()?.currentUser;
    if (!storage || !user) throw new Error("Firebase Storage is not configured or you are signed out.");
    const target = ref(storage, `provider-assets/${user.uid}/${path}-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`);
    await uploadBytes(target, file, { contentType: file.type });
    return getDownloadURL(target);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < 2) { setStep(step + 1); return; }
    setBusy(true);
    setError("");
    try {
      const profilePhotoUrl = photo ? await upload(photo, "profile") : draft.profilePhotoUrl;
      const newImages = await Promise.all(portfolio.map((file, index) => upload(file, `portfolio-${index}`)));
      const payload = {
        businessName: draft.businessName, phone: draft.phone, email: draft.email,
        serviceCategoryIds: draft.serviceCategoryIds,
        skills: draft.skills.split(",").map((skill) => skill.trim()).filter(Boolean),
        description: draft.description, experienceYears: Number(draft.experienceYears),
        location: draft.administrativeLocation,
        serviceRadiusKm: Number(draft.serviceRadiusKm), minPrice: Number(draft.minPrice), maxPrice: Number(draft.maxPrice),
        workingDays: draft.workingDays, availableHours: draft.availableHours,
        profilePhotoUrl, portfolioImages: [...draft.portfolioImages, ...newImages].slice(0, 8),
      };
      await send("/api/providers/onboarding", "POST", payload);
      router.push("/dashboard");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not save your provider profile.");
    } finally {
      setBusy(false);
    }
  }

  if (!hasFirebaseClientConfig()) return <main className="account-page"><div className="account-card"><div className="form-message" role="alert">Firebase Authentication is not configured.</div></div></main>;
  if (!loaded) return <div className="dashboard-loading">Loading your provider account…</div>;
  return <main className="account-page onboarding-page">
    <Link href="/dashboard" className="account-back"><ArrowLeft size={15} /> Provider dashboard</Link>
    <section className="account-card onboarding-card">
      <span className="account-eyebrow">PROVIDER ONBOARDING · STEP {step + 1} OF 3</span>
      <h1>Tell customers about your work</h1>
      <p>Your profile is reviewed by an administrator before it appears in search.</p>
      <div className="step-progress"><i style={{ width: `${((step + 1) / 3) * 100}%` }} /></div>
      <form className="account-form onboarding-form" onSubmit={onSubmit}>
        {step === 0 && <>
          <label>Business or worker name<input name="businessName" value={draft.businessName} onChange={update} required minLength={2} maxLength={100} /></label>
          <div className="verified-contact">
            <p><b>Verified mobile</b><span>{draft.phone || "Not verified"}</span></p>
            <p><b>Verified email</b><span>{draft.email || "Not verified"}</span></p>
          </div>
          <label>About your service<textarea name="description" value={draft.description} onChange={update} required minLength={20} maxLength={1500} rows={4} placeholder="Describe the work you do and what customers can expect." /></label>
          <label>Years of experience<input name="experienceYears" type="number" value={draft.experienceYears} onChange={update} required min="0" max="80" /></label>
        </>}
        {step === 1 && <>
          <fieldset><legend>Service categories</legend><div className="category-options">{SERVICE_CATEGORIES.map((category) => <label key={category.id}><input type="checkbox" checked={draft.serviceCategoryIds.includes(category.id)} onChange={() => toggleCategory(category.id)} />{category.label}</label>)}</div></fieldset>
          <label>Skills (comma separated)<input name="skills" value={draft.skills} onChange={update} required placeholder="e.g. wiring, fan repair" /></label>
          <div className="form-grid"><label>Minimum price (₹)<input name="minPrice" type="number" value={draft.minPrice} onChange={update} required min="0" max="10000000" /></label><label>Maximum price (₹)<input name="maxPrice" type="number" value={draft.maxPrice} onChange={update} required min="0" max="10000000" /></label></div>
          <div className="form-grid"><label>Service radius (km)<input name="serviceRadiusKm" type="number" value={draft.serviceRadiusKm} onChange={update} required min="1" max="500" /></label><span className="form-hint">Pricing is shown as a range and can be discussed directly.</span></div>
        </>}
        {step === 2 && <>
          <LocationSelector value={draft.administrativeLocation} onChange={(administrativeLocation) => setDraft((current) => ({ ...current, administrativeLocation }))} />
          <fieldset><legend>Working days</legend><div className="category-options">{DAYS.map((day) => <label key={day}><input type="checkbox" checked={draft.workingDays.includes(day)} onChange={() => toggleDay(day)} />{day}</label>)}</div></fieldset>
          <label>Available hours<input name="availableHours" value={draft.availableHours} onChange={update} required maxLength={80} placeholder="e.g. 9:00 AM – 6:00 PM" /></label>
          <label className="upload-field">Profile photo<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" required={!draft.profilePhotoUrl} onChange={(event) => setPhoto(event.currentTarget.files?.[0] ?? null)} /><small><UploadCloud size={13} /> {photo?.name ?? (draft.profilePhotoUrl ? "Photo already uploaded" : "Upload an image up to 5 MB")}</small></label>
          <label className="upload-field">Portfolio images (up to 8)<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple onChange={(event) => setPortfolio(Array.from(event.currentTarget.files ?? []).slice(0, 8 - draft.portfolioImages.length))} /><small><UploadCloud size={13} /> {portfolio.length ? `${portfolio.length} new image(s) selected` : `${draft.portfolioImages.length} image(s) already uploaded`}</small></label>
        </>}
        {error && <div className="form-message" role="alert">{error}</div>}
        <div className="onboarding-actions">{step > 0 && <button type="button" className="button button-secondary" onClick={() => setStep(step - 1)}>Back</button>}<button className="button button-primary account-submit" type="submit" disabled={busy}>{busy ? "Saving…" : step === 2 ? "Submit for review" : "Continue"}<ArrowRight size={16} /></button></div>
      </form>
    </section>
  </main>;
}
