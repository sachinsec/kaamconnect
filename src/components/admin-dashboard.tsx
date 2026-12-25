"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { CheckCircle2, LogOut, ShieldCheck, XCircle } from "lucide-react";
import { getFirebaseAuth, hasFirebaseClientConfig } from "@/lib/firebase/client";

type PendingProvider = { id: string; businessName: string; email?: string; phone?: string; description?: string; serviceCategoryIds?: string[]; location?: { city?: string } };
type PendingReview = { id: string; providerId: string; rating: number; comment?: string; createdAt?: unknown };
async function authorized(path: string, method = "GET", body?: unknown) {
  const user = getFirebaseAuth()?.currentUser;
  if (!user) throw new Error("Please sign in again.");
  const response = await fetch(path, { method, headers: { authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await response.json() as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "Administrator request failed.");
  return payload;
}

export function AdminDashboard() {
  const router = useRouter();
  const [providers, setProviders] = useState<PendingProvider[]>([]);
  const [reviews, setReviews] = useState<PendingReview[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(hasFirebaseClientConfig());
  const [uid, setUid] = useState("");
  const [role, setRole] = useState("customer");
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await authorized("/api/admin/providers") as { providers: PendingProvider[] };
    setProviders(result.providers);
    const reviewResult = await authorized("/api/admin/reviews") as { reviews: PendingReview[] };
    setReviews(reviewResult.reviews);
  }
  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) { router.replace("/login"); return; }
      try {
        const profile = await fetch("/api/auth/profile", { headers: { authorization: `Bearer ${await user.getIdToken()}` } });
        const body = await profile.json() as { user?: { role: string }; error?: string };
        if (!profile.ok || body.user?.role !== "admin") { router.replace("/dashboard"); return; }
        await load();
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load admin queue.");
      } finally { if (active) setLoading(false); }
    });
    return () => { active = false; unsubscribe(); };
  }, [router]);

  async function review(providerId: string, decision: "approve" | "reject") {
    try {
      await authorized("/api/admin/providers", "PATCH", { providerId, decision });
      setProviders((current) => current.filter((provider) => provider.id !== providerId));
    } catch (reviewError) { setError(reviewError instanceof Error ? reviewError.message : "Could not review provider."); }
  }
  async function moderateReview(reviewId: string, published: boolean) {
    try {
      await authorized("/api/admin/reviews", "PATCH", { reviewId, published });
      setReviews((current) => current.filter((item) => item.id !== reviewId));
    } catch (moderationError) { setError(moderationError instanceof Error ? moderationError.message : "Could not moderate review."); }
  }
  async function changeRole(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await authorized("/api/admin/users", "PATCH", { uid, role });
      setUid("");
    } catch (roleError) { setError(roleError instanceof Error ? roleError.message : "Could not update account role."); }
    finally { setBusy(false); }
  }
  async function logout() { const auth = getFirebaseAuth(); if (auth) await signOut(auth); router.replace("/"); }

  if (!hasFirebaseClientConfig()) return <main className="dashboard-page"><div className="dashboard-content"><div className="form-message" role="alert">Firebase Authentication is not configured.</div></div></main>;
  if (loading) return <main className="dashboard-page"><div className="dashboard-loading">Checking administrator access…</div></main>;
  return <main className="dashboard-page">
    <header className="dashboard-top"><Link href="/" className="brand"><span className="brand-symbol"><span /></span><span className="brand-word">kaam<span>connect</span><b>AI</b></span></Link><button className="text-button" type="button" onClick={() => void logout()}><LogOut size={15} /> Log out</button></header>
    <div className="dashboard-content">
      <section className="dashboard-welcome"><div><span className="account-eyebrow">ADMINISTRATION</span><h1>Marketplace review queue</h1><p>Review submitted provider profiles and manage account roles.</p></div><span className="admin-badge"><ShieldCheck size={15} /> Admin access</span></section>
      {error && <div className="form-message" role="alert">{error}</div>}
      <section className="dashboard-panel"><div className="panel-title"><ShieldCheck size={17} /><h2>Pending provider applications ({providers.length})</h2></div>{providers.length ? providers.map((provider) => <article className="admin-provider" key={provider.id}><div><b>{provider.businessName}</b><span>{provider.location?.city ?? "Location not listed"} · {provider.email ?? ""} · {provider.phone ?? ""}</span><p>{provider.description}</p><small>{provider.serviceCategoryIds?.join(", ")}</small></div><div className="admin-review-actions"><button type="button" onClick={() => void review(provider.id, "approve")}><CheckCircle2 size={15} /> Approve</button><button type="button" onClick={() => void review(provider.id, "reject")}><XCircle size={15} /> Reject</button></div></article>) : <p className="dashboard-empty">There are no provider applications waiting for review.</p>}</section>
      <section className="dashboard-panel"><div className="panel-title"><ShieldCheck size={17} /><h2>Reviews awaiting moderation ({reviews.length})</h2></div>{reviews.length ? reviews.map((item) => <article className="admin-provider" key={item.id}><div><b>{item.rating} / 5 · Provider {item.providerId}</b><p>{item.comment || "No written comment"}</p></div><div className="admin-review-actions"><button type="button" onClick={() => void moderateReview(item.id, true)}><CheckCircle2 size={15} /> Publish</button><button type="button" onClick={() => void moderateReview(item.id, false)}><XCircle size={15} /> Reject</button></div></article>) : <p className="dashboard-empty">There are no customer reviews awaiting moderation.</p>}</section>
      <section className="dashboard-panel"><div className="panel-title"><ShieldCheck size={17} /><h2>Grant or change account role</h2></div><form className="role-admin-form" onSubmit={(event) => void changeRole(event)}><label>Firebase Auth user UID<input value={uid} onChange={(event) => setUid(event.target.value)} required maxLength={128} /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value)}><option value="customer">Customer</option><option value="provider">Provider</option><option value="admin">Admin</option></select></label><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Update role"}</button></form></section>
    </div>
  </main>;
}
