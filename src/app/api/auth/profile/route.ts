import { NextResponse } from "next/server";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";
import { normalizeIndianPhone } from "@/lib/identity/phone";

export async function GET(request: Request) {
  const currentUser = await getServerUser(request);
  if (!currentUser) return NextResponse.json({ error: "Sign in and complete account registration first." }, { status: 401 });
  return NextResponse.json({ user: currentUser });
}

export async function POST() {
  return NextResponse.json({ error: "Use the email- and phone-verified registration flow." }, { status: 410 });
}

export async function PATCH(request: Request) {
  const user = await getServerUser(request);
  const db = getFirestoreAdmin();
  if (!user) return NextResponse.json({ error: "Sign in to update your profile." }, { status: 401 });
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const displayName = typeof value.displayName === "string" ? value.displayName.trim() : "";
  if (displayName.length < 2 || displayName.length > 100) {
    return NextResponse.json({ error: "Provide a valid name." }, { status: 400 });
  }
  if (value.phone !== undefined && normalizeIndianPhone(value.phone) !== user.phone) {
    return NextResponse.json({ error: "Verified phone numbers cannot be changed through profile editing." }, { status: 409 });
  }
  await db.collection("users").doc(user.uid).update({ displayName, phone: user.phone, updatedAt: new Date() });
  return NextResponse.json({ user: { ...user, displayName } });
}
