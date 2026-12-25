# Recommendation System v1

## Architecture

The implementation is TypeScript-first and keeps scoring functions pure so they can move behind a Python service later without changing the search UI contract.

- `src/lib/recommendations/categories.ts` is the controlled service taxonomy and relationship graph.
- `content-based.ts` scores category, skill, description, project, experience, and optional price fit.
- `collaborative.ts` uses weighted item-item cosine co-occurrence and a real per-user weighted interaction vector.
- `hybrid.ts` normalizes configurable weights, adjusts the content/CF balance for data sufficiency, adds context/trust, and applies a small cold-start discovery boost.
- `src/app/api/search/intent` optionally calls Gemini server-side for authenticated requests. It prompts only from the known category vocabulary; every output is parsed and category IDs are revalidated. Without a valid Firebase ID token or `GEMINI_API_KEY`, it uses deterministic category/alias matching.
- `src/app/api/recommendations` reads published verified Firestore profiles, runs the hybrid engine, and returns real provider records only.
- `src/app/api/interactions` accepts validated profile-view/save/impression signals. Save requires a Firebase ID token. Booking request/completion/cancellation signals come from trusted booking routes. Review and complaint workflows are not implemented and do not generate signals.

## Scoring

Initial normalized weights are content 0.40, collaborative 0.30, context (location + availability) 0.20, trust 0.10. Override with `RECOMMENDATION_WEIGHT_CONTENT`, `RECOMMENDATION_WEIGHT_COLLABORATIVE`, `RECOMMENDATION_WEIGHT_CONTEXT`, and `RECOMMENDATION_WEIGHT_TRUST`; values are normalized to sum to one.

Content uses category relevance (52%), skill overlap (21%), text overlap (16%), experience (6%), and price-range compatibility (5%). Price is neutral if the customer did not specify a budget. A direct category match outranks a related-category match.

Collaborative event weights are profile view 0.25, save 1.5, enquiry 1.1, booking request 1.25, completed booking 2.4, positive review 2.0, cancellation -0.5 (customer cancellation -0.2; provider cancellation -1.25), complaint -1.5 (resolved complaint reduced; unresolved complaint increased), and recommendation impression 0. Booking requests express intent, not satisfaction. Only completed-booking co-occurrence powers “Similar Customers Also Booked.”

Collaborative weight is scaled by evidence sufficiency (20 unique users and 50 actionable events are the current full-confidence targets); unused CF weight transfers to content relevance. Unauthenticated browsing uses no per-user CF. All rank inputs are normalized to [0, 1]. Verified status is a hard visibility gate, not a popularity score. Trust uses verified status plus a confidence-shrunk genuine rating average. A small discovery adjustment favors providers without strong historic interaction or newly created providers; relevance, context, and verification still dominate.

## Availability and data integrity

- Only providers with `published: true` and `status: "verified"` are queried. Client Firestore writes cannot set those fields.
- `availability.status === "unavailable"` is removed from ranked recommendations. Busy/unknown providers may appear in general match sections but are not labeled available.
- `available` is displayed as confirmed only when `availability.lastConfirmedAt` is within 24 hours. Stale availability is returned as unknown.
- Price is rendered only from an explicit provider service `minPrice`/`maxPrice`. Rating is rendered only from a rating rollup with positive count. No default rating or price is synthesized.
- Provider name, categories, skills, service text, location, status, availability, price, and rating must originate from Firestore documents. Gemini never returns provider records.

## Firestore collection shapes

| Collection | Document ID / important fields | Access and purpose |
|---|---|---|
| `users/{uid}` | `displayName`, `phone`, `photoURL`, `language`, `createdAt`, `updatedAt`; role is server/custom-claim managed | Owner can read own profile; role fields cannot be client-written |
| `users/{uid}/savedProviders/{providerId}` | `providerId`, `createdAt` | Owner-only saved provider IDs; provider must already be verified/published |
| `providers/{providerId}` | `ownerId`, `businessName`, `status`, `published`, `skills[]`, `serviceCategoryIds[]`, `services[]`, `experienceYears`, `location{city,district,state,pincode,geohash}`, `serviceRadiusKm`, `availability{status,lastConfirmedAt}`, optional genuine `rating{average,count}`, `createdAt` | Server writes only. Server recommendation route exposes a safe projection after verification/published checks |
| `services/{serviceId}` | `providerId`, `categoryId`, `subcategoryId`, `title`, `description`, optional `minPrice`/`maxPrice`, `active`, timestamps | Canonical service details and admin-managed category/services; can be migrated from provider embedded `services[]` |
| `searchHistory/{id}` | `userId`, `query`, `categoryIds[]`, `location`, `createdAt`, `expiresAt` | Created only for authenticated users; owner/admin read; 90-day TTL is configured |
| `interactions/{id}` | `userId` (Firebase UID or anonymous random-session hash), `providerId`, `type`, optional `categoryIds[]`, `bookingId`, `reviewId`, `outcome`, `recommendationId`, `section`, `position`, `createdAt` | Server-only writes and reads; 90-day scoring window. No customer identity is exposed in result payloads |
| `bookings/{id}` | `customerId`, `providerId`, `serviceId`, `quotedPrice` (server-derived), `status`, `requestedAt`, `acceptedAt`, `completedAt`, `cancelledAt`, cancellation actor/reason | Server-controlled transitions and price. Read restricted to customer, provider owner, admin |
| `reviews/{id}` | `customerId`, `providerId`, `bookingId`, integer `rating`, `comment`, `published`, `createdAt` | Server verifies completed booking and one review per booking; visible public ratings must be aggregated from these genuine docs |
| `recommendations/{id}` | nullable `userId`, anonymous session hash if applicable, `categoryIds[]`, `providerIds[]`, `algorithmVersion`, `createdAt`, `expiresAt` | Server-only writes; authenticated owner can read. TTL configured for 30 days; impression endpoint verifies ownership/provider membership |

Firestore Admin SDK bypasses rules, so every Admin-backed route must validate its input and user token. `firestore.rules` defaults to deny for all unspecified collections. Deploy rules and indexes after configuring Firebase CLI: `firebase deploy --only firestore:rules,firestore:indexes`. Enable Firebase Auth and issue admin custom claims only from a trusted server process.

## Limitations / next steps

- Local language understanding currently uses Gemini (when configured/authenticated) plus curated phrase aliases; it is not a trained multilingual classifier.
- Text matching is token overlap, not semantic embeddings. Location uses user-entered city/district/state/PIN text; official LGD directories and geographic distance/radius search are intentionally excluded.
- Collaborative quality depends on sparse, recent, trustworthy interactions. New providers get a small discovery boost, and cold-start searches shift weight to content. Complaints/cancellations need resolution context to avoid unfair provider penalties.
- Provider records are capped at 2,500 and interactions at 5,000 per run. Move ranking to paged/partitioned queries or a Python service when the catalog or event volume grows.
- Search history is stored for logged-in users for personalization readiness; the account settings UI does not yet provide opt-out/deletion. Anonymous measurement uses a random first-party HttpOnly cookie with a one-day lifetime and stores only its SHA-256 hash.
- Customer reviews, complaints, user suspension/reactivation, broad admin account moderation, booking notifications, and admin platform statistics are not implemented. Build and verify these server workflows before claiming complete marketplace operations.
