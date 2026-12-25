# KaamConnect AI deployment guide

## 1. Local setup

Use Node.js 22 or newer and npm. In the project root:

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

For isolated Firebase testing, configure `.env.emulator.example` values in a local-only `.env.local`, start `npm run emulators`, then start the app in another terminal. Do not combine production credentials with emulator configuration. The UI is available on `http://localhost:3000`; the Firebase Emulator UI is normally on `http://localhost:4000`.

### Email OTP setup for localhost

The current `.env.local` must contain all of `RESEND_API_KEY`, `EMAIL_FROM`, and `EMAIL_OTP_HASH_SECRET` for the email-code request to work. `.env.example` already lists these exact names, but blank/missing entries do not configure delivery. The Firebase Admin project ID and credentials must also be configured so the OTP challenge can be stored in Firestore.

1. In Resend, verify a domain you control and add the DNS records Resend provides. Create an API key with **Sending access**, preferably restricted to that verified domain, from the Resend dashboard's API Keys page.
2. Set `RESEND_API_KEY` to the generated key (server-only). Set `EMAIL_FROM` to a sender on the verified domain, for example `KaamConnect <verify@your-domain.example>`; replace the example with a real verified sender.
3. Generate a unique OTP HMAC secret locally with PowerShell: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Put the generated value in `EMAIL_OTP_HASH_SECRET`; do not commit or share it.
4. Keep these variables in `.env.local` only for local development. Restart `npm run dev` after changing environment variables.

Important: the inspected `.env.local` has Firebase Admin credentials but no emulator host settings, so adding the Resend values as-is would make local OTP requests use the configured Firebase project for Firestore storage. For isolated development, first use the emulator settings instead of production Firebase credentials, and add the Resend settings to that local-only configuration. Email verification itself is a server-to-Resend request and can run from localhost; Firebase Phone Auth's real-SMS flow has separate Firebase domain/reCAPTCHA constraints and should be verified on a supported authorized host. Existing email/password sign-in does not send an email OTP.

## 2. Environment variables

Set the variables in Vercel Project Settings → Environment Variables before building. Do not place secrets in any `NEXT_PUBLIC_` variable.

| Variable | Scope | Requirement |
| --- | --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Public | Required Firebase web app configuration |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Public | Required; Firebase Auth domain |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Public | Required; must match the server project |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Public | Required; exact existing Firebase bucket name |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Public | Required Firebase web app configuration |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Public | Optional for current flows |
| `NEXT_PUBLIC_FIREBASE_DATABASE_URL` | Public | Optional; Realtime Database is not used by current marketplace flows |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Public | Optional Analytics configuration |
| `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` | Public | Set `false` in Preview/Production; only `true` for local emulators |
| `FIREBASE_ADMIN_PROJECT_ID` | Server secret/config | Required; same Firebase project as the web config |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | Server secret | Required with private-key credential mode |
| `FIREBASE_ADMIN_PRIVATE_KEY` | Server secret | Required with client email; store escaped newlines as `\n` |
| `RESEND_API_KEY` | Server secret | Required for real email OTP delivery |
| `EMAIL_FROM` | Server config | Required; sender verified with Resend |
| `EMAIL_OTP_HASH_SECRET` | Server secret | Required; at least 32 random characters |
| `GEMINI_API_KEY` | Server secret | Optional; keyword intent fallback works without it |
| `GEMINI_MODEL` | Server config | Optional; defaults in code to `gemini-2.5-flash` |
| `RECOMMENDATION_WEIGHT_CONTENT` | Server config | Optional; default 0.40 |
| `RECOMMENDATION_WEIGHT_COLLABORATIVE` | Server config | Optional; default 0.30 |
| `RECOMMENDATION_WEIGHT_CONTEXT` | Server config | Optional; default 0.20 |
| `RECOMMENDATION_WEIGHT_TRUST` | Server config | Optional; default 0.10 |
| `FIRESTORE_EMULATOR_HOST` | Development only | Leave unset in Vercel |
| `FIREBASE_AUTH_EMULATOR_HOST` | Development only | Leave unset in Vercel |

The current Vercel Admin SDK setup expects service-account credentials through the three `FIREBASE_ADMIN_*` variables above. Do not put a service-account JSON file in the repository. The public Firebase web API key is intended for browser configuration; it is not authorization. `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is not used by the current app and is not listed as a required setting.

## 3. Firebase project configuration

1. Create/select the intended Firebase project and web app. Verify the exact project ID and Storage bucket in Firebase Console; do not guess the bucket name.
2. Enable Email/Password and Phone providers in Authentication. Configure SMS regions/quotas and reCAPTCHA settings as appropriate.
3. Add localhost for local development and the exact Vercel Preview/Production hostnames plus custom domain to Authentication → Settings → Authorized domains.
4. Create a least-privilege service account for server-side Firebase Admin calls. Put its project ID, client email, and private key only in the matching Vercel environment scope.
5. Confirm that the configured Storage bucket exists and that bucket billing/quotas are appropriate. The app limits provider images to JPEG, PNG, WebP, or GIF and 5 MB, with server-side object metadata and signature checks.
6. Configure a verified Resend sender/domain. Create a Sending access API key restricted to that domain if possible, then add `RESEND_API_KEY`, `EMAIL_FROM`, and a unique OTP HMAC secret in Vercel.
7. Gemini is optional. If enabled, set only `GEMINI_API_KEY` (server-side) and optionally `GEMINI_MODEL`.

## 4. GitHub and Vercel

1. Create a private GitHub repository and add the source, `package-lock.json`, Firebase rules/indexes, and docs. Check `.gitignore` and verify `.env.local`, credentials, `node_modules`, `.next`, and local configuration are excluded. This workspace currently has no Git metadata, so it cannot verify the remote or inspect repository history.
2. Import that repository into Vercel. Select the repository root as the project root; use the detected Next.js framework, `npm ci` installation, and `npm run build` build command. The project uses Next.js 16.5.3 and Node 22+.
3. Configure Preview and Production Firebase projects separately where possible. Add all required environment values to each appropriate Vercel scope. Public Firebase settings are build-time values; redeploy after changing them.
4. Keep emulator variables unset and set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false` in Vercel.
5. Deploy a Preview first, then verify auth, email OTP, phone reCAPTCHA/SMS, profile and image upload, provider approval, search, favourites, booking workflows, and completed-booking review moderation against staging data.

## 5. Firebase rules and indexes

Review [firestore.rules](./firestore.rules), [firestore.indexes.json](./firestore.indexes.json), and [storage.rules](./storage.rules) against the target project's current data and requirements. `npm run test:rules` and `npm run test:marketplace` use Firebase emulators. Configure Firestore TTL for `expiresAt` on `apiRateLimits`, `interactions`, `searchHistory`, and `recommendations` if supported in the target project.

The following command changes a live Firebase project and is intentionally not run by this workflow. Confirm the project ID and obtain explicit deployment approval before running it:

```bash
firebase deploy --project <confirmed-project-id> --only firestore:rules,firestore:indexes,storage
```

## 6. Rate limits and monitoring

Sensitive application routes use Firestore transaction-backed fixed-window counters, shared across Vercel instances. This avoids per-instance in-memory limits but adds Firestore reads/writes and requires Firestore availability. OTP email sending also uses per-email and per-client-address limits. Ensure the trusted Vercel `x-real-ip` header is present; when unavailable anonymous requests share a conservative `unknown` bucket. Review thresholds and Firestore cost/quotas before launch. Firebase Auth separately controls SMS abuse and quota.

Monitor Vercel Function logs, Firebase Auth/Firestore/Storage usage and errors, Resend delivery, Gemini quota, and Vercel deployment health. Application logs should not include passwords, OTP values, bearer tokens, private keys, or raw request bodies.

## 7. Post-deployment smoke check

On Preview with isolated test accounts, verify registration, email and phone verification, logout/login, password reset, provider onboarding, image upload, admin approval, provider discovery, favourite add/remove, booking request/accept/reject/complete/cancel, review submission after completion, review moderation, and denied cross-account access. User suspension/reactivation, complaint/report workflows, broad admin customer/provider management, and platform-wide statistics are not implemented.

## 8. Rollback

Use Vercel's deployment history to promote the previous known-good deployment. If an application change required a Firebase rules/index deployment, assess that change separately: Vercel rollback does not automatically roll back Firebase configuration. Keep rule/index releases reviewed and version-controlled, and use Firebase Console/CLI only against the confirmed project. Revert environment-variable changes to the prior values and redeploy as needed.
