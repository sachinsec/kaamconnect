import { NextResponse } from "next/server";
import { CATEGORY_BY_ID, SERVICE_CATEGORIES } from "@/lib/recommendations/categories";
import { deterministicIntent, parseIntent } from "@/lib/recommendations/intent";
import { getServerUser } from "@/lib/firebase/server-auth";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  if (typeof value.query !== "string" || value.query.trim().length < 2 || value.query.length > 500) return NextResponse.json({ error: "Enter a search between 2 and 500 characters." }, { status: 400 });
  if (value.location !== undefined && value.location !== null && (typeof value.location !== "string" || value.location.length > 120)) return NextResponse.json({ error: "Location must be at most 120 characters." }, { status: 400 });
  const query = value.query.trim();
  const location = typeof value.location === "string" ? value.location.trim() || null : null;
  const apiKey = process.env.GEMINI_API_KEY;
  const authenticated = await getServerUser(request);
  if (!apiKey || !authenticated) return NextResponse.json({ intent: deterministicIntent(query, location), source: "keyword" as const });

  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ intent: deterministicIntent(query, location), source: "keyword" as const });
  const throttle = await consumeRateLimit(db, "gemini-intent", authenticated.uid, 20, 60_000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const categoryList = SERVICE_CATEGORIES.map(({ id, label, aliases }) => `${id}: ${label}; aliases: ${aliases.slice(0, 3).join(", ")}`).join("\n");
  const prompt = `You parse local-service search intent. Return only JSON with keys mainCategory, projectType, requiredSkills, relatedCategories, language, minPrice, maxPrice. Use ONLY category IDs listed below for mainCategory and relatedCategories; return null or [] when uncertain. Never suggest or invent providers, prices, availability, ratings, or reviews. Identify related trades only when useful for the stated project. Language is en, hi, or unknown.\n\nAllowed categories:\n${categoryList}\n\nSearch: ${query}\nLocation: ${location ?? "not provided"}`;

  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 400 } }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Gemini returned status ${response.status}`);
    const responseBody = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = responseBody.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    const parsed = JSON.parse(text) as unknown;
    const intent = parseIntent(parsed, query, location);
    if (intent.mainCategory && !CATEGORY_BY_ID.has(intent.mainCategory)) return NextResponse.json({ intent: deterministicIntent(query, location), source: "keyword" as const });
    return NextResponse.json({ intent, source: "gemini" as const });
  } catch {
    return NextResponse.json({ intent: deterministicIntent(query, location), source: "keyword" as const });
  }
}
