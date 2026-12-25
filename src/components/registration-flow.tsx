"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { RecaptchaVerifier, signInWithPhoneNumber, type ConfirmationResult } from "firebase/auth";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, BriefcaseBusiness, UserRound } from "lucide-react";
import { getFirebaseAuth } from "@/lib/firebase/client";
import { normalizeIndianPhone } from "@/lib/identity/phone";
import { LocationSelector } from "@/components/location/LocationSelector";
import type { IndianLocationDraft } from "@/types/location";

const emptyLocation: IndianLocationDraft = { city: "", district: "", state: "", pincode: "" };
const STEP_COUNT = 6;

function firebasePhoneError(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "auth/invalid-verification-code") return "That SMS code is incorrect. Check it and try again.";
  if (code === "auth/code-expired") return "That SMS code expired. Request a new one.";
  if (code === "auth/too-many-requests" || code === "auth/quota-exceeded") return "Too many SMS attempts. Wait a while before trying again.";
  if (code === "auth/invalid-phone-number") return "Enter a valid Indian mobile number.";
  if (code === "auth/operation-not-allowed") return "Phone sign-in is not enabled for this Firebase project.";
  return error instanceof Error ? error.message : "Phone verification could not be completed.";
}

async function postJson(path: string, body: unknown, token?: string) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string; retryAfterSeconds?: number };
  if (!response.ok) throw new Error(payload.error ?? "The request could not be completed.");
  return payload;
}

function validEmail(value: string): boolean {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function RegistrationFlow({ initialRole = "customer" }: { initialRole?: "customer" | "provider" }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<"customer" | "provider">(initialRole);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [smsCodeSent, setSmsCodeSent] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [location, setLocation] = useState<IndianLocationDraft>(emptyLocation);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [emailResendAt, setEmailResendAt] = useState(0);
  const [smsResendAt, setSmsResendAt] = useState(0);
  const [emailSeconds, setEmailSeconds] = useState(0);
  const [smsSeconds, setSmsSeconds] = useState(0);
  const confirmation = useRef<ConfirmationResult | null>(null);
  const recaptcha = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now();
      setEmailSeconds(Math.max(0, Math.ceil((emailResendAt - current) / 1000)));
      setSmsSeconds(Math.max(0, Math.ceil((smsResendAt - current) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [emailResendAt, smsResendAt]);

  useEffect(() => () => {
    recaptcha.current?.clear();
    recaptcha.current = null;
  }, []);

  function updateEmail(value: string) {
    setEmail(value);
    setEmailCodeSent(false);
    setEmailVerified(false);
    setEmailCode("");
    setStatus("");
  }

  function updatePhone(value: string) {
    setPhoneDigits(value.replace(/\D/g, "").slice(0, 10));
    setPhoneVerified(false);
    setSmsCodeSent(false);
    setSmsCode("");
    confirmation.current = null;
  }

  async function sendEmailCode() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!validEmail(normalizedEmail)) throw new Error("Enter a valid email address.");
    await postJson("/api/auth/email-otp/request", { email: normalizedEmail });
    setEmailCodeSent(true);
    setEmailVerified(false);
    setEmailResendAt(Date.now() + 60_000);
    setStatus(`A six-digit verification code was sent to ${normalizedEmail}.`);
  }

  async function verifyEmailCode() {
    await postJson("/api/auth/email-otp/verify", { email: email.trim().toLowerCase(), code: emailCode });
    setEmailVerified(true);
    setStatus("Email address verified.");
  }

  async function sendSmsCode() {
    const phone = normalizeIndianPhone(phoneDigits);
    if (!phone) throw new Error("Enter a valid 10-digit Indian mobile number.");
    if (Date.now() < smsResendAt) throw new Error(`Please wait ${Math.ceil((smsResendAt - Date.now()) / 1000)} seconds before requesting another SMS.`);
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase Authentication is not configured.");
    recaptcha.current?.clear();
    recaptcha.current = new RecaptchaVerifier(auth, "registration-recaptcha", { size: "invisible" });
    confirmation.current = await signInWithPhoneNumber(auth, phone, recaptcha.current);
    setSmsCodeSent(true);
    setSmsResendAt(Date.now() + 60_000);
    setStatus("An SMS verification code was sent to your mobile number.");
  }

  async function verifySmsCode() {
    if (!confirmation.current) throw new Error("Request an SMS code first.");
    const phone = normalizeIndianPhone(phoneDigits);
    const credential = await confirmation.current.confirm(smsCode);
    if (!phone || credential.user.phoneNumber !== phone) {
      throw new Error("The verified Firebase phone identity does not match the entered number.");
    }
    await credential.user.getIdToken(true);
    setPhoneVerified(true);
    setStatus("Mobile number verified by Firebase.");
    recaptcha.current?.clear();
    recaptcha.current = null;
  }

  async function createAccount() {
    const phone = normalizeIndianPhone(phoneDigits);
    const auth = getFirebaseAuth();
    const user = auth?.currentUser;
    if (!user || !phone || user.phoneNumber !== phone || !emailVerified || !phoneVerified) {
      throw new Error("Complete both email and mobile verification before creating your account.");
    }
    const payload = await postJson("/api/auth/register", {
      role,
      displayName: name.trim(),
      email: email.trim().toLowerCase(),
      phone,
      password,
      location,
    }, await user.getIdToken(true));
    await user.reload();
    await user.getIdToken(true);
    router.push(role === "provider" ? "/provider/onboarding" : "/dashboard");
    return payload;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setBusy(true);
    try {
      if (step === 0) {
        setStep(1);
      } else if (step === 1) {
        if (name.trim().length < 2 || name.trim().length > 100) throw new Error("Enter your full name (2–100 characters).");
        if (!validEmail(email)) throw new Error("Enter a valid email address.");
        if (!normalizeIndianPhone(phoneDigits)) throw new Error("Enter a valid 10-digit Indian mobile number.");
        if (!emailCodeSent) await sendEmailCode();
        setStep(2);
      } else if (step === 2) {
        if (!emailVerified) throw new Error("Verify your email address to continue.");
        if (!phoneVerified) throw new Error("Verify your mobile number to continue.");
        setStep(3);
      } else if (step === 3) {
        if (location.city.trim().length < 2 || location.district.trim().length < 2 || location.state.trim().length < 2
          || (location.pincode && !/^\d{6}$/.test(location.pincode))) {
          throw new Error("Enter your city or village, district, state, and a valid six-digit PIN code if available.");
        }
        setStep(4);
      } else if (step === 4) {
        if (password.length < 8 || password.length > 128) throw new Error("Password must be between 8 and 128 characters.");
        if (password !== passwordConfirmation) throw new Error("The password confirmation does not match.");
        setStep(5);
      } else {
        await createAccount();
      }
    } catch (submitError) {
      setError(firebasePhoneError(submitError));
    } finally {
      setBusy(false);
    }
  }

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
    } catch (actionError) {
      const message = firebasePhoneError(actionError);
      setError(message);
      if (message.includes("expired")) {
        confirmation.current = null;
        setSmsCodeSent(false);
      }
    } finally {
      setBusy(false);
    }
  }

  const normalizedPhone = normalizeIndianPhone(phoneDigits);
  const locationSummary = [location.city, location.district, location.state, location.pincode].filter(Boolean).join(", ");

  return <main className="account-page registration-page">
    <Link href="/" className="account-back"><ArrowLeft size={15} /> KaamConnect home</Link>
    <section className="account-card registration-card">
      <span className="account-eyebrow">JOIN YOUR LOCAL COMMUNITY</span>
      <h1>Create your account</h1>
      <p>Verify your contact details and tell us where you’re based.</p>
      <div className="registration-progress" aria-label={`Step ${step + 1} of ${STEP_COUNT}`}>
        <div className="step-progress"><i style={{ width: `${((step + 1) / STEP_COUNT) * 100}%` }} /></div>
        <span>Step {step + 1} of {STEP_COUNT}</span>
      </div>
      <form className="account-form registration-form" onSubmit={(event) => void onSubmit(event)}>
        {step === 0 && <>
          <fieldset className="registration-role-choice">
            <legend>Choose your account type</legend>
            <div className="role-choice">
              <button type="button" className={role === "customer" ? "selected" : ""} onClick={() => setRole("customer")}><UserRound size={17} /> Customer</button>
              <button type="button" className={role === "provider" ? "selected" : ""} onClick={() => setRole("provider")}><BriefcaseBusiness size={17} /> Provider</button>
            </div>
          </fieldset>
          <p className="form-hint">{role === "provider" ? "Provider profiles remain pending until an administrator approves a completed application." : "Find and book verified local service professionals."}</p>
        </>}
        {step === 1 && <>
          <label>Full name<input value={name} onChange={(event) => setName(event.currentTarget.value)} autoComplete="name" required maxLength={100} /></label>
          <label>Email address<input value={email} onChange={(event) => updateEmail(event.currentTarget.value)} type="email" autoComplete="email" required maxLength={254} /></label>
          <label>Mobile number<span className="phone-input"><span aria-hidden="true">+91</span><input value={phoneDigits} onChange={(event) => updatePhone(event.currentTarget.value)} type="text" inputMode="numeric" autoComplete="tel-national" maxLength={10} pattern="[0-9]{10}" aria-label="10-digit Indian mobile number" placeholder="10-digit mobile number" required /></span></label>
          <small className="form-hint">Only Indian mobile numbers beginning with 6–9 are accepted.</small>
        </>}
        {step === 2 && <>
          <section className="verification-card">
            <h2>Email verification</h2>
            <p>{email}</p>
            {emailVerified ? <p className="verification-success" role="status">Email verified</p> : <>
              {!emailCodeSent ? <button className="button button-secondary" type="button" disabled={busy} onClick={() => void runAction(sendEmailCode)}>Send email code</button> : <>
                <label>Six-digit email code<input value={emailCode} onChange={(event) => setEmailCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} autoComplete="one-time-code" /></label>
                <div className="verification-actions">
                  <button className="button button-secondary" type="button" disabled={busy || emailCode.length !== 6} onClick={() => void runAction(verifyEmailCode)}>Verify email</button>
                  <button className="text-button" type="button" disabled={busy || emailSeconds > 0} onClick={() => void runAction(sendEmailCode)}>{emailSeconds > 0 ? `Resend in ${emailSeconds}s` : "Resend code"}</button>
                </div>
              </>}
            </>}
          </section>
          <section className="verification-card">
            <h2>Mobile verification</h2>
            <p>{normalizedPhone ?? "+91"}</p>
            {phoneVerified ? <p className="verification-success" role="status">Mobile verified by Firebase</p> : <>
              {!smsCodeSent ? <button className="button button-secondary" type="button" disabled={busy || !emailVerified || smsSeconds > 0} onClick={() => void runAction(sendSmsCode)}>{smsSeconds > 0 ? `Send SMS in ${smsSeconds}s` : "Send SMS code"}</button> : <>
                <label>Six-digit SMS code<input value={smsCode} onChange={(event) => setSmsCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} autoComplete="one-time-code" /></label>
                <div className="verification-actions">
                  <button className="button button-secondary" type="button" disabled={busy || smsCode.length !== 6} onClick={() => void runAction(verifySmsCode)}>Verify mobile</button>
                  <button className="text-button" type="button" disabled={busy || smsSeconds > 0} onClick={() => void runAction(sendSmsCode)}>{smsSeconds > 0 ? `Resend in ${smsSeconds}s` : "Resend SMS"}</button>
                </div>
              </>}
            </>}
          </section>
          <div id="registration-recaptcha" />
        </>}
        {step === 3 && <LocationSelector value={location} onChange={setLocation} />}
        {step === 4 && <>
          <label>Password<input value={password} onChange={(event) => setPassword(event.currentTarget.value)} type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
          <label>Confirm password<input value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.currentTarget.value)} type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
          <p className="form-hint">Use at least eight characters. Your password is sent only to the trusted Firebase server operation.</p>
        </>}
        {step === 5 && <section className="registration-review">
          <h2>Review your details</h2>
          <dl>
            <dt>Account type</dt><dd>{role === "customer" ? "Customer" : "Provider"}</dd>
            <dt>Name</dt><dd>{name}</dd>
            <dt>Verified email</dt><dd>{email.trim().toLowerCase()}</dd>
            <dt>Verified mobile</dt><dd>{normalizedPhone}</dd>
            <dt>Location</dt><dd>{locationSummary}</dd>
          </dl>
          <p className="form-hint">Creating a provider account starts in pending status; an administrator must approve the completed profile.</p>
        </section>}
        {status && <div className="form-message" role="status">{status}</div>}
        {error && <div className="form-message" role="alert">{error}</div>}
        <div className="registration-actions">
          {step > 0 && <button className="button button-secondary" type="button" disabled={busy} onClick={() => { setError(""); setStatus(""); setStep(step - 1); }}>Back</button>}
          <button className="button button-primary account-submit" type="submit" disabled={busy}>
            {busy ? "Please wait…" : step === 5 ? "Create account" : step === 1 ? "Send email code" : "Continue"}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
      <div className="account-switch">Already have an account? <Link href="/login">Log in</Link></div>
    </section>
  </main>;
}
