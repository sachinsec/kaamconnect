import { NextResponse } from "next/server";
import { getAuth } from "firebase-admin/auth";
import { getFirebaseAdminApp, getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";

export async function PATCH(request: Request) {
  const admin = await getServerUser(request);
  if (!admin || admin.role !== "admin") return NextResponse.json({ error: "Authorized administrator access is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  const app = getFirebaseAdminApp();
  if (!db || !app) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const uid = value.uid;
  const role = value.role;
  if (typeof uid !== "string" || !uid || uid.length > 128 || uid.includes("/") || (role !== "customer" && role !== "provider" && role !== "admin")) {
    return NextResponse.json({ error: "Provide a valid user ID and customer, provider, or admin role." }, { status: 400 });
  }
  if (uid === admin.uid) return NextResponse.json({ error: "Administrators cannot change their own role." }, { status: 400 });

  const account = await db.collection("users").doc(uid).get();
  if (!account.exists || account.data()?.emailVerified !== true || account.data()?.phoneVerified !== true) {
    return NextResponse.json({ error: "A fully verified KaamConnect account is required." }, { status: 404 });
  }

  const auth = getAuth(app);
  let target;
  try {
    target = await auth.getUser(uid);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "auth/user-not-found") {
      return NextResponse.json({ error: "Firebase Auth user not found." }, { status: 404 });
    }
    throw error;
  }
  const claims = { ...target.customClaims };
  if (role === "admin") claims.admin = true;
  else delete claims.admin;
  await Promise.all([
    auth.setCustomUserClaims(uid, claims),
    db.collection("users").doc(uid).set({ role, updatedAt: new Date() }, { merge: true }),
  ]);
  await auth.revokeRefreshTokens(uid);
  return NextResponse.json({ uid, role });
}
