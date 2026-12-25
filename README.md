# KaamConnect AI

KaamConnect AI is a mobile-first Indian local-services marketplace built with Next.js 16 App Router, TypeScript, Tailwind CSS 4, Firebase Authentication, Firestore, Firebase Storage, Gemini, and Resend.

## Current functionality

- Customer/provider registration with Firebase Phone Auth and Resend email OTP, verified-identity linking, role-aware sessions, and Firebase password reset.
- Provider profile onboarding and image upload, admin provider approval/rejection, provider availability, verified-provider search, favourites, recommendation scoring, bookings, and customer/provider dashboards.
- Customers can submit one review for each completed booking. Reviews remain unpublished until an administrator approves them; approved reviews update the provider's real aggregate rating.
- Gemini parses authenticated natural-language search requests on the server; structured results are validated and provider records always come from Firestore. Keyword/category fallback remains available.
- Firestore-backed fixed-window rate limits protect OTP verification, registration, Gemini intent requests, recommendations, interactions, onboarding, availability, booking mutations, and review submission.
- Firestore and Storage rules deny direct client writes to sensitive marketplace records. API routes use Firebase Admin token verification and role/ownership checks.
- Location is a user-entered city/village, district, state and optional six-digit PIN. Official LGD data and directory lookup are intentionally not part of this application.

## Local development

Requirements: Node.js 22+ and npm. Install from the lockfile and configure `.env.local` from `.env.example` (or the emulator values in `.env.emulator.example`):

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Firebase web settings are public project configuration. Firebase Admin credentials, Resend, Gemini, and OTP hashing credentials are server-only. Never commit `.env.local`, service-account JSON files, or private keys.

## Checks

```powershell
npx tsc --noEmit
npm run lint
npm test
npm run test:rules
npm run test:marketplace
npm run build
npm audit
```

Rules and marketplace integration tests require the Firebase emulators. The regular Vitest run reports emulator-only suites as skipped when emulators are not running.

## Deployment

Read [DEPLOYMENT.md](./DEPLOYMENT.md) for environment configuration, Firebase Console setup, Vercel import, rules/index handling, verification, and rollback. No live Firebase rules have been deployed and no Vercel/GitHub action has been taken from this workspace.

See [docs/recommendations.md](./docs/recommendations.md) for ranking and data boundaries. See [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) for current verification status and limitations.
