"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowRight, Heart, Phone } from "lucide-react";
import { getFirebaseAuth } from "@/lib/firebase/client";
import { CATEGORY_BY_ID } from "@/lib/recommendations/categories";

type Props = { providerId: string; serviceIds: string[]; categoryIds: string[]; phone?: string };

async function request(path: string, method: string, body?: unknown) {
  const user = getFirebaseAuth()?.currentUser;
  if (!user) throw new Error("Sign in to continue.");
  const response = await fetch(path, { method, headers: { authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json() as { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Could not complete the request.");
  return result;
}

export function ProviderActions({ providerId, serviceIds, categoryIds, phone }: Props) {
  const [role, setRole] = useState("");
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    return onAuthStateChanged(auth, (user) => {
      if (!user) { setRole(""); return; }
      void request("/api/auth/profile", "GET").then(async (profile) => {
        const account = profile as { user?: { role: string } };
        setRole(account.user?.role ?? "");
        if (account.user?.role === "customer") {
          const result = await request("/api/favourites", "GET") as { favourites?: Array<{ id: string }> };
          setSaved(result.favourites?.some((item) => item.id === providerId) ?? false);
        }
      }).catch(() => setRole(""));
    });
  }, [providerId]);

  async function toggleFavourite() {
    setBusy(true);
    setMessage("");
    try {
      if (saved) await request(`/api/favourites?providerId=${encodeURIComponent(providerId)}`, "DELETE");
      else await request("/api/favourites", "POST", { providerId });
      setSaved(!saved);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update favourite."); }
    finally { setBusy(false); }
  }

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      await request("/api/bookings", "POST", {
        providerId,
        serviceId: String(form.get("serviceId") ?? ""),
        requestedDate: String(form.get("requestedDate") ?? ""),
        requestedTime: String(form.get("requestedTime") ?? ""),
        address: String(form.get("address") ?? "").trim(),
        budget: Number(form.get("budget")),
        description: String(form.get("description") ?? "").trim(),
      });
      setMessage("Booking request sent. You can track its status in your dashboard.");
      event.currentTarget.reset();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not send booking request."); }
    finally { setBusy(false); }
  }

  return <section className="provider-contact-panel">
    <div className="profile-actions-row">
      {phone && <a className="button button-secondary" href={`tel:${encodeURIComponent(phone)}`}><Phone size={15} /> Contact provider</a>}
      {role === "customer" && <button className="button button-secondary" type="button" disabled={busy} onClick={() => void toggleFavourite()}><Heart size={15} fill={saved ? "currentColor" : "none"} /> {saved ? "Saved" : "Save provider"}</button>}
      {!role && <Link className="button button-secondary" href="/login">Sign in to book</Link>}
    </div>
    {role === "customer" && <form className="booking-form" onSubmit={(event) => void book(event)}>
      <h2>Request a booking</h2>
      <label>Service<select name="serviceId" required defaultValue=""><option value="" disabled>Choose a service</option>{categoryIds.map((id, index) => <option value={serviceIds[index]} key={id}>{CATEGORY_BY_ID.get(id)?.label ?? id}</option>)}</select></label>
      <div className="form-grid"><label>Requested date<input name="requestedDate" type="date" required /></label><label>Requested time<input name="requestedTime" type="time" required /></label><label>Budget (₹)<input name="budget" type="number" min="0" max="10000000" required /></label></div>
      <label>Service address<textarea name="address" minLength={5} maxLength={500} required rows={2} /></label>
      <label>Describe the work<textarea name="description" minLength={10} maxLength={1000} required rows={3} /></label>
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Sending…" : "Send booking request"}<ArrowRight size={15} /></button>
    </form>}
    {message && <p className="form-message" role="status">{message}</p>}
  </section>;
}
