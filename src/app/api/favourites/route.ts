import { NextResponse } from "next/server";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { saveInteraction } from "@/lib/recommendations/firestore-repository";

export async function GET(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "customer") return NextResponse.json({ error: "Sign in with a customer account." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const snapshot = await db.collection("favourites").where("userId", "==", user.uid).limit(100).get();
  const providers = await Promise.all(snapshot.docs.map(async (favourite) => {
    const providerId = favourite.data().providerId;
    if (typeof providerId !== "string") return null;
    const provider = await db.collection("providers").doc(providerId).get();
    const data = provider.data();
    if (!provider.exists || data?.status !== "verified" || data.published !== true) return null;
    return { id: provider.id, businessName: data.businessName, location: data.location, serviceCategoryIds: data.serviceCategoryIds };
  }));
  return NextResponse.json({ favourites: providers.filter(Boolean) });
}

export async function POST(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "customer") return NextResponse.json({ error: "Sign in with a customer account." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  let providerId: unknown;
  try {
    const body: unknown = await request.json();
    providerId = body && typeof body === "object" ? (body as Record<string, unknown>).providerId : undefined;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof providerId !== "string" || !providerId || providerId.length > 128 || providerId.includes("/")) {
    return NextResponse.json({ error: "A valid providerId is required." }, { status: 400 });
  }
  const provider = await db.collection("providers").doc(providerId).get();
  if (!provider.exists || provider.data()?.status !== "verified" || provider.data()?.published !== true) {
    return NextResponse.json({ error: "Provider is not available." }, { status: 404 });
  }
  const id = `${user.uid}_${providerId}`;
  await db.collection("favourites").doc(id).set({ userId: user.uid, providerId, createdAt: new Date() });
  try {
    const categoryIds = Array.isArray(provider.data()?.serviceCategoryIds)
      ? (provider.data()!.serviceCategoryIds as unknown[]).filter((value): value is string => typeof value === "string")
      : [];
    await saveInteraction({ userId: user.uid, providerId, type: "save", categoryIds, createdAt: Date.now() });
  } catch (error) {
    console.error("Favourite saved but recommendation interaction tracking failed", error);
  }
  return NextResponse.json({ saved: true }, { status: 201 });
}

export async function DELETE(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "customer") return NextResponse.json({ error: "Sign in with a customer account." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const providerId = new URL(request.url).searchParams.get("providerId");
  if (!providerId || providerId.length > 128 || providerId.includes("/")) return NextResponse.json({ error: "A valid providerId is required." }, { status: 400 });
  await db.collection("favourites").doc(`${user.uid}_${providerId}`).delete();
  return NextResponse.json({ saved: false });
}
