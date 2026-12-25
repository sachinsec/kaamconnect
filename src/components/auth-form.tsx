"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { sendPasswordResetEmail, signInWithEmailAndPassword } from "firebase/auth";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { getFirebaseAuth } from "@/lib/firebase/client";

export function AuthForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const auth = getFirebaseAuth();
    if (!auth) {
      setMessage("Firebase Authentication is not configured for this app.");
      setBusy(false);
      return;
    }

    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      const response = await fetch("/api/auth/profile", { headers: { authorization: `Bearer ${await credential.user.getIdToken()}` } });
      const payload = await response.json() as { user?: { role: string }; error?: string };
      if (!response.ok || !payload.user) throw new Error(payload.error ?? "Your account profile is not available. Please contact support.");
      router.push(payload.user.role === "provider" ? "/dashboard" : payload.user.role === "admin" ? "/admin" : "/dashboard");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not complete authentication.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    const auth = getFirebaseAuth();
    const email = (document.querySelector<HTMLInputElement>("#auth-email")?.value ?? "").trim();
    if (!auth || !email) {
      setMessage("Enter your email address first, then choose Forgot password.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await sendPasswordResetEmail(auth, email);
      setMessage("If an account exists for that email, a password reset email has been sent.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send a password reset email.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="account-page">
    <Link href="/" className="account-back"><ArrowLeft size={15} /> KaamConnect home</Link>
    <section className="account-card">
      <span className="account-eyebrow">WELCOME BACK</span>
      <h1>Sign in to KaamConnect</h1>
      <p>Access your bookings, saved providers, and services.</p>
      <form className="account-form" onSubmit={onSubmit}>
        <label>Email address<input id="auth-email" name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="text-button forgot-link" type="button" onClick={() => void resetPassword()} disabled={busy}>Forgot password?</button>
        {message && <div className="form-message" role="alert">{message}</div>}
        <button className="button button-primary account-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : "Log in"}<ArrowRight size={16} /></button>
      </form>
      <div className="account-switch">New to KaamConnect? <Link href="/register">Create an account</Link></div>
    </section>
  </main>;
}
